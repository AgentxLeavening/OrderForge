import OrderTypeIcon from '@/app/components/OrderTypeIcon'
import type { TourState, Tour } from './HelpTour'
import { click, move, set, wait } from './HelpTour'
import { Callout, PageHeader, on, str } from './mock'

// The same orders the dashboard tour uses, laid out by due date. Each order's
// date is held in state as days from today ('' = no date), so the script can
// move a row between sections just by changing that number.

type MockOrder = { id: string; title: string; num: string; who: string; status: string; type: string }

const ORDERS: MockOrder[] = [
  { id: 'wallet', title: 'Custom leather wallet', num: 'ORD-558210', who: 'Sam R. · eBay', status: 'In Progress', type: 'commission' },
  { id: 'mug', title: 'Handmade mug set', num: 'ORD-104271', who: 'Jordan P. · Etsy', status: 'In Progress', type: 'other' },
  { id: 'key', title: 'Custom keychain', num: 'ORD-311904', who: 'Alex T. · Direct', status: 'Quoted', type: 'print_job' },
  { id: 'gift', title: '3D Printed Gift', num: 'ORD-208853', who: 'Casey L. · Craft fair', status: 'In Progress', type: 'print_job' },
  { id: 'sign', title: 'Name sign', num: 'ORD-402117', who: 'Riley M. · Local', status: 'Inquiry', type: 'other' },
]

type Bucket = 'overdue' | 'today' | 'this_week' | 'later' | 'no_date'

const SECTIONS: { key: Bucket; title: string; hint?: string; tone: string }[] = [
  { key: 'overdue', title: 'Late', hint: 'Past their due date and not finished', tone: 'text-red-400' },
  { key: 'today', title: 'Due today', tone: 'text-amber-300' },
  { key: 'this_week', title: 'Next 7 days', tone: 'text-white' },
  { key: 'later', title: 'Later', tone: 'text-gray-300' },
  { key: 'no_date', title: 'No due date', hint: 'Give these a date to see them in the plan', tone: 'text-gray-400' },
]

const bucketOf = (days: string): Bucket => {
  if (days === '') return 'no_date'
  const d = Number(days)
  if (d < 0) return 'overdue'
  if (d === 0) return 'today'
  if (d <= 7) return 'this_week'
  return 'later'
}

const dateFor = (days: number) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d
}

const label = (days: string) => {
  if (days === '') return 'No due date'
  const d = Number(days)
  if (d < 0) return `${-d} day${d === -1 ? '' : 's'} late`
  if (d === 0) return 'Today'
  if (d === 1) return 'Tomorrow'
  if (d <= 7) return `In ${d} days`
  return dateFor(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const inputValue = (days: string) =>
  days === '' ? 'mm/dd/yyyy' : dateFor(Number(days)).toLocaleDateString(undefined, { month: '2-digit', day: '2-digit', year: 'numeric' })

function DatePicker() {
  // A week strip starting today: enough to show "pick a day" without a full calendar.
  return (
    <div className="tour-fade absolute right-0 top-8 z-10 flex gap-1 rounded-lg border border-gray-700 bg-gray-800 p-1.5 shadow-lg shadow-black/40">
      {[0, 1, 2, 3, 4, 5, 6].map(n => {
        const d = dateFor(n)
        return (
          <div key={n} data-target={`day${n}`} className="w-7 rounded py-1 text-center text-[9px] text-gray-300">
            <div className="text-gray-500">{d.toLocaleDateString(undefined, { weekday: 'narrow' })}</div>
            <div className="font-semibold">{d.getDate()}</div>
          </div>
        )
      })}
    </div>
  )
}

function Row({ o, s, tone }: { o: MockOrder; s: TourState; tone: string }) {
  const days = str(s, `d_${o.id}`)
  const hl = str(s, 'hl') === o.id
  return (
    <div className={`tour-fade relative flex items-center gap-2 rounded-lg bg-gray-800 px-2.5 py-1.5 ${hl ? 'ring-2 ring-indigo-400/70' : ''}`}>
      <OrderTypeIcon type={o.type} className="text-xs shrink-0" />
      <div data-target={`title_${o.id}`} className="min-w-0 flex-1">
        <div className="truncate text-[11px] font-medium text-white">{o.title}</div>
        <div className="truncate text-[9px] text-gray-500">{o.num} · {o.who}</div>
      </div>
      <span className="hidden sm:inline shrink-0 rounded-full bg-gray-900 px-1.5 py-0.5 text-[9px] text-gray-400">{o.status}</span>
      <span className={`w-14 shrink-0 text-right text-[9px] ${tone}`}>{label(days)}</span>
      <div
        data-target={`date_${o.id}`}
        className={`shrink-0 rounded border bg-gray-900 px-1.5 py-1 text-[9px] ${days === '' ? 'text-gray-500' : 'text-white'} ${
          str(s, 'open') === o.id ? 'border-indigo-500' : 'border-gray-700'
        }`}
      >
        {inputValue(days)}
      </div>
      {str(s, 'open') === o.id && <DatePicker />}
    </div>
  )
}

function Scene(s: TourState) {
  const ring = str(s, 'ringSection')
  return (
    <div>
      <PageHeader title="Schedule">
        <span className="text-[11px] text-indigo-400">← Dashboard</span>
      </PageHeader>
      <div className="space-y-2">
        {SECTIONS.map(sec => {
          const rows = ORDERS.filter(o => bucketOf(str(s, `d_${o.id}`)) === sec.key)
          if (rows.length === 0) return null
          const tone = sec.key === 'overdue' ? 'text-red-400' : sec.key === 'today' ? 'text-amber-300' : 'text-gray-400'
          return (
            <div
              key={sec.key}
              data-target={`sec_${sec.key}`}
              className={`rounded-xl border bg-gray-900 p-2 ${ring === sec.key ? 'border-indigo-500' : 'border-gray-800'}`}
            >
              <div className="mb-1.5 flex items-baseline gap-2 px-0.5">
                <span className={`text-xs font-semibold ${sec.tone}`}>{sec.title}</span>
                <span className="text-[10px] text-gray-600">{rows.length}</span>
                {sec.hint && <span className="ml-auto text-[9px] text-gray-600">{sec.hint}</span>}
              </div>
              <div className="space-y-1">
                {rows.map(o => <Row key={o.id} o={o} s={s} tone={tone} />)}
              </div>
            </div>
          )
        })}
      </div>
      {on(s, 'note') && <Callout>{str(s, 'noteText')}</Callout>}
    </div>
  )
}

const base: TourState = {
  d_wallet: '-2', d_mug: '0', d_key: '3', d_gift: '12', d_sign: '',
  hl: '', open: '', ringSection: '', note: false, noteText: '',
}

export const scheduleTour: Tour = {
  title: 'How to use Schedule',
  slides: [
    {
      title: 'What the Schedule page is for',
      caption: <>Schedule is your to-do list by deadline. It shows every order that isn&apos;t <strong className="text-gray-200">Complete</strong> or <strong className="text-gray-200">Cancelled</strong>, sorted by when it&apos;s due, so you can see what to work on next without hunting through the order board. Finished orders drop off on their own.</>,
      initial: { ...base },
      steps: [
        wait(500), move('title_wallet'), wait(400), move('title_mug'), wait(400), move('title_key'),
        set({ note: true, noteText: 'Most urgent at the top, undated orders at the bottom' }), wait(1600),
      ],
      scene: Scene,
    },
    {
      title: 'Read it top to bottom',
      caption: <><strong className="text-red-300">Late</strong> is anything past its due date. Then <strong className="text-amber-200">Due today</strong>, the <strong className="text-gray-200">Next 7 days</strong>, and <strong className="text-gray-200">Later</strong>. Each row says how close it is: &quot;2 days late&quot;, &quot;Today&quot;, &quot;In 3 days&quot;. Orders with no due date wait at the bottom.</>,
      initial: { ...base },
      steps: [
        move('sec_overdue'), set({ ringSection: 'overdue' }), wait(900),
        move('sec_today'), set({ ringSection: 'today' }), wait(900),
        move('sec_this_week'), set({ ringSection: 'this_week' }), wait(900),
        move('sec_later'), set({ ringSection: 'later' }), wait(900),
        move('sec_no_date'), set({ ringSection: 'no_date' }), wait(1200),
      ],
      scene: Scene,
    },
    {
      title: 'Give an order a due date',
      caption: <>Click the date box on any row and pick a day. It saves straight away, with no Save button, and the order jumps to the right section. This is the quickest way to plan a pile of undated orders without opening each one.</>,
      initial: { ...base },
      steps: [
        move('date_sign'), click({ open: 'sign' }), wait(300),
        move('day1'), click({ open: '', d_sign: '1', hl: 'sign', note: true, noteText: 'Saved. Name sign is now due tomorrow' }),
        wait(1800),
      ],
      scene: Scene,
    },
    {
      title: 'Push back a late order',
      caption: <>Running behind? Change the date on a late order to a new day you can make. It moves out of <strong className="text-gray-200">Late</strong>. If you agreed a new date with the buyer, this keeps your plan honest.</>,
      initial: { ...base, d_sign: '1' },
      steps: [
        move('date_wallet'), click({ open: 'wallet' }), wait(300),
        move('day5'), click({ open: '', d_wallet: '5', hl: 'wallet', note: true, noteText: 'The wallet is no longer late: due in 5 days' }),
        wait(1800),
      ],
      scene: Scene,
    },
    {
      title: 'Open an order',
      caption: <>Click an order&apos;s name to open it. That&apos;s where you change its status, add items, send a quote or invoice, and record payments. When you mark it Complete or Cancelled, it leaves the schedule.</>,
      initial: { ...base, d_sign: '1', d_wallet: '5' },
      steps: [
        move('title_mug'), set({ hl: 'mug' }), click({ note: true, noteText: 'Opens the full order page' }), wait(1800),
      ],
      scene: Scene,
    },
  ],
}
