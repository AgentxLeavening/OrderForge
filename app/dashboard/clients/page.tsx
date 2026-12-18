'use client'

import { useEffect, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { PlanLimitError, UsageNote } from '@/app/components/PlanLimit'
import { usePlan } from '@/app/components/PlanProvider'
import Link from 'next/link'
import HelpTour, { HelpButton } from '@/app/components/tour/HelpTour'
import { clientsTour } from '@/app/components/tour/clientsTour'
import { amountDue, isOwed, summarizePayments, type BillableLine, type PaymentRecord } from '@/lib/payments'

type Client = {
  id: string
  name: string
  email: string | null
  phone: string | null
  platform: string
  notes: string | null
  created_at: string
}

const PLATFORM_LABELS: Record<string, string> = {
  etsy: '🛍️ Etsy',
  ebay: '📦 eBay',
  local: '🤝 Local',
  website: '🌐 Website',
  other: '📋 Other',
}

export default function ClientsPage() {
  const router = useRouter()
  const { refresh: refreshPlan } = usePlan()
  const [clients, setClients] = useState<Client[]>([])
  const [owedByClient, setOwedByClient] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [userId, setUserId] = useState('')

  // New client form
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [platform, setPlatform] = useState('other')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [showHelp, setShowHelp] = useState(false)

  // Select mode: tapping a row ticks it instead of opening the client, and a
  // bar above the list deletes everything ticked in one go.
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const fetchClients = useCallback(async (uid: string) => {
    const { data } = await supabase
      .from('clients')
      .select('*')
      .eq('user_id', uid)
      .order('name', { ascending: true })
    setClients(data || [])

    // Outstanding balance per client, by the same rules as the order page and
    // the client page (lib/payments.ts). Loaded after the list renders — a
    // balance is useful, but nobody should wait on it to see their clients.
    const { data: orders } = await supabase
      .from('orders')
      .select('id, client_id, status, external_source')
      .eq('user_id', uid)
      .not('client_id', 'is', null)

    const orderList = (orders || []) as { id: string; client_id: string; status: string; external_source: string | null }[]
    const orderIds = orderList.map(o => o.id)
    if (orderIds.length === 0) { setOwedByClient({}); return }

    const [items, invoices, quotes, payments] = await Promise.all([
      supabase.from('order_items').select('order_id, quantity, unit_price, item_type, buyer_covered').in('order_id', orderIds),
      supabase.from('invoices').select('order_id, total, created_at').in('order_id', orderIds).order('created_at', { ascending: true }),
      supabase.from('quotes').select('order_id, snapshot, responded_at').eq('status', 'accepted').in('order_id', orderIds).order('responded_at', { ascending: true }),
      supabase.from('order_payments').select('order_id, amount, kind').in('order_id', orderIds),
    ])

    const itemsBy: Record<string, BillableLine[]> = {}
    ;(items.data || []).forEach(it => { (itemsBy[it.order_id] ||= []).push(it) })
    const invoiceTotal: Record<string, number | null> = {}
    ;(invoices.data || []).forEach(inv => { invoiceTotal[inv.order_id] = inv.total })
    const quoteTotal: Record<string, number | null> = {}
    ;(quotes.data || []).forEach(q => { quoteTotal[q.order_id] = (q.snapshot as { total?: number } | null)?.total ?? null })
    const paymentsBy: Record<string, PaymentRecord[]> = {}
    ;(payments.data || []).forEach(p => { (paymentsBy[p.order_id] ||= []).push(p) })

    const owed: Record<string, number> = {}
    for (const o of orderList) {
      const due = amountDue({
        lineItems: itemsBy[o.id] || [],
        latestInvoiceTotal: invoiceTotal[o.id],
        acceptedQuoteTotal: quoteTotal[o.id],
      })
      const summary = summarizePayments({ due: due.amount, payments: paymentsBy[o.id] || [], isMarketplace: !!o.external_source })
      if (isOwed(summary, o.status)) owed[o.client_id] = (owed[o.client_id] || 0) + summary.balance
    }
    setOwedByClient(owed)
  }, [])

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }
      setUserId(user.id)
      await fetchClients(user.id)
      setLoading(false)
    }
    init()
  }, [router, fetchClients])

  const handleAddClient = async () => {
    if (!name.trim()) { setError('Name is required'); return }
    setSaving(true)
    setError('')

    const { error } = await supabase.from('clients').insert({
      user_id: userId,
      name,
      email: email || null,
      phone: phone || null,
      platform,
      notes: notes || null,
    })

    if (error) {
      setError(error.message)
      setSaving(false)
    } else {
      await fetchClients(userId)
      void refreshPlan()
      setShowModal(false)
      setName('')
      setEmail('')
      setPhone('')
      setPlatform('other')
      setNotes('')
      setSaving(false)
    }
  }

  const filtered = clients.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.email?.toLowerCase().includes(search.toLowerCase()) ||
    c.platform.toLowerCase().includes(search.toLowerCase())
  )

  // Only count ticks the search still shows, so "Delete" never removes a
  // client the user can't currently see.
  const selectedVisible = filtered.filter(c => selected.has(c.id))
  const allVisibleSelected = filtered.length > 0 && selectedVisible.length === filtered.length

  const toggleSelected = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const exitSelectMode = () => {
    setSelectMode(false)
    setSelected(new Set())
    setDeleteError('')
  }

  const handleDeleteSelected = async () => {
    const ids = selectedVisible.map(c => c.id)
    if (ids.length === 0) return
    const label = ids.length === 1 ? `"${selectedVisible[0].name}"` : `${ids.length} clients`
    if (!confirm(`Delete ${label}? Their orders will not be deleted.`)) return

    setDeleting(true)
    setDeleteError('')
    const { error } = await supabase.from('clients').delete().in('id', ids).eq('user_id', userId)
    setDeleting(false)
    if (error) { setDeleteError(error.message); return }

    exitSelectMode()
    await fetchClients(userId)
    void refreshPlan()
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <p className="text-gray-400">Loading...</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-950">
      <main className="max-w-5xl mx-auto px-6 py-10">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-bold text-white">Clients</h1>
            <p className="text-gray-400 mt-1">{clients.length} total clients</p>
          </div>
          <div className="flex items-center gap-3">
            <HelpButton onClick={() => setShowHelp(true)} />
            {clients.length > 0 && (
              <button
                onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
                className="text-sm text-gray-300 hover:text-white border border-gray-700 hover:border-gray-500 rounded px-3 py-2 transition"
              >
                {selectMode ? 'Done' : 'Select'}
              </button>
            )}
            <button
              onClick={() => setShowModal(true)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-5 py-3 rounded-lg transition"
            >
              + Add Client
            </button>
          </div>
        </div>

        {/* Search */}
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search clients..."
          className="w-full bg-gray-900 border border-gray-800 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500 mb-6"
        />

        {selectMode && (
          <div className="sticky top-14 md:top-4 z-10 flex flex-wrap items-center justify-between gap-3 bg-gray-900 border border-gray-800 rounded-xl px-4 py-3 mb-4 shadow-lg shadow-black/30">
            <span className="text-sm text-gray-300">
              {selectedVisible.length} selected
            </span>
            <div className="flex items-center gap-4">
              <button
                onClick={() => setSelected(allVisibleSelected ? new Set() : new Set(filtered.map(c => c.id)))}
                disabled={filtered.length === 0}
                className="text-sm text-gray-400 hover:text-white transition disabled:opacity-40"
              >
                {allVisibleSelected ? 'Clear' : 'Select all'}
              </button>
              <button
                onClick={handleDeleteSelected}
                disabled={selectedVisible.length === 0 || deleting}
                className="text-sm bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg px-4 py-2 transition disabled:opacity-40 disabled:hover:bg-red-600"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
            {deleteError && <p className="w-full text-sm text-red-400">{deleteError}</p>}
          </div>
        )}

        {/* Client List */}
        {filtered.length === 0 ? (
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-12 text-center">
            <p className="text-4xl mb-3">👥</p>
            <h2 className="text-white font-semibold text-lg mb-1">No clients yet</h2>
            <p className="text-gray-400 text-sm mb-6">Add your first client to get started</p>
            <button
              onClick={() => setShowModal(true)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-6 py-3 rounded-lg transition"
            >
              + Add Client
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(client => {
              const isSelected = selected.has(client.id)
              const rowClass = `block w-full text-left bg-gray-900 border ${isSelected ? 'border-indigo-500' : 'border-gray-800'} hover:border-indigo-500 rounded-2xl px-6 py-5 transition`
              const body = (
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    {selectMode && (
                      <span
                        aria-hidden="true"
                        className={`w-5 h-5 shrink-0 rounded border flex items-center justify-center text-xs ${isSelected ? 'bg-indigo-600 border-indigo-500 text-white' : 'border-gray-600 bg-gray-800'}`}
                      >
                        {isSelected && '✓'}
                      </span>
                    )}
                    {/* Avatar */}
                    <div className="w-10 h-10 rounded-full bg-indigo-600 flex items-center justify-center text-white font-bold text-sm shrink-0">
                      {client.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-white font-semibold">{client.name}</p>
                      <p className="text-gray-400 text-sm">{client.email || 'No email'}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    {owedByClient[client.id] > 0 && (
                      <span className="text-emerald-400 text-sm whitespace-nowrap">
                        Owes ${owedByClient[client.id].toFixed(2)}
                      </span>
                    )}
                    {client.phone && (
                      <p className="text-gray-400 text-sm hidden sm:block">{client.phone}</p>
                    )}
                    <span className="text-xs bg-gray-800 text-gray-300 px-3 py-1 rounded-full">
                      {PLATFORM_LABELS[client.platform] || client.platform}
                    </span>
                    {!selectMode && <span className="text-gray-600">→</span>}
                  </div>
                </div>
              )
              return selectMode ? (
                <button
                  key={client.id}
                  type="button"
                  role="checkbox"
                  aria-checked={isSelected}
                  onClick={() => toggleSelected(client.id)}
                  className={rowClass}
                >
                  {body}
                </button>
              ) : (
                <Link key={client.id} href={`/dashboard/clients/${client.id}`} className={rowClass}>
                  {body}
                </Link>
              )
            })}
          </div>
        )}
      </main>

      {showHelp && <HelpTour tour={clientsTour} onClose={() => setShowHelp(false)} />}

      {/* Add Client Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4">
          <div className="bg-gray-900 border border-gray-800 rounded-2xl w-full max-w-lg p-8">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-white text-xl font-bold">Add Client</h2>
              <button onClick={() => setShowModal(false)} className="text-gray-500 hover:text-white text-2xl leading-none">×</button>
            </div>

            <UsageNote kind="clients" />
            {error && <PlanLimitError message={error} />}

            <div className="space-y-4">
              <div>
                <label className="text-sm text-gray-400 mb-1 block">Name *</label>
                <input
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500"
                  placeholder="Customer name"
                />
              </div>
              <div>
                <label className="text-sm text-gray-400 mb-1 block">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500"
                  placeholder="customer@example.com"
                />
              </div>
              <div>
                <label className="text-sm text-gray-400 mb-1 block">Phone</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500"
                  placeholder="(555) 000-0000"
                />
              </div>
              <div>
                <label className="text-sm text-gray-400 mb-1 block">Platform</label>
                <select
                  value={platform}
                  onChange={e => setPlatform(e.target.value)}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="etsy">🛍️ Etsy</option>
                  <option value="ebay">📦 eBay</option>
                  <option value="local">🤝 Local</option>
                  <option value="website">🌐 Website</option>
                  <option value="other">📋 Other</option>
                </select>
              </div>
              <div>
                <label className="text-sm text-gray-400 mb-1 block">Notes</label>
                <textarea
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  rows={3}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500 resize-none"
                  placeholder="Any notes about this client..."
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => setShowModal(false)}
                  className="flex-1 bg-gray-800 hover:bg-gray-700 text-white font-semibold py-3 rounded-lg transition"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddClient}
                  disabled={saving}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-3 rounded-lg transition disabled:opacity-50"
                >
                  {saving ? 'Adding...' : 'Add Client'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}