import type { SupabaseClient } from '@supabase/supabase-js'
import { isProviderPaused } from './features'

// Marketplaces that only some accounts may use. Server-only: the allow lists
// come from non-public env vars, so the browser learns the result through
// /api/integrations/status instead of reading them.
//
// Etsy: the current Etsy app is a Seller App, which Etsy limits to the
// developer's own shop (no commercial use). Until Etsy grants commercial
// access, only the accounts in ETSY_ALLOWED_USERS can connect or sync Etsy;
// everyone else sees it as temporarily unavailable. The value is a
// comma-separated list of Supabase user ids and/or account emails. Unset or
// empty means nobody, so a missing variable fails closed. Once commercial
// access is approved, delete the etsy entry below to open Etsy to everyone.
const ALLOW_LIST_ENV: Record<string, string> = {
  etsy: 'ETSY_ALLOWED_USERS',
}

export type AccessUser = { id: string; email?: string | null }

export function parseAllowList(raw: string | undefined | null): string[] {
  return (raw || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
}

export function isUserInAllowList(list: readonly string[], user: AccessUser): boolean {
  if (list.includes(user.id.toLowerCase())) return true
  const email = user.email?.trim().toLowerCase()
  return !!email && list.includes(email)
}

function allowListFor(providerId: string): string[] | null {
  const envName = ALLOW_LIST_ENV[providerId]
  return envName ? parseAllowList(process.env[envName]) : null
}

/** Paused for this user: paused for everyone, or limited to an allow list they aren't on. */
export function isProviderPausedForUser(providerId: string, user: AccessUser): boolean {
  if (isProviderPaused(providerId)) return true
  const list = allowListFor(providerId)
  return list !== null && !isUserInAllowList(list, user)
}

export function pausedProvidersForUser(providerIds: readonly string[], user: AccessUser): string[] {
  return providerIds.filter(id => isProviderPausedForUser(id, user))
}

/**
 * Same check when only a user id is known (scheduled sync, webhooks). Looks
 * the account's email up only when the provider has an allow list and the id
 * alone isn't on it.
 */
export async function isProviderPausedForUserId(
  admin: SupabaseClient,
  providerId: string,
  userId: string
): Promise<boolean> {
  if (isProviderPaused(providerId)) return true
  const list = allowListFor(providerId)
  if (list === null) return false
  if (isUserInAllowList(list, { id: userId })) return false
  const { data, error } = await admin.auth.admin.getUserById(userId)
  if (error || !data?.user) return true
  return !isUserInAllowList(list, { id: userId, email: data.user.email })
}
