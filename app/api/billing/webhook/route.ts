import { NextResponse, type NextRequest } from 'next/server'
import type Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import {
  billingConfigured,
  billingStripe,
  introCouponFor,
  isInterval,
  subscriptionColumns,
  type StripeSubscriptionLike,
} from '@/lib/billing'
import { cardClaim, claimTrial, flagAbuse } from '@/lib/trialClaims'

// POST /api/billing/webhook — the billing Stripe account telling us about
// subscriptions. This is a plain (non-Connect) webhook endpoint, separate from
// /api/stripe/webhook, with its own signing secret.
//
// Events to subscribe the endpoint to:
//   customer.subscription.created / .updated / .deleted
//   invoice.created
//
// Same raw-body discipline as the other webhooks: verify the signature over
// the exact bytes before parsing anything.
export async function POST(request: NextRequest) {
  const secret = process.env.BILLING_STRIPE_WEBHOOK_SECRET
  if (!billingConfigured() || !secret) {
    console.error('[billing] webhook received but BILLING_STRIPE_SECRET_KEY/BILLING_STRIPE_WEBHOOK_SECRET missing')
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  const signature = request.headers.get('stripe-signature')
  if (!signature) return NextResponse.json({ error: 'Missing signature' }, { status: 400 })

  const rawBody = await request.text()
  const stripe = billingStripe()
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret)
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  const admin = createSupabaseAdminClient()
  try {
    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await syncSubscription(admin, stripe, event.data.object as Stripe.Subscription)
        break
      case 'invoice.created':
        await applyIntroOffer(admin, stripe, event.data.object as Stripe.Invoice)
        break
    }
  } catch (err) {
    // A 500 makes Stripe retry, which is what we want for a transient failure.
    console.error(`[billing] ${event.type} failed:`, err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Handler failed' }, { status: 500 })
  }
  return NextResponse.json({ received: true })
}

async function userIdFor(admin: SupabaseClient, sub: Stripe.Subscription): Promise<string | null> {
  if (sub.metadata?.user_id) return sub.metadata.user_id
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id
  const { data } = await admin.from('subscriptions').select('user_id').eq('stripe_customer_id', customerId).maybeSingle()
  return data?.user_id ?? null
}

async function syncSubscription(admin: SupabaseClient, stripe: Stripe, sub: Stripe.Subscription) {
  const userId = await userIdFor(admin, sub)
  if (!userId) {
    console.error('[billing] subscription', sub.id, 'matches no user; ignoring')
    return
  }

  // Only the mirrored columns: intro_offer_used must survive every sync.
  const { error } = await admin
    .from('subscriptions')
    .upsert({ user_id: userId, ...subscriptionColumns(sub as unknown as StripeSubscriptionLike) }, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)

  if (sub.status === 'trialing') await enforceCardTrialClaim(admin, stripe, sub, userId)
}

/**
 * One free trial per physical card. Checkout cannot pre-check this, so it is
 * checked here the moment a trialing subscription exists: if a different
 * account already trialed with this card, the trial ends now (the card is
 * charged for the first term immediately, no intro offer) and the event is
 * flagged for review.
 */
async function enforceCardTrialClaim(admin: SupabaseClient, stripe: Stripe, sub: Stripe.Subscription, userId: string) {
  const fingerprint = await cardFingerprint(stripe, sub)
  if (!fingerprint) return

  const result = await claimTrial(admin, userId, [cardClaim(fingerprint)])
  if (result.ok) return

  await flagAbuse(admin, userId, 'card_trial_reuse', sub.id)
  await stripe.subscriptions.update(sub.id, { trial_end: 'now', metadata: { intro_eligible: '0' } })
}

async function cardFingerprint(stripe: Stripe, sub: Stripe.Subscription): Promise<string | null> {
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id
  const pmRef = sub.default_payment_method
  if (pmRef) {
    const pm = typeof pmRef === 'string' ? await stripe.paymentMethods.retrieve(pmRef) : pmRef
    return pm.card?.fingerprint ?? null
  }
  // Checkout saves the card to the customer; fall back to their first card.
  const { data } = await stripe.paymentMethods.list({ customer: customerId, type: 'card', limit: 1 })
  return data[0]?.card?.fingerprint ?? null
}

/**
 * The first-term discount. Applied to the DRAFT invoice for the first paid
 * period (billing_reason subscription_cycle, after the trial), so it can never
 * be spent on the $0 trial invoice. Once per person: intro_offer_used is set
 * after applying and never cleared.
 */
async function applyIntroOffer(admin: SupabaseClient, stripe: Stripe, invoice: Stripe.Invoice) {
  if (invoice.billing_reason !== 'subscription_cycle' || invoice.status !== 'draft' || !invoice.amount_due) return

  const subRef = invoice.parent?.subscription_details?.subscription
  const subId = typeof subRef === 'string' ? subRef : subRef?.id
  if (!subId) return

  const sub = await stripe.subscriptions.retrieve(subId)
  if (sub.metadata?.intro_eligible !== '1') return
  const interval = sub.metadata?.interval
  if (!isInterval(interval)) return
  const coupon = introCouponFor(interval)
  if (!coupon) return

  const userId = await userIdFor(admin, sub)
  if (!userId) return
  const { data: row } = await admin.from('subscriptions').select('intro_offer_used').eq('user_id', userId).maybeSingle()
  if (!row || row.intro_offer_used) return

  await stripe.invoices.update(invoice.id!, { discounts: [{ coupon }] })
  const { error } = await admin.from('subscriptions').update({ intro_offer_used: true }).eq('user_id', userId)
  if (error) throw new Error(error.message)
}
