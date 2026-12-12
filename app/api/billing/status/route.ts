import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { billingConfigured, billingTestMode } from '@/lib/billing'
import { billingStatus, ensureSubscription, getUsage } from '@/lib/billingServer'
import { limitFor } from '@/lib/entitlements'

// GET /api/billing/status — the signed-in user's plan, trial, usage and limits.
// This is also where a new user's trial starts: the first call after their
// email is confirmed creates the subscriptions row (see ensureSubscription).
export async function GET() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  try {
    const admin = createSupabaseAdminClient()
    const sub = await ensureSubscription(admin, user)
    const status = billingStatus(sub)
    const usage = await getUsage(admin, user.id)
    return NextResponse.json({
      ...status,
      usage,
      limits: {
        orders_per_month: limitFor(status.plan, 'orders_per_month'),
        clients: limitFor(status.plan, 'clients'),
        marketplace_connections: limitFor(status.plan, 'marketplace_connections'),
      },
      billing_configured: billingConfigured(),
      test_mode: billingTestMode(),
    })
  } catch (err) {
    console.error('[billing] status failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Could not load billing status' }, { status: 500 })
  }
}
