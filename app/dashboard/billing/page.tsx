'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { usePlan } from '@/app/components/PlanProvider'
import { BRAND_NAME } from '@/lib/brand'

// Plans, usage and upgrade. Prices are display text here; the amounts that are
// actually charged live on the Stripe prices (BILLING_PRICE_MONTHLY/YEARLY).
const PRO_FEATURES = [
  'Unlimited orders and clients',
  'All marketplace connections',
  'Card payments on quotes and invoices',
  'Tax export and reorder list',
  'Recurring expenses and receipts',
  'Invoices without the footer',
]

const FREE_FEATURES = ['15 orders a month', '10 clients', '1 marketplace connection', 'Payment tracking and Venmo/PayPal buttons', 'Basic reports']

async function postJson(url: string, body?: unknown): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.url) throw new Error(data.error || 'Something went wrong')
  return data.url as string
}

export default function BillingPage() {
  return (
    <Suspense fallback={null}>
      <BillingContent />
    </Suspense>
  )
}

function BillingContent() {
  const { ready, status, refresh } = usePlan()
  const params = useSearchParams()
  const checkout = params.get('checkout')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  // Coming back from Checkout: the webhook may land a moment after the redirect.
  useEffect(() => {
    if (checkout !== 'success') return
    const timers = [1500, 4000, 8000].map(ms => setTimeout(() => { void refresh() }, ms))
    return () => timers.forEach(clearTimeout)
  }, [checkout, refresh])

  async function go(key: string, url: string, body?: unknown) {
    setBusy(key)
    setError('')
    try {
      window.location.href = await postJson(url, body)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setBusy(null)
    }
  }

  const isPro = status?.plan === 'pro'
  const subscribed = !!status?.has_stripe_subscription
  const usage = status?.usage
  const limits = status?.limits

  const meter = (label: string, used: number | undefined, max: number | null | undefined) => (
    <div key={label} className="flex justify-between text-sm">
      <span className="text-gray-400">{label}</span>
      <span className="text-white">{used ?? 0}{max === null || max === undefined ? '' : ` / ${max}`}{max === null ? ' (unlimited)' : ''}</span>
    </div>
  )

  return (
    <div className="p-6 md:p-8 max-w-4xl">
      <h1 className="text-2xl font-bold text-white mb-1">Plan &amp; billing</h1>
      <p className="text-gray-400 text-sm mb-6">{BRAND_NAME} is free for small shops. Pro removes the limits.</p>

      {checkout === 'success' && (
        <div className="mb-4 rounded-lg border border-green-800 bg-green-950/40 text-green-300 text-sm px-4 py-3">
          Thanks! Your subscription is being set up. This page updates in a moment.
        </div>
      )}
      {checkout === 'cancelled' && (
        <div className="mb-4 rounded-lg border border-gray-700 bg-gray-900 text-gray-300 text-sm px-4 py-3">Checkout cancelled. Nothing was charged.</div>
      )}
      {status?.test_mode && (
        <div className="mb-4 rounded-lg border border-yellow-800 bg-yellow-950/40 text-yellow-300 text-sm px-4 py-3">
          Billing is in test mode. Use Stripe&apos;s test card numbers; no real money moves.
        </div>
      )}
      {error && <p className="mb-4 text-red-400 text-sm">{error}</p>}

      {!ready ? (
        <p className="text-gray-500 text-sm">Loading…</p>
      ) : !status ? (
        <p className="text-red-400 text-sm">Couldn&apos;t load your plan. Try refreshing.</p>
      ) : (
        <>
          <section className="bg-gray-900 border border-gray-800 rounded-xl p-6 mb-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-gray-400 text-xs uppercase tracking-wide">Current plan</p>
                <p className="text-xl font-semibold text-white">
                  {isPro ? 'Pro' : 'Free'}
                  {status.status === 'trialing' && status.trial_days_left !== null && (
                    <span className="ml-2 text-sm font-normal text-indigo-300">
                      free trial, {status.trial_days_left} day{status.trial_days_left === 1 ? '' : 's'} left
                    </span>
                  )}
                  {status.status === 'past_due' && <span className="ml-2 text-sm font-normal text-yellow-400">payment failed, please update your card</span>}
                </p>
                {status.cancel_at_period_end && status.current_period_end && (
                  <p className="text-sm text-gray-400 mt-1">Cancels on {new Date(status.current_period_end).toLocaleDateString()}.</p>
                )}
              </div>
              {subscribed && (
                <button
                  onClick={() => go('portal', '/api/billing/portal')}
                  disabled={busy !== null}
                  className="bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-white text-sm px-4 py-2 rounded-lg"
                >
                  {busy === 'portal' ? 'Opening…' : 'Manage billing'}
                </button>
              )}
            </div>
            <div className="space-y-1.5 border-t border-gray-800 pt-4">
              {meter('Orders this month', usage?.orders_this_month, limits?.orders_per_month)}
              {meter('Clients', usage?.clients, limits?.clients)}
              {meter('Marketplace connections', usage?.marketplace_connections, limits?.marketplace_connections)}
            </div>
          </section>

          <div className="grid md:grid-cols-2 gap-6">
            <section className="bg-gray-900 border border-gray-800 rounded-xl p-6">
              <h2 className="text-white font-semibold">Free</h2>
              <p className="text-2xl font-bold text-white my-2">$0</p>
              <ul className="text-sm text-gray-400 space-y-1.5">{FREE_FEATURES.map(f => <li key={f}>• {f}</li>)}</ul>
            </section>

            <section className="bg-gray-900 border border-indigo-700 rounded-xl p-6">
              <h2 className="text-white font-semibold">Pro</h2>
              <p className="text-2xl font-bold text-white my-2">$12<span className="text-sm font-normal text-gray-400"> / month</span></p>
              <p className="text-gray-400 text-sm mb-3">or $99 a year</p>
              <ul className="text-sm text-gray-300 space-y-1.5 mb-5">{PRO_FEATURES.map(f => <li key={f}>• {f}</li>)}</ul>

              {subscribed ? (
                <p className="text-sm text-gray-400">Change or cancel your plan under Manage billing.</p>
              ) : !status.billing_configured ? (
                <p className="text-sm text-gray-500">Upgrades aren&apos;t available on this deployment yet.</p>
              ) : (
                <div className="space-y-2">
                  <button
                    onClick={() => go('year', '/api/billing/checkout', { interval: 'year' })}
                    disabled={busy !== null}
                    className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg"
                  >
                    {busy === 'year' ? 'Redirecting…' : 'Go Pro, yearly'}
                  </button>
                  <button
                    onClick={() => go('month', '/api/billing/checkout', { interval: 'month' })}
                    disabled={busy !== null}
                    className="w-full bg-gray-800 hover:bg-gray-700 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg"
                  >
                    {busy === 'month' ? 'Redirecting…' : 'Go Pro, monthly'}
                  </button>
                  <p className="text-xs text-gray-500 pt-1">
                    {status.status === 'trialing' ? (
                      <>
                        Add a card while your free trial is running and your first term is discounted:
                        $75 for the first year (then $99), or $7.99 for the first month (then $12).
                        You aren&apos;t charged until the trial ends, and you can cancel any time before.
                      </>
                    ) : (
                      <>You&apos;ll be charged today at the regular price. Cancel any time from Manage billing.</>
                    )}
                  </p>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
