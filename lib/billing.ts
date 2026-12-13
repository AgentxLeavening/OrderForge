import Stripe from 'stripe'
import type { SubscriptionStatus } from './entitlements'

// Billing OUR users for the app. Not lib/stripe.ts, which is Stripe Connect:
// that one lets sellers take payments into their own Stripe accounts. This
// one talks to the platform's separate billing Stripe account, with its own
// secret key, webhook secret and test/live mode.

export const TRIAL_DAYS = 14

/** Checkout will not take a trial_end closer than this; shorter remaining trials are rounded up. */
const MIN_CHECKOUT_TRIAL_DAYS = 2

export type Interval = 'month' | 'year'
export const isInterval = (v: unknown): v is Interval => v === 'month' || v === 'year'

// ---- configuration ----------------------------------------------------------

export const billingConfigured = () => !!process.env.BILLING_STRIPE_SECRET_KEY

export const billingTestMode = () => (process.env.BILLING_STRIPE_SECRET_KEY || '').startsWith('sk_test_')

let client: Stripe | null = null
export function billingStripe(): Stripe {
  const key = process.env.BILLING_STRIPE_SECRET_KEY
  if (!key) throw new Error('Billing is not configured (BILLING_STRIPE_SECRET_KEY missing).')
  if (!client) client = new Stripe(key)
  return client
}

export const priceIdFor = (interval: Interval) =>
  interval === 'year' ? process.env.BILLING_PRICE_YEARLY : process.env.BILLING_PRICE_MONTHLY

/** The once-only first-term coupon: $24 off the year, $4.01 off the first month. */
export const introCouponFor = (interval: Interval) =>
  interval === 'year' ? process.env.BILLING_INTRO_COUPON_YEARLY : process.env.BILLING_INTRO_COUPON_MONTHLY

// ---- checkout planning ------------------------------------------------------

export type StoredSubscription = {
  status: SubscriptionStatus
  trial_ends_at: string | null
  intro_offer_used: boolean
  stripe_subscription_id: string | null
}

export type CheckoutPlan =
  | { allowed: false; reason: 'already_subscribed' }
  | {
      allowed: true
      /** Days of trial to give from now, or null for none. Mutually exclusive with trialEnd. */
      trialDays: number | null
      /** Unix seconds the existing trial ends at, or null. */
      trialEnd: number | null
      /** Whether the first-term discount may be applied to the first paid invoice. */
      introEligible: boolean
    }

/**
 * What a Checkout started now should look like.
 *   never trialed      -> a fresh 14-day trial, intro offer on
 *   mid-trial          -> keeps the trial's remaining time (never extends it by
 *                         more than the 2-day Checkout minimum), intro offer on
 *   trial already over -> no trial, no offer: the offer is for people who add a
 *                         card while trialing
 *   paying already     -> refused; changes go through the billing portal
 */
export function planCheckout(sub: StoredSubscription | null, now: Date = new Date()): CheckoutPlan {
  if (sub && sub.stripe_subscription_id && (sub.status === 'active' || sub.status === 'past_due' || sub.status === 'trialing')) {
    return { allowed: false, reason: 'already_subscribed' }
  }
  if (!sub) return { allowed: true, trialDays: TRIAL_DAYS, trialEnd: null, introEligible: true }

  const trialEndMs = sub.trial_ends_at ? Date.parse(sub.trial_ends_at) : NaN
  const midTrial = sub.status === 'trialing' && trialEndMs > now.getTime()
  if (!midTrial) return { allowed: true, trialDays: null, trialEnd: null, introEligible: false }

  const earliest = now.getTime() + MIN_CHECKOUT_TRIAL_DAYS * 86_400_000
  return {
    allowed: true,
    trialDays: null,
    trialEnd: Math.floor(Math.max(trialEndMs, earliest) / 1000),
    introEligible: !sub.intro_offer_used,
  }
}

// ---- mirroring Stripe into the table ----------------------------------------

export function mapStripeStatus(status: string): SubscriptionStatus {
  switch (status) {
    case 'trialing':
    case 'active':
    case 'past_due':
    case 'canceled':
    case 'incomplete':
      return status
    case 'unpaid': // retries exhausted
    case 'incomplete_expired':
    case 'paused':
    default:
      return 'expired'
  }
}

/** The fields of a Stripe Subscription we read, so the mapper is testable without the SDK's full type. */
export type StripeSubscriptionLike = {
  id: string
  customer: string | { id: string }
  status: string
  cancel_at_period_end: boolean
  /** Flexible billing mode records a cancel-at-period-end as a date here and leaves cancel_at_period_end false. */
  cancel_at?: number | null
  trial_end: number | null
  livemode: boolean
  items: { data: { current_period_end: number; price: { recurring: { interval: string } | null } }[] }
}

const iso = (unixSeconds: number | null | undefined) =>
  typeof unixSeconds === 'number' ? new Date(unixSeconds * 1000).toISOString() : null

export function subscriptionColumns(sub: StripeSubscriptionLike) {
  const item = sub.items.data[0]
  const interval = item?.price.recurring?.interval
  return {
    stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    stripe_subscription_id: sub.id,
    status: mapStripeStatus(sub.status),
    billing_interval: interval === 'month' || interval === 'year' ? interval : null,
    trial_ends_at: iso(sub.trial_end),
    current_period_end: iso(item?.current_period_end),
    // A scheduled cancellation shows as cancel_at in flexible billing mode, so count either.
    cancel_at_period_end: sub.cancel_at_period_end || sub.cancel_at != null,
    livemode: sub.livemode,
    updated_at: new Date().toISOString(),
  }
}
