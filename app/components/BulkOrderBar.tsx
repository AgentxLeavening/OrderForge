'use client'

import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { bulkDelete, bulkSetStatus, loadBulkImpact, type BulkImpact, type BulkResult } from '@/lib/bulkOrders'
import { unitShort } from '@/lib/inventory'

export type BulkOrder = {
  id: string
  title: string
  order_number: string
  status: string
  external_source?: string | null
}

type Pending = { kind: 'status'; status: string } | { kind: 'delete' }

const STATUS_OPTIONS = [
  { key: 'inquiry', label: 'Inquiry' },
  { key: 'quoted', label: 'Quoted' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'complete', label: 'Complete' },
  { key: 'cancelled', label: 'Cancelled' },
]

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
const money = (n: number) => `$${Math.abs(n).toFixed(2)}`
const amountText = (n: number) => String(Math.round(n * 100) / 100)

// The action bar that appears while orders are selected on the dashboard, and
// the confirmation popup for the two actions that can't be casually undone:
// cancelling (restocks materials) and deleting (restocks, then removes the
// order, its invoice, line items, payment records and time entries).
export default function BulkOrderBar({
  selected,
  onClear,
  onChanged,
}: {
  selected: BulkOrder[]
  onClear: () => void
  onChanged: () => void
}) {
  const [pending, setPending] = useState<Pending | null>(null)
  const [impact, setImpact] = useState<BulkImpact | null>(null)
  const [impactError, setImpactError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<BulkResult['failed']>([])
  const [notice, setNotice] = useState('')
  const [statusValue, setStatusValue] = useState('')
  const confirmRef = useRef<HTMLButtonElement>(null)
  const loadToken = useRef(0)

  const close = () => { loadToken.current++; setPending(null); setImpact(null); setFailed([]) }

  // For a status move, orders already in that status are left out of the count
  // and the work; deleting always applies to the whole selection.
  const targets = pending?.kind === 'status' ? selected.filter(o => o.status !== pending.status) : selected
  // Impact is loaded when the popup opens (an event, not an effect), and a
  // counter drops the answer if the popup was closed or reopened meanwhile.
  const openPopup = (next: Pending) => {
    const ids = (next.kind === 'status' ? selected.filter(o => o.status !== next.status) : selected).map(o => o.id)
    const token = ++loadToken.current
    setImpact(null)
    setImpactError(false)
    setFailed([])
    setPending(next)
    loadBulkImpact(supabase, ids)
      .then(i => { if (loadToken.current === token) setImpact(i) })
      .catch(() => { if (loadToken.current === token) setImpactError(true) })
  }

  useEffect(() => {
    if (!pending) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pending, busy])

  useEffect(() => {
    if (pending && impact) confirmRef.current?.focus()
  }, [pending, impact])

  const finish = (verb: string, result: BulkResult) => {
    setBusy(false)
    onChanged()
    if (result.failed.length === 0) {
      setNotice(`${verb} ${plural(result.done.length, 'order')}.`)
      close()
      onClear()
      setTimeout(() => setNotice(''), 4000)
    } else {
      setNotice(`${verb} ${result.done.length} of ${result.done.length + result.failed.length}.`)
      setFailed(result.failed)
    }
  }

  const runStatus = async (status: string, ids: string[]) => {
    setBusy(true)
    finish('Moved', await bulkSetStatus(supabase, ids, status))
  }

  const onPickStatus = (status: string) => {
    setStatusValue('')
    if (!status) return
    const moving = selected.filter(o => o.status !== status)
    if (moving.length === 0) { setNotice('Those orders are already in that status.'); setTimeout(() => setNotice(''), 3000); return }
    // Cancelled gives materials back, so it gets the popup. Other moves are
    // routine and reversible, so they just happen (like dragging a card).
    if (status === 'cancelled') openPopup({ kind: 'status', status })
    else runStatus(status, moving.map(o => o.id))
  }

  const confirm = async () => {
    if (!pending || !targets.length) return
    setBusy(true)
    const ids = targets.map(o => o.id)
    if (pending.kind === 'delete') finish('Deleted', await bulkDelete(supabase, ids))
    else finish(pending.status === 'cancelled' ? 'Cancelled' : 'Moved', await bulkSetStatus(supabase, ids, pending.status))
  }

  const importedCount = targets.filter(o => o.external_source).length
  const isDelete = pending?.kind === 'delete'
  const count = targets.length

  return (
    <>
      <div
        role="region"
        aria-label="Bulk actions"
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-3xl bg-gray-900 border border-indigo-500/40 shadow-xl shadow-black/40 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3"
      >
        <p className="text-white text-sm font-semibold">
          {plural(selected.length, 'order')} selected
        </p>
        <button type="button" onClick={onClear} className="text-gray-400 hover:text-white text-sm cursor-pointer">Clear</button>
        {notice && <p className="text-gray-400 text-xs" role="status">{notice}</p>}

        <div className="ml-auto flex items-center gap-2">
          <label className="sr-only" htmlFor="bulk-status">Move selected orders to</label>
          <select
            id="bulk-status"
            value={statusValue}
            disabled={busy || selected.length === 0}
            onChange={e => onPickStatus(e.target.value)}
            className="bg-gray-800 border border-gray-700 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-indigo-500"
          >
            <option value="">Move to…</option>
            {STATUS_OPTIONS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <button
            type="button"
            disabled={busy || selected.length === 0}
            onClick={() => openPopup({ kind: 'delete' })}
            className="bg-red-600/90 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-lg transition cursor-pointer"
          >
            Delete
          </button>
        </div>
      </div>

      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onMouseDown={e => { if (e.target === e.currentTarget && !busy) close() }}>
          <div role="dialog" aria-modal="true" aria-labelledby="bulk-title" className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-gray-900 border border-gray-700 rounded-2xl p-6">
            <h2 id="bulk-title" className="text-white text-lg font-bold">
              {isDelete ? `Delete ${plural(count, 'order')}?` : `Cancel ${plural(count, 'order')}?`}
            </h2>

            {!isDelete && pending.kind === 'status' && selected.length > count && (
              <p className="text-gray-500 text-xs mt-1">{plural(selected.length - count, 'selected order')} already in that status will be skipped.</p>
            )}

            <div className="mt-4 space-y-4 text-sm">
              {impactError && (
                <p className="text-amber-300">Couldn&apos;t check what this will affect. You can still continue; materials are put back either way.</p>
              )}
              {!impact && !impactError && <p className="text-gray-400">Checking what this will affect…</p>}

              {impact && (
                <>
                  <section>
                    <h3 className="text-gray-300 font-semibold mb-1">Materials</h3>
                    {impact.restock.length > 0 ? (
                      <>
                        <p className="text-gray-400 mb-2">
                          These go back into your inventory ({plural(impact.restockOrderCount, 'order')} had them deducted):
                        </p>
                        <ul className="bg-gray-800 border border-gray-700 rounded-lg divide-y divide-gray-700">
                          {impact.restock.map(l => (
                            <li key={l.itemId} className="flex justify-between gap-4 px-3 py-1.5">
                              <span className="text-gray-200 truncate">{l.name}</span>
                              <span className="text-emerald-400 shrink-0">+{amountText(l.amount)} {unitShort(l.unit)}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : (
                      <p className="text-gray-400">Nothing to put back. No materials were deducted for these orders, or they were already restocked.</p>
                    )}
                  </section>

                  {isDelete ? (
                    <section>
                      <h3 className="text-gray-300 font-semibold mb-1">Also removed</h3>
                      <ul className="list-disc pl-5 text-gray-400 space-y-1">
                        <li>The orders&apos; invoices and line items.</li>
                        {impact.paymentCount > 0 && (
                          <li className="text-amber-300">
                            {plural(impact.paymentCount, 'payment record')} ({money(impact.paymentNet)} {impact.paymentNet < 0 ? 'refunded' : 'received'} in total). Keep your own copy if you need it for taxes.
                          </li>
                        )}
                        {impact.timeEntryCount > 0 && <li>{plural(impact.timeEntryCount, 'time entry', 'time entries')}.</li>}
                        <li>Quotes and notifications attached to them.</li>
                      </ul>
                    </section>
                  ) : (
                    <p className="text-gray-400">The orders stay on record as Cancelled.</p>
                  )}
                </>
              )}

              {importedCount > 0 && (
                <p className="text-amber-300">
                  {plural(importedCount, 'selected order')} came from a marketplace.
                  {isDelete
                    ? ' A deleted marketplace order is imported again on the next sync. Cancel it instead to keep it out of your board.'
                    : ' Future syncs won\'t move a cancelled order back out of Cancelled.'}
                </p>
              )}
              {isDelete && <p className="text-red-300 font-medium">This can&apos;t be undone.</p>}

              {failed.length > 0 && (
                <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 text-red-300">
                  <p className="font-semibold mb-1">{plural(failed.length, 'order')} couldn&apos;t be {isDelete ? 'deleted' : 'changed'}:</p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {failed.slice(0, 5).map(f => {
                      const o = selected.find(s => s.id === f.id)
                      return <li key={f.id}>{o?.order_number ?? f.id}: {f.message}</li>
                    })}
                    {failed.length > 5 && <li>and {failed.length - 5} more</li>}
                  </ul>
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => { const hadFailures = failed.length > 0; close(); if (hadFailures) onClear() }} disabled={busy} className="text-gray-300 hover:text-white px-4 py-2 text-sm cursor-pointer disabled:opacity-50">
                {failed.length > 0 ? 'Close' : 'Keep orders'}
              </button>
              {failed.length === 0 && (
                <button
                  ref={confirmRef}
                  type="button"
                  onClick={confirm}
                  disabled={busy || (!impact && !impactError) || count === 0}
                  className={`${isDelete ? 'bg-red-600 hover:bg-red-700' : 'bg-indigo-600 hover:bg-indigo-700'} disabled:opacity-50 text-white text-sm font-semibold px-5 py-2 rounded-lg transition cursor-pointer`}
                >
                  {busy ? 'Working…' : isDelete ? `Delete ${plural(count, 'order')}` : `Cancel ${plural(count, 'order')}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
