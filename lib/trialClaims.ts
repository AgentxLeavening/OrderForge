import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

// One free trial per person (migration 039, trial_claims). A trial is claimed
// against identifiers that are expensive to replace: the email address, the
// card's Stripe fingerprint, a connected marketplace shop. Raw emails are
// never stored, only a salted hash.

export type ClaimKind = 'email' | 'card' | 'shop'
export type Claim = { kind: ClaimKind; identifier: string }

/**
 * Collapses the aliases one mailbox can have, so a+1@gmail.com and a.b@gmail.com
 * count as the same person. Gmail ignores dots and everything after "+";
 * most other providers support "+tags" too, so those are dropped everywhere.
 * Dots are only meaningful outside Gmail, so they stay there.
 */
export function normalizeEmail(email: string): string {
  const [rawLocal, rawDomain = ''] = email.trim().toLowerCase().split('@')
  let domain = rawDomain
  let local = rawLocal.split('+')[0]
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    domain = 'gmail.com'
    local = local.replace(/\./g, '')
  }
  return `${local}@${domain}`
}

export function hashIdentifier(kind: ClaimKind, value: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${kind}:${value}`).digest('hex')
}

function claimSalt(): string {
  const salt = process.env.TRIAL_CLAIM_SALT
  if (!salt) throw new Error('TRIAL_CLAIM_SALT is not set — required for one-trial-per-person checks.')
  return salt
}

export const emailClaim = (email: string): Claim => ({
  kind: 'email',
  identifier: hashIdentifier('email', normalizeEmail(email), claimSalt()),
})

// Card fingerprints and shop ids are already opaque, but hashing them keeps
// the table free of anything that identifies a shop or card on its own.
export const cardClaim = (fingerprint: string): Claim => ({
  kind: 'card',
  identifier: hashIdentifier('card', fingerprint, claimSalt()),
})

export const shopClaim = (provider: string, externalShopId: string): Claim => ({
  kind: 'shop',
  identifier: hashIdentifier('shop', `${provider}:${externalShopId}`, claimSalt()),
})

export type ClaimResult = { ok: true } | { ok: false; conflicts: ClaimKind[] }

/**
 * Records `claims` for `userId`. A claim already held by the same user is fine
 * (re-checking is idempotent); one held by anyone else is a conflict, and
 * nothing is written, so a refused trial leaves no half-claimed identifiers.
 * Use the service-role client: the table has no policies on purpose.
 */
export async function claimTrial(admin: SupabaseClient, userId: string, claims: Claim[]): Promise<ClaimResult> {
  const conflicts: ClaimKind[] = []
  for (const c of claims) {
    const { data, error } = await admin
      .from('trial_claims')
      .select('claimed_by')
      .eq('kind', c.kind)
      .eq('identifier', c.identifier)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (data && data.claimed_by !== userId) conflicts.push(c.kind)
  }
  if (conflicts.length) return { ok: false, conflicts }

  const { error } = await admin
    .from('trial_claims')
    .upsert(claims.map(c => ({ ...c, claimed_by: userId })), { onConflict: 'kind,identifier', ignoreDuplicates: true })
  if (error) throw new Error(error.message)
  return { ok: true }
}

/** Soft signal for later review; never blocks anyone. Failures are logged, not thrown. */
export async function flagAbuse(admin: SupabaseClient, userId: string, reason: string, detail?: string) {
  const { error } = await admin.from('abuse_flags').insert({ user_id: userId, reason, detail: detail ?? null })
  if (error) console.error('[billing] could not record abuse flag:', error.message)
}
