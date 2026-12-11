// What each plan can do, and which plan a subscription row currently means.
//
// Pure logic with no Supabase or Stripe imports, so it is unit-tested directly
// (test/entitlements.test.ts) and callable from API routes, server components
// and the webhook alike. The plan is derived from the `subscriptions` row
// (migration 039), never stored: the row says what Stripe told us, and this
// file decides what that is worth.
//
// Enforce on the server. A locked button in the UI is a courtesy; the API
// route behind it must call can() / withinLimit() itself.

export type Plan = 'free' | 'pro'

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'incomplete' | 'expired'

/** The columns of `subscriptions` that decide the plan. */
export type SubscriptionRow = {
  status: SubscriptionStatus
  trial_ends_at: string | null
  current_period_end: string | null
}

/** A failed renewal keeps Pro this long, so one declined card doesn't lock a maker out mid-order. */
export const PAST_DUE_GRACE_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

export function resolvePlan(sub: SubscriptionRow | null | undefined, now: Date = new Date()): Plan {
  if (!sub) return 'free'
  const t = now.getTime()
  switch (sub.status) {
    case 'active':
      return 'pro'
    case 'trialing':
      // A trial with no card has no Stripe subscription to end it for us, so
      // the date is the only thing that does. A missing date means no trial.
      return sub.trial_ends_at && t < Date.parse(sub.trial_ends_at) ? 'pro' : 'free'
    case 'past_due':
      return sub.current_period_end && t < Date.parse(sub.current_period_end) + PAST_DUE_GRACE_DAYS * DAY_MS
        ? 'pro'
        : 'free'
    default:
      // canceled, incomplete, expired
      return 'free'
  }
}

/** Whole days left in a running trial (rounded up), or null when not trialing. */
export function trialDaysLeft(sub: SubscriptionRow | null | undefined, now: Date = new Date()): number | null {
  if (!sub || sub.status !== 'trialing' || !sub.trial_ends_at) return null
  const ms = Date.parse(sub.trial_ends_at) - now.getTime()
  return ms > 0 ? Math.ceil(ms / DAY_MS) : null
}

// ---- features ---------------------------------------------------------------

/** Pro-only capabilities. Counts (orders, clients, connections) are LIMITS below. */
export type Feature =
  | 'stripe_checkout'
  | 'tax_export'
  | 'reorder_list'
  | 'recurring_orders'
  | 'expense_receipts'
  | 'unbranded_invoices'

const PRO_FEATURES: ReadonlySet<Feature> = new Set<Feature>([
  'stripe_checkout',
  'tax_export',
  'reorder_list',
  'recurring_orders',
  'expense_receipts',
  'unbranded_invoices',
])

export function can(plan: Plan, feature: Feature): boolean {
  return plan === 'pro' || !PRO_FEATURES.has(feature)
}

// ---- limits -----------------------------------------------------------------

export type Limit = 'orders_per_month' | 'clients' | 'marketplace_connections'

/** null = unlimited. */
const LIMITS: Record<Plan, Record<Limit, number | null>> = {
  free: { orders_per_month: 15, clients: 10, marketplace_connections: 1 },
  pro: { orders_per_month: null, clients: null, marketplace_connections: null },
}

export function limitFor(plan: Plan, limit: Limit): number | null {
  return LIMITS[plan][limit]
}

/**
 * Whether one more of something may be created, given how many already exist
 * (orders this calendar month, clients, connected shops). Checked at create
 * time only: going over the limit after a downgrade never deletes or hides
 * data, it just stops new records until the user upgrades or deletes some.
 */
export function withinLimit(plan: Plan, limit: Limit, used: number): boolean {
  const max = limitFor(plan, limit)
  return max === null || used < max
}

// ---- loading ----------------------------------------------------------------

/**
 * The slice of a Supabase client this needs, so the module stays free of the
 * Supabase import. Pass the service-role client (lib/supabase/admin.ts) from
 * server code that already verified `userId`; the user's own server client
 * works too because RLS lets them read their own row.
 */
type SubscriptionReader = {
  from(table: 'subscriptions'): {
    select(columns: string): {
      eq(column: 'user_id', value: string): {
        maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }>
      }
    }
  }
}

export async function getPlanForUser(client: SubscriptionReader, userId: string, now: Date = new Date()): Promise<Plan> {
  const { data, error } = await client
    .from('subscriptions')
    .select('status, trial_ends_at, current_period_end')
    .eq('user_id', userId)
    .maybeSingle()
  // A read failure must never hand out Pro; fall back to Free and let the
  // caller log if it cares.
  if (error) return 'free'
  return resolvePlan(data as SubscriptionRow | null, now)
}
