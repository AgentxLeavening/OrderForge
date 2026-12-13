import { NextResponse, type NextRequest } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { billingConfigured, billingStripe, billingTestMode, isInterval, planCheckout, priceIdFor } from '@/lib/billing'
import { ensureSubscription } from '@/lib/billingServer'

// POST /api/billing/checkout { interval: 'month' | 'year' } — start a Pro
// subscription for the signed-in user, returning the hosted Checkout URL.
//
// A card is collected up front. Someone who has never trialed gets 14 free
// days; someone mid-trial keeps the days they have left. The first-term
// discount ($7.99 first month / $75 first year) is NOT applied here: it is
// added to the first paid invoice by the webhook (invoice.created), because
// whether Stripe spends a once-only coupon on the $0 trial invoice is not
// something to depend on. Checkout only records that the user is eligible.
export async function POST(request: NextRequest) {
  if (!billingConfigured()) {
    return NextResponse.json({ error: 'Billing is not set up on this deployment yet.' }, { status: 503 })
  }

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  if (!isInterval(body?.interval)) {
    return NextResponse.json({ error: 'interval must be "month" or "year"' }, { status: 400 })
  }
  const interval = body.interval
  const price = priceIdFor(interval)
  if (!price) return NextResponse.json({ error: 'That plan is not set up yet.' }, { status: 503 })

  try {
    const admin = createSupabaseAdminClient()
    const sub = await ensureSubscription(admin, user)
    if (!sub) {
      return NextResponse.json({ error: 'Confirm your email address before upgrading.' }, { status: 403 })
    }

    const plan = planCheckout(sub)
    if (!plan.allowed) {
      return NextResponse.json({ error: 'You already have a subscription. Use Manage billing to change it.' }, { status: 409 })
    }

    const stripe = billingStripe()
    let customerId = sub.stripe_customer_id
    if (!customerId) {
      // Test mode only: BILLING_TEST_CLOCK_ID attaches the new customer to a
      // Stripe test clock, so a trial can be fast-forwarded to see the first
      // paid invoice (and its intro discount). A clock can only be attached
      // when the customer is created, hence it lives here. Ignored in live mode.
      const testClock = billingTestMode() ? process.env.BILLING_TEST_CLOCK_ID : undefined
      const customer = await stripe.customers.create({
        email: user.email ?? undefined,
        metadata: { user_id: user.id },
        ...(testClock ? { test_clock: testClock } : {}),
      })
      customerId = customer.id
      const { error } = await admin.from('subscriptions').update({ stripe_customer_id: customerId }).eq('user_id', user.id)
      if (error) throw new Error(error.message)
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price, quantity: 1 }],
      payment_method_collection: 'always',
      // Cards only. Link and other wallets save a payment method with no card
      // fingerprint, which would silently skip the one-trial-per-card check in
      // the webhook (cardFingerprint returns null). Apple/Google Pay still
      // arrive as cards.
      payment_method_types: ['card'],
      // Stripe Tax: prices are tax-exclusive and the Pro product carries a tax
      // code, so tax is added on top wherever a registration exists (and is $0
      // where none does). The billing address drives the rate; the customer
      // already exists, so Checkout must be allowed to save it back to them.
      automatic_tax: { enabled: true },
      billing_address_collection: 'required',
      customer_update: { address: 'auto', name: 'auto' },
      subscription_data: {
        ...(plan.trialEnd ? { trial_end: plan.trialEnd } : {}),
        ...(plan.trialDays ? { trial_period_days: plan.trialDays } : {}),
        metadata: { user_id: user.id, interval, intro_eligible: plan.introEligible ? '1' : '0' },
      },
      success_url: `${appUrl}/dashboard/billing?checkout=success`,
      cancel_url: `${appUrl}/dashboard/billing?checkout=cancelled`,
    })
    return NextResponse.json({ url: session.url })
  } catch (err) {
    console.error('[billing] checkout failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Could not start checkout' }, { status: 500 })
  }
}
