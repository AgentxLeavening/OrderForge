import type { SupabaseClient } from '@supabase/supabase-js'

// Bulk actions on the dashboard board: move many orders to a status, or delete
// many at once. The per-order rules are the same ones the order page and the
// board's drag-and-drop already follow (restock_inventory_for_order is the
// shared, idempotent RPC), so this file only adds the batching and a preview of
// what a destructive action will touch, for the confirmation popup.

export const RESTOCK_REASONS = ['order_cancelled_restock', 'order_deleted_restock']
const DEDUCTION_REASON = 'order_template_deduction'

// PostgREST puts `.in()` lists in the URL, so a long selection is sent in
// slices rather than as one request that could exceed URL limits.
const CHUNK = 100
export function chunk<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

export type DeductionRow = { order_id: string; inventory_item_id: string; change: number }
export type ItemInfo = { id: string; name: string; unit: string | null }
export type RestockLine = { itemId: string; name: string; unit: string | null; amount: number }

/**
 * What materials would come back if these orders were cancelled or deleted.
 *
 * Mirrors restock_inventory_for_order: an order that was already restocked
 * (under either reason) gives nothing back a second time, and only positive
 * amounts count (a deduction logs a negative change).
 */
export function summarizeRestock(
  deductions: DeductionRow[],
  restockedOrderIds: Set<string>,
  items: Map<string, ItemInfo>,
): RestockLine[] {
  const totals = new Map<string, number>()
  for (const d of deductions) {
    if (restockedOrderIds.has(d.order_id)) continue
    const back = -Number(d.change ?? 0)
    if (!d.inventory_item_id || !(back > 0)) continue
    totals.set(d.inventory_item_id, (totals.get(d.inventory_item_id) ?? 0) + back)
  }
  const lines: RestockLine[] = []
  for (const [itemId, amount] of totals) {
    const info = items.get(itemId)
    // An item deleted since the sale can't be restocked (the RPC skips it too).
    if (!info) continue
    lines.push({ itemId, name: info.name, unit: info.unit, amount: Math.round(amount * 1000) / 1000 })
  }
  return lines.sort((a, b) => a.name.localeCompare(b.name))
}

export type BulkImpact = {
  restock: RestockLine[]
  /** Orders that had materials deducted and will get them back. */
  restockOrderCount: number
  paymentCount: number
  /** Payments minus refunds across the selection, in dollars. */
  paymentNet: number
  timeEntryCount: number
}

export async function loadBulkImpact(supabase: SupabaseClient, orderIds: string[]): Promise<BulkImpact> {
  const deductions: DeductionRow[] = []
  const restocked = new Set<string>()
  let paymentCount = 0
  let paymentNet = 0
  let timeEntryCount = 0

  for (const ids of chunk(orderIds)) {
    const [tx, pay, time] = await Promise.all([
      supabase
        .from('inventory_transactions')
        .select('order_id, inventory_item_id, change, reason')
        .in('order_id', ids)
        .in('reason', [DEDUCTION_REASON, ...RESTOCK_REASONS]),
      supabase.from('order_payments').select('amount, kind').in('order_id', ids),
      supabase.from('order_time_entries').select('id').in('order_id', ids),
    ])
    for (const r of tx.data ?? []) {
      if (r.reason === DEDUCTION_REASON) deductions.push(r as DeductionRow)
      else restocked.add(r.order_id as string)
    }
    for (const p of pay.data ?? []) {
      paymentCount++
      paymentNet += (p.kind === 'refund' ? -1 : 1) * Number(p.amount ?? 0)
    }
    timeEntryCount += time.data?.length ?? 0
  }

  const itemIds = [...new Set(deductions.map(d => d.inventory_item_id))]
  const items = new Map<string, ItemInfo>()
  for (const ids of chunk(itemIds)) {
    const { data } = await supabase.from('inventory_items').select('id, name, unit').in('id', ids)
    for (const i of data ?? []) items.set(i.id as string, i as ItemInfo)
  }

  const restock = summarizeRestock(deductions, restocked, items)
  const restockOrderIds = new Set(deductions.filter(d => !restocked.has(d.order_id)).map(d => d.order_id))
  return {
    restock,
    restockOrderCount: restock.length ? restockOrderIds.size : 0,
    paymentCount,
    paymentNet: Math.round(paymentNet * 100) / 100,
    timeEntryCount,
  }
}

export type BulkResult = { done: string[]; failed: { id: string; message: string }[] }

async function restock(supabase: SupabaseClient, orderId: string, reason: string) {
  const { error } = await supabase.rpc('restock_inventory_for_order', { p_order_id: orderId, p_reason: reason })
  return error
}

/** Move orders to a status; going to Cancelled also restocks their materials. */
export async function bulkSetStatus(supabase: SupabaseClient, orderIds: string[], status: string): Promise<BulkResult> {
  const result: BulkResult = { done: [], failed: [] }
  for (const ids of chunk(orderIds)) {
    // .select() so an RLS no-op (0 rows, no error) isn't counted as success.
    const { data, error } = await supabase.from('orders').update({ status }).in('id', ids).select('id')
    if (error) {
      for (const id of ids) result.failed.push({ id, message: error.message })
      continue
    }
    const updated = new Set((data ?? []).map(r => r.id as string))
    for (const id of ids) {
      if (!updated.has(id)) { result.failed.push({ id, message: 'Not updated' }); continue }
      if (status === 'cancelled') {
        const err = await restock(supabase, id, 'order_cancelled_restock')
        if (err) { result.failed.push({ id, message: 'Status changed, but restocking failed: ' + err.message }); continue }
      }
      result.done.push(id)
    }
  }
  return result
}

/**
 * Delete orders. Same order of operations as the order page: restock first
 * (idempotent, so an already-cancelled order isn't restocked twice), then the
 * invoice and line items, then the order. Payments, quotes, time entries and
 * notifications go with the order (ON DELETE CASCADE); inventory transactions
 * stay as the audit trail (ON DELETE SET NULL).
 */
export async function bulkDelete(supabase: SupabaseClient, orderIds: string[]): Promise<BulkResult> {
  const result: BulkResult = { done: [], failed: [] }
  for (const ids of chunk(orderIds, 50)) {
    const restockFailed = new Set<string>()
    for (const id of ids) {
      const err = await restock(supabase, id, 'order_deleted_restock')
      // An order whose materials couldn't be put back is left alone, so the
      // restock can be retried; deleting it would lose the link to its deductions.
      if (err) { restockFailed.add(id); result.failed.push({ id, message: 'Restocking failed: ' + err.message }) }
    }
    const safe = ids.filter(id => !restockFailed.has(id))
    if (safe.length === 0) continue

    await supabase.from('invoices').delete().in('order_id', safe)
    await supabase.from('order_items').delete().in('order_id', safe)
    const { data, error } = await supabase.from('orders').delete().in('id', safe).select('id')
    if (error) {
      for (const id of safe) result.failed.push({ id, message: error.message })
      continue
    }
    const deleted = new Set((data ?? []).map(r => r.id as string))
    for (const id of safe) {
      if (deleted.has(id)) result.done.push(id)
      else result.failed.push({ id, message: 'Could not be deleted. You may not have permission.' })
    }
  }
  return result
}
