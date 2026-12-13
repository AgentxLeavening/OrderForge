'use client'

import Link from 'next/link'
import { usePlan } from './PlanProvider'

// The plan-limit triggers (migration 040) raise "Free plan limit reached: ...".
// Matching the message is deliberate: it is what the browser gets back from a
// direct insert, and the hint field is not always carried through.
export const isPlanLimitMessage = (message: string | null | undefined) =>
  !!message && message.startsWith('Free plan limit reached')

/** The red error text for a refused insert, with a way out when it is a plan limit. */
export function PlanLimitError({ message }: { message: string }) {
  return (
    <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg mb-4 text-sm">
      <p>{message}</p>
      {isPlanLimitMessage(message) && (
        <Link href="/dashboard/billing" className="inline-block mt-2 text-indigo-300 hover:text-indigo-200 font-medium underline underline-offset-2">
          See plans
        </Link>
      )}
    </div>
  )
}

const WARN_AT = 0.8

/**
 * "12 of 15 free orders used this month". Shows only on Free, and stays quiet
 * (grey) until the user is close, so it informs without nagging. Renders
 * nothing while the plan is loading or when it can't be read: never flash a
 * limit at someone who may be on Pro.
 */
export function UsageNote({ kind }: { kind: 'orders' | 'clients' }) {
  const { ready, status, plan } = usePlan()
  if (!ready || !status || plan !== 'free') return null

  const used = kind === 'orders' ? status.usage.orders_this_month : status.usage.clients
  const limit = kind === 'orders' ? status.limits.orders_per_month : status.limits.clients
  if (limit === null) return null

  const noun = kind === 'orders' ? 'orders' : 'clients'
  const when = kind === 'orders' ? ' this month' : ''
  const atLimit = used >= limit
  const nearLimit = used >= limit * WARN_AT

  const tone = atLimit
    ? 'bg-red-500/10 border-red-500/20 text-red-300'
    : nearLimit
      ? 'bg-amber-500/10 border-amber-500/20 text-amber-300'
      : 'bg-gray-800/60 border-gray-700 text-gray-400'

  return (
    <div className={`border rounded-lg px-3 py-2 mb-4 text-xs flex items-center justify-between gap-3 ${tone}`}>
      <span>
        {atLimit
          ? `You've used all ${limit} free ${noun}${when}.`
          : `${used} of ${limit} free ${noun} used${when}.`}
        {kind === 'orders' && " Orders imported from your shop don't count."}
      </span>
      {nearLimit && (
        <Link href="/dashboard/billing" className="shrink-0 font-medium underline underline-offset-2">
          See plans
        </Link>
      )}
    </div>
  )
}
