import { describe, it, expect } from 'vitest'
import { resolvePlan, trialDaysLeft, can, withinLimit, limitFor, PAST_DUE_GRACE_DAYS, type SubscriptionRow } from '../lib/entitlements'

const NOW = new Date('2026-12-11T12:00:00Z')
const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString()
const sub = (over: Partial<SubscriptionRow>): SubscriptionRow => ({
  status: 'active',
  trial_ends_at: null,
  current_period_end: null,
  ...over,
})

describe('resolvePlan', () => {
  it('is free with no subscription row', () => {
    expect(resolvePlan(null, NOW)).toBe('free')
    expect(resolvePlan(undefined, NOW)).toBe('free')
  })

  it('is pro while active', () => {
    expect(resolvePlan(sub({ status: 'active' }), NOW)).toBe('pro')
  })

  it('is pro during a trial and free once it ends', () => {
    expect(resolvePlan(sub({ status: 'trialing', trial_ends_at: day(3) }), NOW)).toBe('pro')
    expect(resolvePlan(sub({ status: 'trialing', trial_ends_at: day(-1) }), NOW)).toBe('free')
  })

  it('treats a trial with no end date as no trial', () => {
    expect(resolvePlan(sub({ status: 'trialing', trial_ends_at: null }), NOW)).toBe('free')
  })

  it('keeps pro through the past-due grace period only', () => {
    const inGrace = sub({ status: 'past_due', current_period_end: day(-(PAST_DUE_GRACE_DAYS - 1)) })
    const pastGrace = sub({ status: 'past_due', current_period_end: day(-(PAST_DUE_GRACE_DAYS + 1)) })
    expect(resolvePlan(inGrace, NOW)).toBe('pro')
    expect(resolvePlan(pastGrace, NOW)).toBe('free')
    expect(resolvePlan(sub({ status: 'past_due', current_period_end: null }), NOW)).toBe('free')
  })

  it.each(['canceled', 'incomplete', 'expired'] as const)('is free when %s', (status) => {
    expect(resolvePlan(sub({ status, trial_ends_at: day(5), current_period_end: day(5) }), NOW)).toBe('free')
  })
})

describe('trialDaysLeft', () => {
  it('rounds partial days up', () => {
    expect(trialDaysLeft(sub({ status: 'trialing', trial_ends_at: new Date(NOW.getTime() + 3_600_000).toISOString() }), NOW)).toBe(1)
    expect(trialDaysLeft(sub({ status: 'trialing', trial_ends_at: day(14) }), NOW)).toBe(14)
  })

  it('is null when not trialing or already over', () => {
    expect(trialDaysLeft(null, NOW)).toBeNull()
    expect(trialDaysLeft(sub({ status: 'active', trial_ends_at: day(5) }), NOW)).toBeNull()
    expect(trialDaysLeft(sub({ status: 'trialing', trial_ends_at: day(-1) }), NOW)).toBeNull()
  })
})

describe('can', () => {
  it('gates pro features and allows them on pro', () => {
    expect(can('free', 'tax_export')).toBe(false)
    expect(can('free', 'stripe_checkout')).toBe(false)
    expect(can('pro', 'tax_export')).toBe(true)
    expect(can('pro', 'unbranded_invoices')).toBe(true)
  })
})

describe('withinLimit', () => {
  it('stops free at the limit, not before', () => {
    expect(withinLimit('free', 'orders_per_month', 14)).toBe(true)
    expect(withinLimit('free', 'orders_per_month', 15)).toBe(false)
    expect(withinLimit('free', 'clients', 9)).toBe(true)
    expect(withinLimit('free', 'clients', 10)).toBe(false)
    expect(withinLimit('free', 'marketplace_connections', 0)).toBe(true)
    expect(withinLimit('free', 'marketplace_connections', 1)).toBe(false)
  })

  it('never limits pro', () => {
    expect(limitFor('pro', 'clients')).toBeNull()
    expect(withinLimit('pro', 'orders_per_month', 100000)).toBe(true)
  })
})
