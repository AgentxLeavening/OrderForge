import { BRAND_NAME } from '@/lib/brand'
import type { TourState, Tour } from './HelpTour'
import { click, move, set, type, wait } from './HelpTour'
import { Box, Button, Callout, Field, PageHeader, Select, on, str } from './mock'

// The worked example carries on from the order board's tour: the same four
// buyers, plus a new local customer, Riley M., who is added in step 2.

type MockClient = { id: string; name: string; email: string; platform: string; owes?: string }

const CLIENTS: MockClient[] = [
  { id: 'alex', name: 'Alex T.', email: 'alex@example.com', platform: '🌐 Website' },
  { id: 'casey', name: 'Casey L.', email: 'casey@example.com', platform: '🤝 Local', owes: '$40.00' },
  { id: 'jordan', name: 'Jordan P.', email: 'jordan@example.com', platform: '🛍️ Etsy' },
  { id: 'sam', name: 'Sam R.', email: 'No email', platform: '📦 eBay' },
]
const RILEY: MockClient = { id: 'riley', name: 'Riley M.', email: 'riley@example.com', platform: '🤝 Local' }

function Checkbox({ checked }: { checked: boolean }) {
  return (
    <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border text-[9px] leading-none ${
      checked ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-gray-600 bg-gray-800'
    }`}>
      {checked && '✓'}
    </span>
  )
}

function ClientRow({ c, s }: { c: MockClient; s: TourState }) {
  const selecting = on(s, 'selecting')
  const picked = on(s, `pick_${c.id}`)
  return (
    <div
      data-target={`row_${c.id}`}
      className={`tour-fade flex items-center justify-between rounded-xl border bg-gray-900 px-3 py-2 ${
        picked ? 'border-indigo-500' : str(s, 'hl') === c.id ? 'border-indigo-500' : 'border-gray-800'
      }`}
    >
      <div className="flex items-center gap-2.5">
        {selecting && <Checkbox checked={picked} />}
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white">{c.name[0]}</span>
        <div>
          <div className="text-xs font-semibold text-white">{c.name}</div>
          <div className="text-[10px] text-gray-400">{c.email}</div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {c.owes && <span data-target={`owes_${c.id}`} className={`text-[10px] text-emerald-400 ${str(s, 'hl') === 'owes' ? 'rounded ring-2 ring-indigo-400/70 px-1' : ''}`}>Owes {c.owes}</span>}
        <span className="rounded-full bg-gray-800 px-2 py-0.5 text-[10px] text-gray-300">{c.platform}</span>
        {!selecting && <span className="text-[10px] text-gray-600">→</span>}
      </div>
    </div>
  )
}

function ListScene(s: TourState) {
  const q = str(s, 'q').toLowerCase()
  const all = [...(on(s, 'riley') ? [RILEY] : []), ...CLIENTS]
    .filter(c => !on(s, `gone_${c.id}`))
    .sort((a, b) => a.name.localeCompare(b.name))
  const shown = all.filter(c => !q || c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
  const selecting = on(s, 'selecting')
  const picked = shown.filter(c => on(s, `pick_${c.id}`)).length

  return (
    <div>
      <PageHeader title="Clients">
        <div className="flex items-center gap-2">
          <Button target="select">{selecting ? 'Done' : 'Select'}</Button>
          <Button target="add" primary>+ Add Client</Button>
        </div>
      </PageHeader>

      <Box target="search" focused={str(s, 'focus') === 'search'} className="mb-2.5">
        {q ? <span>{str(s, 'q')}</span> : <span className="text-gray-500">Search clients...</span>}
        {str(s, 'focus') === 'search' && <span className="tour-caret" />}
      </Box>

      {selecting && (
        <div className="tour-fade mb-2.5 flex items-center justify-between rounded-lg border border-gray-800 bg-gray-900 px-3 py-1.5 text-xs">
          <span className="text-gray-300">{picked} selected</span>
          <div className="flex items-center gap-3">
            <span className="text-gray-400">Select all</span>
            <span data-target="delete" className={`rounded px-2.5 py-1 font-medium text-white ${picked ? 'bg-red-600' : 'bg-red-600/40'}`}>Delete</span>
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        {shown.map(c => <ClientRow key={c.id} c={c} s={s} />)}
      </div>

      {on(s, 'note') && <Callout>{str(s, 'noteText')}</Callout>}

      {on(s, 'confirm') && (
        <div className="tour-fade absolute inset-0 z-10 flex items-center justify-center bg-black/60">
          <div className="w-64 rounded-xl border border-gray-700 bg-gray-900 p-3 text-xs">
            <div className="font-semibold text-white">Delete 2 clients?</div>
            <div className="mt-1 text-gray-400">Their orders will not be deleted.</div>
            <div className="mt-3 flex justify-end gap-2">
              <Button>Cancel</Button>
              <span data-target="confirmOk" className="rounded bg-red-600 px-3 py-1.5 font-medium text-white">Delete</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function FormScene(s: TourState) {
  const focus = str(s, 'focus')
  return (
    <div>
      <PageHeader title="Clients">
        <Button target="add" primary>+ Add Client</Button>
      </PageHeader>
      <div className="tour-fade rounded-xl border border-gray-800 bg-gray-900 p-3">
        <div className="mb-2 text-xs font-semibold text-white">Add Client</div>
        <div className="space-y-2.5">
          <Field label="Name *" target="name" value={str(s, 'name')} placeholder="Customer name" focused={focus === 'name'} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email" target="email" value={str(s, 'email')} placeholder="customer@example.com" focused={focus === 'email'} />
            <Field label="Phone" target="phone" value={str(s, 'phone')} placeholder="(555) 000-0000" focused={focus === 'phone'} />
          </div>
          <Select label="Platform" target="platform" value={str(s, 'platform')} ring={focus === 'platform'} />
          <Field label="Notes" target="notes" value={str(s, 'notes')} placeholder="Any notes about this client..." focused={focus === 'notes'} />
        </div>
        <div className="mt-3 flex gap-2">
          <Button>Cancel</Button>
          <Button target="save" primary>Add Client</Button>
        </div>
      </div>
    </div>
  )
}

function DetailScene(s: TourState) {
  const hl = str(s, 'hl')
  const ring = (k: string) => (hl === k ? 'ring-2 ring-indigo-400/70' : '')
  return (
    <div>
      <div className="mb-3 flex items-center justify-between text-[11px]">
        <span className="text-gray-500">← Clients</span>
        <span className="text-red-400">Delete Client</span>
      </div>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">C</span>
          <div>
            <div className="text-base font-bold text-white">Casey L.</div>
            <div className="text-[10px] text-gray-400">🤝 Local</div>
          </div>
        </div>
        <Button target="saveChanges" primary>Save Changes</Button>
      </div>

      <div data-target="money" className={`mb-3 grid grid-cols-4 gap-2 rounded-xl ${ring('money')}`}>
        {[['Orders', '3'], ['Lifetime value', '$185.00'], ['Paid', '$145.00']].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-gray-800 bg-gray-900 p-2">
            <div className="text-[9px] text-gray-500">{k}</div>
            <div className="text-sm font-semibold text-white">{v}</div>
          </div>
        ))}
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2">
          <div className="text-[9px] text-emerald-300/80">Outstanding</div>
          <div className="text-sm font-semibold text-emerald-300">$40.00</div>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2">
        <div data-target="contact" className={`rounded-xl border border-gray-800 bg-gray-900 p-2.5 text-[10px] ${ring('contact')}`}>
          <div className="mb-1 text-xs font-semibold text-white">Contact Info</div>
          <div className="text-gray-400">casey@example.com</div>
          <div className="text-gray-400">(555) 201-4410</div>
        </div>
        <div data-target="notesBox" className={`rounded-xl border border-gray-800 bg-gray-900 p-2.5 text-[10px] ${ring('notes')}`}>
          <div className="mb-1 text-xs font-semibold text-white">Notes</div>
          <div className="text-gray-400">{str(s, 'cnotes') || 'Any notes about this client...'}</div>
        </div>
      </div>

      <div data-target="orders" className={`rounded-xl border border-gray-800 bg-gray-900 p-2.5 ${ring('orders')}`}>
        <div className="mb-1.5 text-xs font-semibold text-white">Orders <span className="font-normal text-gray-500">(3)</span></div>
        {[['3D Printed Gift', 'In progress'], ['Custom coasters', 'Complete'], ['Name sign', 'Complete']].map(([t, st]) => (
          <div key={t} className="mb-1 flex items-center justify-between rounded-lg border border-gray-700 bg-gray-800 px-2.5 py-1.5 text-[10px]">
            <span className="text-white">{t}</span>
            <span className="text-gray-400">{st}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function Scene(s: TourState) {
  const view = str(s, 'view')
  if (view === 'form') return FormScene(s)
  if (view === 'detail') return DetailScene(s)
  return ListScene(s)
}

const base: TourState = {
  view: 'list', q: '', focus: '', hl: '', riley: false, selecting: false, note: false, noteText: '', confirm: false,
  name: '', email: '', phone: '', platform: '📋 Other', notes: '', cnotes: '',
}

export const clientsTour: Tour = {
  title: 'How to use Clients',
  slides: [
    {
      title: 'What the Clients page is for',
      caption: <>Clients is your address book of everyone you make things for. Each client keeps their contact details, where they buy from (Etsy, eBay, local, your website) and notes, plus every order linked to them. {BRAND_NAME} also adds up what each client still <strong className="text-gray-200">owes</strong> across their orders, so you can see who to follow up with at a glance.</>,
      initial: { ...base },
      steps: [
        wait(400), move('row_alex'), wait(300), move('owes_casey'),
        set({ hl: 'owes', note: true, noteText: 'Casey still owes $40 across their orders' }), wait(1800),
      ],
      scene: Scene,
    },
    {
      title: 'Add a client',
      caption: <>Click <strong className="text-gray-200">+ Add Client</strong>. Only the name is required. Add an email or phone if you have them, and pick the platform they found you on. Link them to orders from the order page.</>,
      initial: { ...base },
      steps: [
        move('add'), click({ view: 'form' }),
        move('name'), click({ focus: 'name' }), type('name', 'Riley M.'),
        move('email'), click({ focus: 'email' }), type('email', 'riley@example.com'),
        move('platform'), click({ focus: 'platform', platform: '🤝 Local' }), wait(500),
        move('notes'), click({ focus: 'notes' }), type('notes', 'Met at the spring craft fair'),
        set({ focus: '' }), move('save'),
        click({ view: 'list', riley: true, hl: 'riley', note: true, noteText: 'Riley is in your list, sorted by name' }), wait(1500),
      ],
      scene: Scene,
    },
    {
      title: 'Find a client fast',
      caption: <>Type in the search box to filter by name, email or platform. It narrows the list as you type.</>,
      initial: { ...base, riley: true },
      steps: [move('search'), click({ focus: 'search' }), type('q', 'cas'), set({ focus: '', hl: 'casey' }), wait(1500)],
      scene: Scene,
    },
    {
      title: 'Open a client',
      caption: <>Click a client to open their page. The top row shows their order count, lifetime value, what they&apos;ve paid and what&apos;s outstanding. Edit contact info and notes, then click <strong className="text-gray-200">Save Changes</strong>. Their orders are listed underneath; click one to jump to it.</>,
      initial: { ...base, riley: true, q: 'cas', hl: 'casey' },
      steps: [
        move('row_casey'), click({ view: 'detail', hl: '' }), wait(500),
        move('money'), set({ hl: 'money' }), wait(1100),
        move('notesBox'), set({ hl: 'notes' }), type('cnotes', 'Prefers pickup on Saturdays'),
        move('orders'), set({ hl: 'orders' }), wait(900),
        move('saveChanges'), click({ hl: '' }), wait(900),
      ],
      scene: Scene,
    },
    {
      title: 'Delete several clients at once',
      caption: <>Click <strong className="text-gray-200">Select</strong>, then tap each client you want to remove (or <strong className="text-gray-200">Select all</strong>). Click <strong className="text-gray-200">Delete</strong> and confirm. Their orders are kept; they just won&apos;t be linked to a client any more.</>,
      initial: { ...base, riley: true },
      steps: [
        move('select'), click({ selecting: true }),
        move('row_riley'), click({ pick_riley: true }),
        move('row_sam'), click({ pick_sam: true }),
        move('delete'), click({ confirm: true }), wait(400),
        move('confirmOk'),
        click({ confirm: false, gone_riley: true, gone_sam: true, pick_riley: false, pick_sam: false, selecting: false, note: true, noteText: '2 clients deleted' }),
        wait(1500),
      ],
      scene: Scene,
    },
  ],
}
