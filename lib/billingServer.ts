import type { SupabaseClient, User } from '@supabase/supabase-js'
import { TRIAL_DAYS, type StoredSubscription } from './billing'
import { emailClaim, shopClaim, claimTrial, flagAbuse } from './trialClaims'
import { resolvePlan, trialDaysLeft, type Plan } from './entitlements'

// Server-side glue between a signed-in user and their `subscriptions` row.
// Every function takes the service-role client: the table's writes are
// service-role only, by design.

export type SubscriptionRecord = StoredSubscription & {
  user_id: string
  stripe_customer_id: string | null
  billing_interval: 'month' | 'year' | null
  current_period_end: string | null
  cancel_at_period_end: boolean
}

export async function readSubscription(admin: SupabaseClient, userId: string): Promise<SubscriptionRecord | null> {
  const { data, error } = await admin.from('subscriptions').select('*').eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  return data as SubscriptionRecord | null
}

/**
 * The user's subscription row, starting their no-card trial the first time we
 * see a confirmed email. Returns null (= Free, no trial) when the email is not
 * confirmed yet or the claim check cannot run. A person whose email has
 * already had a trial gets an 'expired' row, so this runs once per user.
 */
export async function ensureSubscription(admin: SupabaseClient, user: User): Promise<SubscriptionRecord | null> {
  const existing = await readSubscription(admin, user.id)
  if (existing) return existing
  if (!user.email || !user.email_confirmed_at) return null

  let granted: boolean
  try {
    const result = await claimTrial(admin, user.id, [emailClaim(user.email)])
    granted = result.ok
    if (!result.ok) await flagAbuse(admin, user.id, 'email_trial_reuse', result.conflicts.join(','))
  } catch (err) {
    // Misconfiguration (e.g. no TRIAL_CLAIM_SALT) must never hand out unlimited trials.
    console.error('[billing] trial claim check failed:', err instanceof Error ? err.message : err)
    return null
  }

  const row: { user_id: string; status: string; trial_ends_at: string | null } = granted
    ? { user_id: user.id, status: 'trialing', trial_ends_at: new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString() }
    : { user_id: user.id, status: 'expired', trial_ends_at: null }
  const { error } = await admin.from('subscriptions').upsert(row, { onConflict: 'user_id', ignoreDuplicates: true })
  if (error) throw new Error(error.message)
  return readSubscription(admin, user.id)
}

export type Usage = { orders_this_month: number; clients: number; marketplace_connections: number }

export async function getUsage(admin: SupabaseClient, userId: string, now: Date = new Date()): Promise<Usage> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
  // Orders the sync, quotes or cron created (imported = true, set by a trigger)
  // don't count toward the Free cap; only orders the user added by hand do.
  const count = async (table: string, since?: string) => {
    let q = admin.from(table).select('*', { count: 'exact', head: true }).eq('user_id', userId)
    if (table === 'orders') q = q.eq('imported', false)
    if (since) q = q.gte('created_at', since)
    const { count: n, error } = await q
    if (error) throw new Error(`${table}: ${error.message}`)
    return n ?? 0
  }
  const [orders, clients, connections] = await Promise.all([
    count('orders', monthStart),
    count('clients'),
    count('marketplace_connections'),
  ])
  return { orders_this_month: orders, clients, marketplace_connections: connections }
}

export type BillingStatus = {
  plan: Plan
  status: string
  trial_days_left: number | null
  billing_interval: 'month' | 'year' | null
  current_period_end: string | null
  cancel_at_period_end: boolean
  has_stripe_subscription: boolean
}

export function billingStatus(sub: SubscriptionRecord | null, now: Date = new Date()): BillingStatus {
  return {
    plan: resolvePlan(sub, now),
    status: sub?.status ?? 'none',
    trial_days_left: trialDaysLeft(sub, now),
    billing_interval: sub?.billing_interval ?? null,
    current_period_end: sub?.current_period_end ?? null,
    cancel_at_period_end: sub?.cancel_at_period_end ?? false,
    has_stripe_subscription: !!sub?.stripe_subscription_id,
  }
}

/**
 * One trial per connected shop. Called when a marketplace connection learns
 * which shop it is. If another account already trialed with this shop, a
 * card-less trial here ends immediately (a trial with a card on file is left
 * alone and only flagged: the card check handles those). Never throws: a
 * failed check must not break connecting a shop.
 */
export async function claimShopForTrial(admin: SupabaseClient, userId: string, provider: string, externalShopId: string) {
  try {
    const result = await claimTrial(admin, userId, [shopClaim(provider, externalShopId)])
    if (result.ok) return
    await flagAbuse(admin, userId, 'shop_trial_reuse', `${provider}:${externalShopId}`)
    await admin
      .from('subscriptions')
      .update({ status: 'expired', trial_ends_at: null, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('status', 'trialing')
      .is('stripe_subscription_id', null)
  } catch (err) {
    console.error('[billing] shop trial claim failed:', err instanceof Error ? err.message : err)
  }
}
