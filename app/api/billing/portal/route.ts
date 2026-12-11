import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { billingConfigured, billingStripe } from '@/lib/billing'
import { readSubscription } from '@/lib/billingServer'

// POST /api/billing/portal — Stripe's hosted billing portal (cancel, change
// card, past invoices) for the signed-in user. The customer id comes from our
// own table, never from the request.
export async function POST() {
  if (!billingConfigured()) {
    return NextResponse.json({ error: 'Billing is not set up on this deployment yet.' }, { status: 503 })
  }

  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  try {
    const sub = await readSubscription(createSupabaseAdminClient(), user.id)
    if (!sub?.stripe_customer_id) {
      return NextResponse.json({ error: 'No billing account yet. Upgrade first.' }, { status: 404 })
    }
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
    const session = await billingStripe().billingPortal.sessions.create({
      customer: sub.stripe_customer_id,
      return_url: `${appUrl}/dashboard/billing`,
    })
    return NextResponse.json({ url: session.url })
  } catch (err) {
    console.error('[billing] portal failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Could not open the billing portal' }, { status: 500 })
  }
}
