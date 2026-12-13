import { describe, it, expect } from 'vitest'
import { planCheckout, mapStripeStatus, subscriptionColumns, TRIAL_DAYS, type StoredSubscription } from '../lib/billing'
import { normalizeEmail, hashIdentifier } from '../lib/trialClaims'

const NOW = new Date('2026-12-11T12:00:00Z')
const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString()
const stored = (over: Partial<StoredSubscription>): StoredSubscription => ({
  status: 'trialing',
  trial_ends_at: day(10),
  intro_offer_used: false,
  stripe_subscription_id: null,
  ...over,
})

describe('planCheckout', () => {
  it('gives a fresh trial and the intro offer to someone who never trialed', () => {
    expect(planCheckout(null, NOW)).toEqual({ allowed: true, trialDays: TRIAL_DAYS, trialEnd: null, introEligible: true })
  })

  it('keeps the remaining trial for someone mid-trial, with the offer', () => {
    const plan = planCheckout(stored({ trial_ends_at: day(10) }), NOW)
    expect(plan).toMatchObject({ allowed: true, trialDays: null, introEligible: true })
    expect(plan.allowed && plan.trialEnd).toBe(Math.floor(Date.parse(day(10)) / 1000))
  })

  it('rounds a nearly finished trial up to the 2-day Checkout minimum', () => {
    const plan = planCheckout(stored({ trial_ends_at: new Date(NOW.getTime() + 3_600_000).toISOString() }), NOW)
    expect(plan.allowed && plan.trialEnd).toBe(Math.floor((NOW.getTime() + 2 * 86_400_000) / 1000))
  })

  it('withholds the offer once it was used', () => {
    expect(planCheckout(stored({ intro_offer_used: true }), NOW)).toMatchObject({ allowed: true, introEligible: false })
  })

  it('gives no trial and no offer after the trial ended', () => {
    expect(planCheckout(stored({ trial_ends_at: day(-3) }), NOW)).toEqual({ allowed: true, trialDays: null, trialEnd: null, introEligible: false })
    expect(planCheckout(stored({ status: 'expired', trial_ends_at: null }), NOW)).toMatchObject({ introEligible: false, trialEnd: null })
  })

  it('refuses when already subscribed through Stripe', () => {
    expect(planCheckout(stored({ status: 'active', stripe_subscription_id: 'sub_1' }), NOW)).toEqual({ allowed: false, reason: 'already_subscribed' })
    expect(planCheckout(stored({ status: 'trialing', stripe_subscription_id: 'sub_1' }), NOW)).toEqual({ allowed: false, reason: 'already_subscribed' })
  })

  it('lets a canceled subscriber start again, without a trial or offer', () => {
    expect(planCheckout(stored({ status: 'canceled', stripe_subscription_id: 'sub_1', trial_ends_at: day(-40) }), NOW))
      .toEqual({ allowed: true, trialDays: null, trialEnd: null, introEligible: false })
  })
})

describe('mapStripeStatus', () => {
  it('passes through the ones we model and expires the dead ones', () => {
    expect(mapStripeStatus('trialing')).toBe('trialing')
    expect(mapStripeStatus('active')).toBe('active')
    expect(mapStripeStatus('past_due')).toBe('past_due')
    expect(mapStripeStatus('unpaid')).toBe('expired')
    expect(mapStripeStatus('incomplete_expired')).toBe('expired')
    expect(mapStripeStatus('paused')).toBe('expired')
  })
})

describe('subscriptionColumns', () => {
  it('mirrors a Stripe subscription', () => {
    const cols = subscriptionColumns({
      id: 'sub_1',
      customer: 'cus_1',
      status: 'trialing',
      cancel_at_period_end: false,
      trial_end: 1_800_000_000,
      livemode: false,
      items: { data: [{ current_period_end: 1_800_000_000, price: { recurring: { interval: 'year' } } }] },
    })
    expect(cols).toMatchObject({
      stripe_customer_id: 'cus_1',
      stripe_subscription_id: 'sub_1',
      status: 'trialing',
      billing_interval: 'year',
      trial_ends_at: new Date(1_800_000_000_000).toISOString(),
      current_period_end: new Date(1_800_000_000_000).toISOString(),
      livemode: false,
    })
  })

  it('accepts an expanded customer and tolerates no items', () => {
    const cols = subscriptionColumns({
      id: 'sub_2',
      customer: { id: 'cus_2' },
      status: 'active',
      cancel_at_period_end: true,
      trial_end: null,
      livemode: true,
      items: { data: [] },
    })
    expect(cols).toMatchObject({ stripe_customer_id: 'cus_2', billing_interval: null, trial_ends_at: null, current_period_end: null, cancel_at_period_end: true })
  })
})

describe('subscriptionColumns cancellation', () => {
  const base = {
    id: 'sub_3',
    customer: 'cus_3',
    status: 'trialing',
    trial_end: 1_800_000_000,
    livemode: false,
    items: { data: [{ current_period_end: 1_800_000_000, price: { recurring: { interval: 'month' } } }] },
  }

  it('treats a cancel_at date as a pending cancellation (flexible billing mode)', () => {
    const cols = subscriptionColumns({ ...base, cancel_at_period_end: false, cancel_at: 1_800_000_000 })
    expect(cols.cancel_at_period_end).toBe(true)
  })

  it('is not cancelling when neither field is set', () => {
    expect(subscriptionColumns({ ...base, cancel_at_period_end: false, cancel_at: null }).cancel_at_period_end).toBe(false)
    expect(subscriptionColumns({ ...base, cancel_at_period_end: false }).cancel_at_period_end).toBe(false)
  })
})

describe('normalizeEmail', () => {
  it('collapses gmail dots, +tags and the googlemail domain', () => {
    const a = normalizeEmail('Jane.Doe+shop@gmail.com')
    expect(a).toBe('janedoe@gmail.com')
    expect(normalizeEmail('janedoe@googlemail.com')).toBe(a)
    expect(normalizeEmail('j.a.n.e.d.o.e@gmail.com')).toBe(a)
  })

  it('drops +tags but keeps dots on other domains', () => {
    expect(normalizeEmail('  Jane.Doe+x@Example.com ')).toBe('jane.doe@example.com')
  })
})

describe('hashIdentifier', () => {
  it('is stable, salted and separated by kind', () => {
    expect(hashIdentifier('email', 'a@b.c', 's1')).toBe(hashIdentifier('email', 'a@b.c', 's1'))
    expect(hashIdentifier('email', 'a@b.c', 's1')).not.toBe(hashIdentifier('email', 'a@b.c', 's2'))
    expect(hashIdentifier('email', 'x', 's')).not.toBe(hashIdentifier('card', 'x', 's'))
    expect(hashIdentifier('email', 'a@b.c', 's1')).toMatch(/^[0-9a-f]{64}$/)
  })
})
