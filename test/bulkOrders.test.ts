import { describe, it, expect } from 'vitest'
import { summarizeRestock, chunk, bulkSetStatus, bulkDelete, type ItemInfo } from '../lib/bulkOrders'

const items = new Map<string, ItemInfo>([
  ['pla', { id: 'pla', name: 'White PLA', unit: 'g' }],
  ['box', { id: 'box', name: 'Mailer box', unit: 'each' }],
])

describe('summarizeRestock', () => {
  it('adds up what each order took and flips the sign', () => {
    const lines = summarizeRestock(
      [
        { order_id: 'a', inventory_item_id: 'pla', change: -10 },
        { order_id: 'b', inventory_item_id: 'pla', change: -5 },
        { order_id: 'b', inventory_item_id: 'box', change: -1 },
      ],
      new Set(),
      items,
    )
    expect(lines).toEqual([
      { itemId: 'box', name: 'Mailer box', unit: 'each', amount: 1 },
      { itemId: 'pla', name: 'White PLA', unit: 'g', amount: 15 },
    ])
  })

  it('gives nothing back for an order that was already restocked', () => {
    const lines = summarizeRestock(
      [
        { order_id: 'a', inventory_item_id: 'pla', change: -10 },
        { order_id: 'b', inventory_item_id: 'pla', change: -5 },
      ],
      new Set(['a']),
      items,
    )
    expect(lines).toEqual([{ itemId: 'pla', name: 'White PLA', unit: 'g', amount: 5 }])
  })

  it('skips items that no longer exist and non-deductions', () => {
    const lines = summarizeRestock(
      [
        { order_id: 'a', inventory_item_id: 'gone', change: -3 },
        { order_id: 'a', inventory_item_id: 'pla', change: 4 },
        { order_id: 'a', inventory_item_id: 'pla', change: 0 },
      ],
      new Set(),
      items,
    )
    expect(lines).toEqual([])
  })

  it('does not accumulate float noise', () => {
    const lines = summarizeRestock(
      [
        { order_id: 'a', inventory_item_id: 'pla', change: -0.1 },
        { order_id: 'b', inventory_item_id: 'pla', change: -0.2 },
      ],
      new Set(),
      items,
    )
    expect(lines[0].amount).toBe(0.3)
  })
})

describe('chunk', () => {
  it('splits into slices of the given size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 2)).toEqual([])
  })
})

// A tiny stand-in for the Supabase client: records calls, and lets a test decide
// which rows an update/delete "affects" and which restock calls fail.
function fakeClient(opts: { affected?: (ids: string[]) => string[]; restockFails?: Set<string> } = {}) {
  const calls: string[] = []
  const client = {
    from(table: string) {
      let kind = ''
      const q: Record<string, unknown> = {
        update: () => { kind = 'update'; return q },
        delete: () => { kind = 'delete'; return q },
        in: (_col: string, ids: string[]) => { calls.push(`${kind}:${table}:${ids.join(',')}`); (q as { ids: string[] }).ids = ids; return q },
        select: () => Promise.resolve({ data: ((opts.affected ? opts.affected((q as { ids: string[] }).ids) : (q as { ids: string[] }).ids) ?? []).map(id => ({ id })), error: null }),
        then: (res: (v: unknown) => void) => res({ data: null, error: null }),
      }
      return q
    },
    rpc(_fn: string, args: { p_order_id: string; p_reason: string }) {
      calls.push(`restock:${args.p_order_id}:${args.p_reason}`)
      return Promise.resolve({ error: opts.restockFails?.has(args.p_order_id) ? { message: 'boom' } : null })
    },
  }
  return { client: client as never, calls }
}

describe('bulkSetStatus', () => {
  it('restocks only when moving to cancelled', async () => {
    const a = fakeClient()
    const r1 = await bulkSetStatus(a.client, ['1', '2'], 'shipped')
    expect(r1.done).toEqual(['1', '2'])
    expect(a.calls.some(c => c.startsWith('restock'))).toBe(false)

    const b = fakeClient()
    const r2 = await bulkSetStatus(b.client, ['1', '2'], 'cancelled')
    expect(r2.done).toEqual(['1', '2'])
    expect(b.calls.filter(c => c.startsWith('restock'))).toEqual([
      'restock:1:order_cancelled_restock',
      'restock:2:order_cancelled_restock',
    ])
  })

  it('reports rows the database did not update as failed', async () => {
    const { client } = fakeClient({ affected: ids => ids.filter(id => id !== '2') })
    const r = await bulkSetStatus(client, ['1', '2'], 'complete')
    expect(r.done).toEqual(['1'])
    expect(r.failed.map(f => f.id)).toEqual(['2'])
  })
})

describe('bulkDelete', () => {
  it('restocks before deleting, and keeps an order whose restock failed', async () => {
    const { client, calls } = fakeClient({ restockFails: new Set(['2']) })
    const r = await bulkDelete(client, ['1', '2', '3'])
    expect(r.done).toEqual(['1', '3'])
    expect(r.failed.map(f => f.id)).toEqual(['2'])
    expect(calls.indexOf('restock:1:order_deleted_restock')).toBeLessThan(calls.indexOf('delete:orders:1,3'))
    expect(calls).not.toContain('delete:orders:1,2,3')
  })

  it('does not count rows the database refused to delete', async () => {
    const { client } = fakeClient({ affected: ids => ids.filter(id => id !== '1') })
    const r = await bulkDelete(client, ['1', '2'])
    expect(r.done).toEqual(['2'])
    expect(r.failed[0].id).toBe('1')
  })
})
