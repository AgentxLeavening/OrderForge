import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { pausedProvidersForUser } from '@/lib/providerAccess'

const PROVIDER_IDS = ['etsy', 'ebay', 'shopify', 'tiktok', 'facebook']

// GET /api/integrations/status — connection status for the signed-in user,
// deliberately excluding tokens (this response reaches the browser).
export async function GET() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('marketplace_connections')
    .select('provider, external_shop_name, last_synced_at, last_sync_error, created_at')
    .eq('user_id', user.id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // Which marketplaces this account can't connect or sync right now, so the
  // Settings page shows them as unavailable instead of offering buttons that fail.
  return NextResponse.json({ connections: data || [], paused: pausedProvidersForUser(PROVIDER_IDS, user) })
}
