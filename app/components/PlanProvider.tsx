'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { can as planCan, type Feature, type Plan } from '@/lib/entitlements'

// The signed-in user's plan, for the UI. This only decides what to SHOW: the
// real enforcement is server-side (the plan-limit triggers, the marketplace
// connect route, the Stripe checkout route). A locked button is a courtesy.

export type BillingStatusResponse = {
  plan: Plan
  status: string
  trial_days_left: number | null
  billing_interval: 'month' | 'year' | null
  current_period_end: string | null
  cancel_at_period_end: boolean
  has_stripe_subscription: boolean
  usage: { orders_this_month: number; clients: number; marketplace_connections: number }
  limits: { orders_per_month: number | null; clients: number | null; marketplace_connections: number | null }
  billing_configured: boolean
  test_mode: boolean
}

type PlanContextValue = {
  /** False until the first status response (or failure) arrives. */
  ready: boolean
  status: BillingStatusResponse | null
  plan: Plan
  /** True while loading or if the status could not be loaded: never flash a lock at a paying user. */
  can: (feature: Feature) => boolean
  refresh: () => Promise<void>
}

const PlanContext = createContext<PlanContextValue>({
  ready: false,
  status: null,
  plan: 'free',
  can: () => true,
  refresh: async () => {},
})

export function PlanProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<BillingStatusResponse | null>(null)
  const [ready, setReady] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/billing/status', { cache: 'no-store' })
      setStatus(res.ok ? ((await res.json()) as BillingStatusResponse) : null)
    } catch {
      setStatus(null)
    }
    setReady(true)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; state is set after the awaited response
    void refresh()
  }, [refresh])

  const value = useMemo<PlanContextValue>(() => {
    const plan = status?.plan ?? 'free'
    return {
      ready,
      status,
      plan,
      can: (feature) => !ready || !status || planCan(plan, feature),
      refresh,
    }
  }, [ready, status, refresh])

  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>
}

export const usePlan = () => useContext(PlanContext)
