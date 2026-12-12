'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import { generateInvoicePdf } from '@/lib/generateInvoicePdf'
import { CHANNEL_OPTIONS } from '@/app/components/NewOrderModal'
import { computeOrderEconomics, costState } from '@/lib/pricing'
import OrderPayments from '@/app/components/OrderPayments'
import OrderTime from '@/app/components/OrderTime'
import { invoiceTotals } from '@/lib/invoiceTotals'
import { usePlan } from '@/app/components/PlanProvider'
import { BRAND_NAME } from '@/lib/brand'


type Order = {
  id: string
  title: string
  type: string
  status: string
  order_number: string
  due_date: string | null
  notes: string | null
  created_at: string
  client_id: string | null
  sales_channel: string | null
  buyer_name: string | null
  suggested_price: number | null
  material_cost: number | null
  labor_cost: number | null
  markup: number | null
  fee_pct: number | null
  fee_fixed: number | null
  estimated_shipping: number | null
  shipping_buyer_covered: boolean
  tracking_number: string | null
  product_id: string | null
  external_source: string | null
  estimated_hours: number | null
  no_cost_basis: boolean | null
}

type LineItem = {
  id: string
  description: string
  quantity: number
  unit_price: number
  item_type?: 'product' | 'shipping'
  buyer_covered?: boolean
}

type ClientOption = {
  id: string
  name: string
}

type ProductOption = {
  id: string
  name: string
}

const TYPE_OPTIONS = [
  { value: 'commission', label: 'Commission / Craft' },
  { value: 'print_job', label: '3D Print Job' },
  { value: 'wholesale', label: 'Wholesale' },
  { value: 'other', label: 'Other' },
]

const STATUS_OPTIONS = [
  { value: 'inquiry', label: 'Inquiry' },
  { value: 'quoted', label: 'Quoted' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'complete', label: 'Complete' },
  { value: 'cancelled', label: 'Cancelled' },
]

const STATUS_COLORS: Record<string, string> = {
  inquiry: 'bg-gray-700 text-gray-300',
  quoted: 'bg-yellow-500/20 text-yellow-400',
  in_progress: 'bg-blue-500/20 text-blue-400',
  shipped: 'bg-purple-500/20 text-purple-400',
  complete: 'bg-green-500/20 text-green-400',
  cancelled: 'bg-red-500/20 text-red-400',
}

const channelLabel = (value: string | null | undefined) =>
  CHANNEL_OPTIONS.find(o => o.value === (value || ''))?.label ?? (value || '')

// A shipping/tax line marked "not buyer covered" was reported by the
// marketplace as part of the total but the seller says they ate the cost —
// exclude it from what's actually billed/counted as revenue.
const billableAmount = (item: LineItem) =>
  item.item_type === 'shipping' && item.buyer_covered === false ? 0 : item.quantity * item.unit_price

export default function OrderDetailPage() {
  const router = useRouter()
  const params = useParams()
  const id = params.id as string
  const { can } = usePlan()

  const [order, setOrder] = useState<Order | null>(null)
  const [lineItems, setLineItems] = useState<LineItem[]>([])
  const [clientOptions, setClientOptions] = useState<ClientOption[]>([])
  const [productOptions, setProductOptions] = useState<ProductOption[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Editable fields
  const [title, setTitle] = useState('')
  const [type, setType] = useState('')
  const [status, setStatus] = useState('')
  const [clientId, setClientId] = useState('')
  const [productId, setProductId] = useState('')
  const [salesChannel, setSalesChannel] = useState('')
  const [buyerName, setBuyerName] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [notes, setNotes] = useState('')
  const [sendingQuote, setSendingQuote] = useState(false)
  const [quoteLink, setQuoteLink] = useState('')
  // Quote terms. Deposit defaults to 50% — the usual commission arrangement —
  // but nothing is asked for unless the seller opens these options and the
  // percentage is set, so a plain quote stays one click.
  const [quoteOptionsOpen, setQuoteOptionsOpen] = useState(false)
  const [depositPct, setDepositPct] = useState('50')
  const [depositEnabled, setDepositEnabled] = useState(false)
  const [quoteMessage, setQuoteMessage] = useState('')
  const [quoteValidUntil, setQuoteValidUntil] = useState('')
  const [materialCost, setMaterialCost] = useState('')
  const [noCostBasis, setNoCostBasis] = useState(false)
  const [estimatedShipping, setEstimatedShipping] = useState('')
  const [shippingBuyerCovered, setShippingBuyerCovered] = useState(true)
  const [trackingNumber, setTrackingNumber] = useState('')
  // Bumped after creating an invoice, so the Payments card re-reads the amount due.
  const [paymentsRefreshKey, setPaymentsRefreshKey] = useState(0)
  // Null until loaded; false means neither a Venmo nor a PayPal handle is set,
  // so quotes would go out with no way for the customer to pay from them.
  const [hasPayHandle, setHasPayHandle] = useState<boolean | null>(null)
  const [hourlyRate, setHourlyRate] = useState<number | null>(null)

  // New line item
  const [newDesc, setNewDesc] = useState('')
  const [newQty, setNewQty] = useState('1')
  const [newPrice, setNewPrice] = useState('')

  useEffect(() => {
    const fetchOrder = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      const { data: orderData } = await supabase
        .from('orders')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .single()

      if (!orderData) { router.push('/dashboard'); return }

      const { data: clients } = await supabase
        .from('clients')
        .select('id, name')
        .eq('user_id', user.id)
        .order('name', { ascending: true })

      const { data: products } = await supabase
        .from('products')
        .select('id, name')
        .eq('user_id', user.id)
        .order('name', { ascending: true })

      const { data: payProfile } = await supabase
        .from('profiles')
        .select('venmo_username, paypal_me_name, hourly_rate')
        .eq('id', user.id)
        .maybeSingle()

      setHasPayHandle(!!(payProfile?.venmo_username || payProfile?.paypal_me_name))
      setHourlyRate(payProfile?.hourly_rate == null ? null : Number(payProfile.hourly_rate))
      setClientOptions(clients || [])
      setProductOptions(products || [])
      setOrder(orderData)
      setTitle(orderData.title)
      setType(orderData.type)
      setStatus(orderData.status)
      setClientId(orderData.client_id || '')
      setProductId(orderData.product_id || '')
      setSalesChannel(orderData.sales_channel || '')
      setBuyerName(orderData.buyer_name || '')
      setDueDate(orderData.due_date || '')
      setNotes(orderData.notes || '')
      setMaterialCost(orderData.material_cost == null ? '' : String(orderData.material_cost))
      setNoCostBasis(!!orderData.no_cost_basis)
      setEstimatedShipping(orderData.estimated_shipping == null ? '' : String(orderData.estimated_shipping))
      setShippingBuyerCovered(orderData.shipping_buyer_covered !== false)
      setTrackingNumber(orderData.tracking_number || '')

      const { data: items } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', id)
        .order('created_at', { ascending: true })

      setLineItems(items || [])
      setLoading(false)
    }

    fetchOrder()
  }, [id, router])

  const saveOrder = async () => {
    setSaving(true)

    // Filling in tracking (going from empty to set) auto-advances the order
    // to Shipped — but only forward, and only from an earlier stage. Doesn't
    // touch an order already Shipped/Complete/Cancelled, so re-saving other
    // fields later never drags a finished order backward.
    const hadTracking = !!order?.tracking_number?.trim()
    const hasTracking = !!trackingNumber.trim()
    const nextStatus = !hadTracking && hasTracking && !['shipped', 'complete', 'cancelled'].includes(status)
      ? 'shipped'
      : status

    await supabase
      .from('orders')
      .update({
        title,
        type,
        status: nextStatus,
        client_id: clientId || null,
        product_id: productId || null,
        sales_channel: salesChannel || null,
        buyer_name: buyerName.trim() || null,
        due_date: dueDate || null,
        notes,
        estimated_shipping: estimatedShipping.trim() === '' ? null : Number(estimatedShipping),
        shipping_buyer_covered: shippingBuyerCovered,
        tracking_number: trackingNumber.trim() || null,
        // Blank stays NULL rather than becoming 0 — "we don't know" and "it was
        // free" are different claims, and only the checkbox makes the second.
        material_cost: materialCost.trim() === '' ? null : Number(materialCost),
        no_cost_basis: noCostBasis,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)

    if (nextStatus !== status) setStatus(nextStatus)

    // Cancelling restocks any materials this order deducted. The RPC is
    // idempotent (a no-op once already restocked), so it's safe to call on
    // every save while status is Cancelled rather than only on the transition.
    if (nextStatus === 'cancelled') {
      const { error: restockErr } = await supabase.rpc('restock_inventory_for_order', {
        p_order_id: id,
        p_reason: 'order_cancelled_restock',
      })
      if (restockErr) console.warn('Failed restocking cancelled order', restockErr)
    }

    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const addLineItem = async () => {
    if (!newDesc.trim() || !newPrice) return

    const { data } = await supabase
      .from('order_items')
      .insert({
        order_id: id,
        description: newDesc,
        quantity: parseFloat(newQty),
        unit_price: parseFloat(newPrice),
      })
      .select()
      .single()

    if (data) {
      setLineItems(prev => [...prev, data])
      setNewDesc('')
      setNewQty('1')
      setNewPrice('')
    }
  }

  const removeLineItem = async (itemId: string) => {
    await supabase.from('order_items').delete().eq('id', itemId)
    setLineItems(prev => prev.filter(i => i.id !== itemId))
  }

  // Adjust a line's billing quantity after the fact. This only changes what the
  // order/invoice bills — it does not re-deduct inventory (that happened at
  // creation from the product BOM), so treat it as a manual billing correction.
  const updateLineItemQty = async (itemId: string, value: string) => {
    const qty = Math.max(1, Number(value) || 1)
    setLineItems(prev => prev.map(i => (i.id === itemId ? { ...i, quantity: qty } : i)))
    await supabase.from('order_items').update({ quantity: qty }).eq('id', itemId)
  }

  // Shipping/tax lines from a marketplace import default to "buyer covered"
  // (the marketplace's total, by construction, is what the buyer paid) —
  // this lets the seller uncheck it if that's wrong for this order, which
  // excludes the line from the billed total (see billableAmount above).
  const toggleBuyerCovered = async (itemId: string, value: boolean) => {
    setLineItems(prev => prev.map(i => (i.id === itemId ? { ...i, buyer_covered: value } : i)))
    await supabase.from('order_items').update({ buyer_covered: value }).eq('id', itemId)
  }

  // Delete an order (e.g. cancelled before work started). Restocks any materials
  // this order deducted, then removes its invoice + line items and the order
  // itself. inventory_transactions.order_id is ON DELETE SET NULL, so the audit
  // trail (including the restock entries) survives the delete.
  const deleteOrder = async () => {
    if (!order) return
    if (!confirm(`Delete order ${order.order_number}?\n\nThis restocks any materials it deducted, removes its invoice and line items, and cannot be undone.`)) return

    setDeleting(true)
    try {
      // Reverse each logged deduction via the same row-locked, idempotent RPC
      // used for cancellation (a no-op if this order was already restocked,
      // e.g. cancelled first and then deleted).
      const { error: restockErr } = await supabase.rpc('restock_inventory_for_order', {
        p_order_id: id,
        p_reason: 'order_deleted_restock',
      })
      if (restockErr) console.warn('Failed restocking deleted order', restockErr)

      await supabase.from('invoices').delete().eq('order_id', id)
      await supabase.from('order_items').delete().eq('order_id', id)
      // .select() so we can tell a real delete from an RLS no-op (which returns
      // no error but removes 0 rows).
      const { data: deleted, error } = await supabase.from('orders').delete().eq('id', id).select('id')
      if (error) {
        alert('Failed to delete order: ' + error.message)
        setDeleting(false)
        return
      }
      if (!deleted || deleted.length === 0) {
        alert('Order could not be deleted — you may not have permission.')
        setDeleting(false)
        return
      }

      router.push('/dashboard')
    } catch (e) {
      console.warn('Delete order failed', e)
      alert('Something went wrong deleting the order.')
      setDeleting(false)
    }
  }

  const total = lineItems.reduce((sum, item) => sum + billableAmount(item), 0)

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <p className="text-gray-400">Loading...</p>
      </div>
    )
  }
// Creates a customer-facing quote and hands back its public link. The
  // snapshot is built server-side from the order's own rows — the quote is what
  // the customer will be held to, so the browser doesn't get to name the price.
  // See app/api/quotes/create/route.ts.
  const handleSendQuote = async () => {
    setSendingQuote(true)
    try {
      const res = await fetch('/api/quotes/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: id,
          message: quoteMessage.trim() || undefined,
          validUntil: quoteValidUntil || undefined,
          deposit: depositEnabled && Number(depositPct) > 0
            ? { type: 'percent', value: Number(depositPct) }
            : { type: 'none' },
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not create the quote.')

      const link = `${window.location.origin}/quote/${json.token}`
      setQuoteLink(link)
      // Clipboard can fail (permissions, insecure context). The link is shown
      // on screen either way, so a copy failure isn't worth surfacing.
      try { await navigator.clipboard.writeText(link) } catch { /* shown on screen regardless */ }
      if (status === 'inquiry') setStatus('quoted')
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Could not create the quote.')
    }
    setSendingQuote(false)
  }

const handleGenerateInvoice = async () => {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !order) return

  const { data: profile } = await supabase
    .from('profiles')
    .select('name, business_name, default_tax_rate')
    .eq('id', user.id)
    .single()

  const { data: clientData } = clientId
    ? await supabase
        .from('clients')
        .select('name, email')
        .eq('id', clientId)
        .single()
    : { data: null }

  const invoiceNumber = `INV-${Date.now().toString().slice(-6)}`
  const taxRate = profile?.default_tax_rate || 0

  // Payments already taken (a deposit, a part payment) are billed against, so
  // the invoice asks for what's actually left rather than the whole job again.
  const { data: paidRows } = await supabase
    .from('order_payments')
    .select('amount, kind, method, paid_at')
    .eq('order_id', id)
    .order('paid_at', { ascending: true })

  const payments = paidRows || []
  const { subtotal, taxAmount, total, balance } = invoiceTotals(lineItems, taxRate, payments)

  // Save invoice to Supabase
  await supabase.from('invoices').insert({
    user_id: user.id,
    order_id: id,
    invoice_number: invoiceNumber,
    status: 'draft',
    subtotal,
    tax_rate: taxRate,
    tax_amount: taxAmount,
    total,
    balance_due: Math.max(0, balance),
    due_date: dueDate || null,
    notes,
  })
  setPaymentsRefreshKey(k => k + 1)

  // An invoice is a bill, and billing normally happens at the END of a job —
  // so it must not move the order's status about. The one exception is an
  // untouched Inquiry, where sending a priced document is the same signal the
  // quote button gives: it becomes Quoted. Anything further along is left
  // exactly where it is. (Before quotes existed this always forced 'quoted',
  // which is why invoicing finished work used to be impossible.)
  if (status === 'inquiry') {
    await supabase.from('orders').update({ status: 'quoted' }).eq('id', id)
    setStatus('quoted')
  }

  // Generate PDF
  const pdfBytes = await generateInvoicePdf({
    invoiceNumber,
    businessName: profile?.business_name || 'My Shop',
    ownerName: profile?.name || '',
    clientName: clientData?.name || buyerName || undefined,
    clientEmail: clientData?.email || undefined,
    salesChannel: salesChannel ? channelLabel(salesChannel) : undefined,
    createdAt: new Date().toLocaleDateString(),
    dueDate: dueDate ? new Date(dueDate).toLocaleDateString() : undefined,
    lineItems,
    notes: notes || undefined,
    taxRate,
    payments,
    madeWith: can('unbranded_invoices') ? undefined : `Made with ${BRAND_NAME}`,
  })

  // Download it
  const blob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${invoiceNumber}.pdf`
  a.click()
  URL.revokeObjectURL(url)
}
  return (
    <div className="min-h-screen bg-gray-950">
      <main className="max-w-4xl mx-auto px-6 py-10">
        {/* Order Header */}
        <div className="flex items-start justify-between mb-8 gap-4">
          <div className="flex-1">
            <p className="text-gray-500 text-sm mb-1">{order?.order_number}</p>
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="text-3xl font-bold text-white bg-transparent border-b border-transparent hover:border-gray-700 focus:border-indigo-500 focus:outline-none w-full pb-1 transition"
            />
            {(buyerName || salesChannel) && (
              <div className="flex flex-wrap items-center gap-2 mt-3">
                {buyerName && (
                  <span className="text-xs bg-gray-800 text-gray-300 px-2 py-1 rounded-full">🛒 {buyerName}</span>
                )}
                {salesChannel && (
                  <span className="text-xs bg-indigo-500/15 text-indigo-300 px-2 py-1 rounded-full">{channelLabel(salesChannel)}</span>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={deleteOrder}
              disabled={deleting || saving}
              className="border border-red-500/40 text-red-400 hover:bg-red-500/10 font-semibold px-4 py-2.5 rounded-lg transition disabled:opacity-50"
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </button>
            <button
              onClick={saveOrder}
              disabled={saving}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-5 py-2.5 rounded-lg transition disabled:opacity-50"
            >
              {saving ? 'Saving...' : saved ? '✓ Saved' : 'Save Changes'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          {/* Order Details */}
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 space-y-4">
            <h2 className="text-white font-semibold mb-4">Order Details</h2>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Type</label>
              <select
                value={type}
                onChange={e => setType(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-indigo-500"
              >
                {TYPE_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Sales channel</label>
              <select
                value={salesChannel}
                onChange={e => setSalesChannel(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-indigo-500"
              >
                {CHANNEL_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Buyer / handle</label>
              <input
                type="text"
                value={buyerName}
                onChange={e => setBuyerName(e.target.value)}
                placeholder="e.g. Etsy username (optional)"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Client <span className="text-gray-600">(optional)</span></label>
              <select
                value={clientId}
                onChange={e => setClientId(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="">No client selected</option>
                {clientOptions.map(client => (
                  <option key={client.id} value={client.id}>{client.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Product <span className="text-gray-600">(optional)</span></label>
              <select
                value={productId}
                onChange={e => setProductId(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="">No product linked</option>
                {productOptions.map(product => (
                  <option key={product.id} value={product.id}>{product.name}</option>
                ))}
              </select>
              <p className="text-gray-600 text-xs mt-1">Powers the cross-channel profitability report — auto-matched by title on import, override any time.</p>
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Status</label>
              <select
                value={status}
                onChange={e => setStatus(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-indigo-500"
              >
                {STATUS_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {status === 'cancelled' && (
                <p className="text-gray-600 text-xs mt-1">Saving as Cancelled restocks any materials this order deducted, and keeps the order on record.</p>
              )}
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Due Date</label>
              <input
                type="date"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-sm text-gray-400 mb-1 block">Tracking Number <span className="text-gray-600">(optional)</span></label>
              <input
                value={trackingNumber}
                onChange={e => setTrackingNumber(e.target.value)}
                placeholder="e.g. 1Z999AA10123456784"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500"
              />
              <p className="text-gray-600 text-xs mt-1">Adding a tracking number moves the order to Shipped on save.</p>
            </div>
          </div>

          {/* Notes */}
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6">
            <h2 className="text-white font-semibold mb-4">Notes</h2>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={6}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500 resize-none"
              placeholder="Order notes, customer requests, reference details..."
            />
          </div>
        </div>

        {/* Pricing & Margin (internal — from the suggested price basis).
            Also shown for imported orders, which have a price but no costs:
            hiding it there is what left marketplace profit unexplained. */}
        {order && (order.suggested_price != null || order.material_cost != null) && (() => {
          // Live-edited shipping fields, not the persisted order.* values —
          // this card previews the effect of unsaved changes to those two
          // inputs. Everything else comes from the persisted order.
          const { price, material, labor, shipping, cost, revenue, feeAmt, profit, marginPct } = computeOrderEconomics({
            suggested_price: order.suggested_price,
            material_cost: order.material_cost,
            labor_cost: order.labor_cost,
            estimated_shipping: Number(estimatedShipping) || 0,
            shipping_buyer_covered: shippingBuyerCovered,
            fee_pct: order.fee_pct,
            fee_fixed: order.fee_fixed,
          })
          return (
            <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 mb-6">
              <h2 className="text-white font-semibold mb-4">Pricing &amp; Margin</h2>
              <div className="space-y-1.5 max-w-md">
                <div className="flex justify-between text-sm text-gray-300"><span>Materials</span><span>${material.toFixed(2)}</span></div>
                <div className="flex justify-between text-sm text-gray-300"><span>Labor</span><span>${labor.toFixed(2)}</span></div>
                {shipping > 0 && (
                  <div className="flex justify-between text-sm text-gray-300"><span>Shipping</span><span>${shipping.toFixed(2)}</span></div>
                )}
                <div className="flex justify-between text-sm text-gray-400 border-t border-gray-800 pt-1.5"><span>Cost</span><span>${cost.toFixed(2)}</span></div>
                {order.markup != null && <div className="flex justify-between text-sm text-gray-500"><span>Markup</span><span>×{Number(order.markup)}</span></div>}
                {(order.fee_pct != null || order.fee_fixed != null) && (
                  <div className="flex justify-between text-sm text-gray-500">
                    <span>
                      Marketplace fee
                      {order.fee_pct != null ? ` (${Number(order.fee_pct)}%` : ' ('}
                      {order.fee_fixed != null ? `${order.fee_pct != null ? ' + ' : ''}$${Number(order.fee_fixed).toFixed(2)}/order` : ''})
                    </span>
                    <span>−${feeAmt.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm text-gray-300 border-t border-gray-800 pt-1.5"><span>Suggested price</span><span className="text-white">${price.toFixed(2)}</span></div>
                {shippingBuyerCovered && shipping > 0 && (
                  <div className="flex justify-between text-sm text-gray-300"><span>+ Shipping (buyer paying)</span><span>${shipping.toFixed(2)}</span></div>
                )}
                <div className="flex justify-between text-sm text-gray-300 border-t border-gray-800 pt-1.5"><span>Total revenue</span><span className="text-white font-semibold">${revenue.toFixed(2)}</span></div>
                <div className="flex justify-between text-sm border-t border-gray-800 pt-1.5">
                  <span className="text-gray-300">Est. profit</span>
                  <span className={profit >= 0 ? 'text-green-400 font-semibold' : 'text-red-400 font-semibold'}>${profit.toFixed(2)} ({marginPct.toFixed(0)}%)</span>
                </div>
                {/* Say so rather than letting a full-price "profit" pass for a
                    real one. An undocumented cost still counts as profit (the
                    tax-safe direction), but the seller should know it's
                    unverified. */}
                {costState(order) === 'unknown' && (
                  <p className="text-amber-300/80 text-xs pt-1.5">
                    No cost recorded — this counts the whole sale as profit. Add what the goods cost below, or mark it as free.
                  </p>
                )}
                {costState(order) === 'none' && (
                  <p className="text-gray-500 text-xs pt-1.5">Marked as costing nothing, so the whole sale is profit.</p>
                )}
              </div>

              <div className="mt-5 pt-4 border-t border-gray-800 max-w-md">
                <label className="text-sm text-gray-400 mb-1 block">
                  Cost of goods ($) <span className="text-gray-600">what you paid for what you sold</span>
                </label>
                <input
                  value={materialCost}
                  onChange={e => setMaterialCost(e.target.value)}
                  type="number"
                  step="0.01"
                  placeholder={order.material_cost == null ? 'Not recorded' : '0.00'}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500"
                />
                <label className="flex items-center gap-2 mt-2 text-sm text-gray-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={noCostBasis}
                    onChange={e => { setNoCostBasis(e.target.checked); if (e.target.checked) setMaterialCost('') }}
                    className="accent-indigo-500"
                  />
                  These goods cost me nothing
                </label>
                <p className="text-gray-600 text-xs mt-1">
                  For resale, this is what you paid for the item. Leave blank if you genuinely don&apos;t know — it stays flagged rather than pretending the cost was zero.
                </p>

                <label className="text-sm text-gray-400 mb-1 block mt-4">Estimated shipping ($)</label>
                <input
                  value={estimatedShipping}
                  onChange={e => setEstimatedShipping(e.target.value)}
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500"
                />
                <label className="flex items-center gap-2 mt-2 text-sm text-gray-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shippingBuyerCovered}
                    onChange={e => setShippingBuyerCovered(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  Buyer covers shipping
                </label>
                <p className="text-gray-600 text-xs mt-1">
                  {shippingBuyerCovered
                    ? "Collected as revenue and spent on postage — roughly a wash on profit, aside from the marketplace fee still applying to that portion, like the rest of the sale."
                    : "You're paying for it — comes straight out of profit."}
                </p>
              </div>
            </div>
          )
        })()}

        {/* Line Items */}
        <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 mb-6">
          <h2 className="text-white font-semibold mb-4">Line Items</h2>

          {/* Header */}
          {lineItems.length > 0 && (
            <div className="hidden sm:grid grid-cols-12 gap-2 mb-2 px-1">
              <p className="col-span-6 text-gray-500 text-xs uppercase tracking-wide">Description</p>
              <p className="col-span-2 text-gray-500 text-xs uppercase tracking-wide text-center">Qty</p>
              <p className="col-span-2 text-gray-500 text-xs uppercase tracking-wide text-right">Price</p>
              <p className="col-span-2 text-gray-500 text-xs uppercase tracking-wide text-right">Total</p>
            </div>
          )}

          {/* Items */}
          <div className="space-y-2 mb-4">
            {lineItems.length === 0 && (
              <p className="text-gray-600 text-sm text-center py-4">No line items yet — add one below</p>
            )}
            {lineItems.map(item => {
              const excluded = item.item_type === 'shipping' && item.buyer_covered === false
              return (
                <div key={item.id} className="bg-gray-800 rounded-lg px-4 py-3 flex flex-col gap-2 sm:grid sm:grid-cols-12 sm:gap-2 sm:items-center">
                  <div className="sm:col-span-6">
                    <p className="text-white text-sm">{item.description}</p>
                    {item.item_type === 'shipping' && (
                      <label className="flex items-center gap-1.5 mt-1 text-xs text-gray-500 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.buyer_covered !== false}
                          onChange={e => toggleBuyerCovered(item.id, e.target.checked)}
                          className="accent-indigo-500"
                        />
                        Buyer covered this
                      </label>
                    )}
                  </div>
                  {/* Phone: qty, unit price and total sit on one row under the
                      description instead of four columns fighting for 40px. */}
                  <div className="flex items-center gap-3 sm:contents">
                    <input
                      value={item.quantity}
                      onChange={e => updateLineItemQty(item.id, e.target.value)}
                      type="number"
                      min="1"
                      aria-label="Quantity"
                      className="w-16 sm:w-auto sm:col-span-2 bg-gray-900 border border-gray-700 rounded px-2 py-1 text-gray-200 text-sm text-center focus:outline-none focus:border-indigo-500"
                    />
                    <p className="sm:col-span-2 text-gray-400 text-sm sm:text-right">
                      <span className="sm:hidden text-gray-600">× </span>${item.unit_price.toFixed(2)}
                    </p>
                    <div className="sm:col-span-2 flex items-center justify-end gap-2 ml-auto sm:ml-0">
                    <p className={`text-sm font-medium ${excluded ? 'text-gray-600 line-through' : 'text-white'}`}>
                      ${(item.quantity * item.unit_price).toFixed(2)}
                    </p>
                    <button
                      onClick={() => removeLineItem(item.id)}
                      className="text-gray-600 hover:text-red-400 transition text-lg leading-none"
                    >
                      ×
                    </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Add Line Item */}
          <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center border-t border-gray-800 pt-4">
            <input
              value={newDesc}
              onChange={e => setNewDesc(e.target.value)}
              placeholder="Description"
              className="col-span-2 sm:col-span-6 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-indigo-500"
            />
            <input
              value={newQty}
              onChange={e => setNewQty(e.target.value)}
              placeholder="Qty"
              type="number"
              min="1"
              className="sm:col-span-2 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-indigo-500 text-center"
            />
            <input
              value={newPrice}
              onChange={e => setNewPrice(e.target.value)}
              placeholder="Price"
              type="number"
              min="0"
              step="0.01"
              className="sm:col-span-2 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-indigo-500 text-right"
            />
            <button
              onClick={addLineItem}
              className="col-span-2 sm:col-span-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 rounded-lg transition text-sm"
            >
              + Add
            </button>
          </div>

          {/* Total */}
          {lineItems.length > 0 && (
            <div className="flex justify-end mt-4 pt-4 border-t border-gray-800">
              <div className="text-right">
                <p className="text-gray-400 text-sm">Order Total</p>
                <p className="text-white text-2xl font-bold">${total.toFixed(2)}</p>
              </div>
            </div>
          )}
        </div>

        {order && (
          <OrderTime
            orderId={id}
            estimatedHours={order.estimated_hours}
            onEstimateSaved={hours => setOrder(o => (o ? { ...o, estimated_hours: hours } : o))}
            // Same inputs as the Pricing & Margin card, so "earning per hour"
            // and the margin can never tell different stories.
            economics={(() => {
              const e = computeOrderEconomics({
                suggested_price: order.suggested_price,
                material_cost: order.material_cost,
                labor_cost: order.labor_cost,
                estimated_shipping: Number(estimatedShipping) || 0,
                shipping_buyer_covered: shippingBuyerCovered,
                fee_pct: order.fee_pct,
                fee_fixed: order.fee_fixed,
              })
              return e.revenue > 0 ? { revenue: e.revenue, material: e.material, shipping: e.shipping, feeAmt: e.feeAmt } : null
            })()}
            hourlyRate={hourlyRate}
          />
        )}

        {order && (
          <OrderPayments
            orderId={id}
            lineItems={lineItems}
            // Imported orders were paid on the marketplace before they arrived.
            marketplaceLabel={order.external_source ? channelLabel(order.external_source) || order.external_source : null}
            refreshKey={paymentsRefreshKey}
          />
        )}

              {/* Invoice Button — available at any stage except Cancelled,
                  since billing usually happens once the work is done. It no
                  longer moves the status (except an untouched Inquiry, see
                  handleGenerateInvoice), so it can't drag an order backward. */}
        {quoteOptionsOpen && (
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 mb-4">
            <h2 className="text-white font-semibold mb-4">Quote terms</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={depositEnabled}
                    onChange={e => setDepositEnabled(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  Ask for a deposit to book
                </label>
                <div className="flex items-center gap-2 mt-2">
                  <input
                    value={depositPct}
                    onChange={e => setDepositPct(e.target.value)}
                    disabled={!depositEnabled}
                    type="number"
                    min="1"
                    max="100"
                    className="w-24 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-indigo-500 disabled:opacity-40"
                  />
                  <span className="text-gray-400 text-sm">
                    % of {`$${total.toFixed(2)}`}
                    {depositEnabled && Number(depositPct) > 0 && (
                      <span className="text-white"> = ${(Math.round(total * (Number(depositPct) / 100) * 100) / 100).toFixed(2)}</span>
                    )}
                  </span>
                </div>
                <p className="text-gray-600 text-xs mt-1">Tax is added on the quote, so the deposit is a share of the final total.</p>
              </div>

              <div>
                <label className="text-sm text-gray-400 mb-1 block">Quote valid until <span className="text-gray-600">(optional)</span></label>
                <input
                  type="date"
                  value={quoteValidUntil}
                  onChange={e => setQuoteValidUntil(e.target.value)}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-indigo-500"
                />
                <p className="text-gray-600 text-xs mt-1">After this date the customer can read the quote but not accept it.</p>
              </div>
            </div>

            <div className="mt-4">
              <label className="text-sm text-gray-400 mb-1 block">Message to the customer <span className="text-gray-600">(optional)</span></label>
              <textarea
                value={quoteMessage}
                onChange={e => setQuoteMessage(e.target.value)}
                rows={3}
                placeholder="What's included, lead time, deposit terms…"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>
          </div>
        )}

        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setQuoteOptionsOpen(o => !o)}
              className="text-sm text-gray-400 hover:text-white px-3 py-3"
            >
              {quoteOptionsOpen ? 'Hide quote terms' : 'Quote terms…'}
            </button>
            <button
              onClick={handleSendQuote}
              disabled={sendingQuote || lineItems.length === 0}
              className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-6 py-3 rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {sendingQuote ? 'Creating…' : 'Send quote →'}
            </button>
            <button
              onClick={handleGenerateInvoice}
              disabled={status === 'cancelled' || lineItems.length === 0}
              className="bg-green-600 hover:bg-green-700 text-white font-semibold px-6 py-3 rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-green-600"
            >
              Generate Invoice →
            </button>
          </div>
          {quoteLink && (
            <div className="w-full max-w-md bg-indigo-500/10 border border-indigo-500/30 rounded-xl p-3 mt-1">
              <p className="text-indigo-300 text-xs font-medium">
                Quote link created and copied to your clipboard — send it to your customer.
              </p>
              <div className="flex items-center gap-2 mt-2">
                <input
                  readOnly
                  value={quoteLink}
                  onFocus={e => e.currentTarget.select()}
                  className="flex-1 bg-gray-950 border border-gray-700 rounded px-2 py-1.5 text-gray-300 text-xs font-mono"
                />
                <a
                  href={quoteLink}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-indigo-300 hover:text-white px-2 py-1.5 whitespace-nowrap"
                >
                  Preview
                </a>
              </div>
              <p className="text-gray-500 text-xs mt-2">
                Anyone with this link can view and accept the quote. It shows line items and the
                total — never your costs or markup.
              </p>
            </div>
          )}
          {lineItems.length === 0 && (
            <p className="text-gray-600 text-xs">Add a line item before sending a quote.</p>
          )}
          {hasPayHandle === false && (
            <p className="text-gray-500 text-xs">
              Add a Venmo or PayPal handle in{' '}
              <Link href="/dashboard/settings" className="text-indigo-400 hover:text-indigo-300">Settings</Link>
              {' '}so customers can pay straight from the quote.
            </p>
          )}
          {status === 'cancelled' && (
            <p className="text-gray-600 text-xs">Cancelled orders can&apos;t be invoiced.</p>
          )}
        </div>
      </main>
    </div>
  )
}