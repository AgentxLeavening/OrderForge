'use client'

import { BRAND_NAME } from '@/lib/brand'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import NotificationBell from './NotificationBell'

// 20x20 stroke icons, one per link. In the collapsed rail they're all that's
// left, so each has to be recognisable on its own.
const ICONS: Record<string, ReactNode> = {
  '/dashboard': <><rect x="3" y="3" width="5.5" height="5.5" rx="1" /><rect x="11.5" y="3" width="5.5" height="5.5" rx="1" /><rect x="3" y="11.5" width="5.5" height="5.5" rx="1" /><rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1" /></>,
  '/dashboard/schedule': <><rect x="3" y="4.5" width="14" height="12.5" rx="1.5" /><line x1="3" y1="8.5" x2="17" y2="8.5" /><line x1="7" y1="2.5" x2="7" y2="6" /><line x1="13" y1="2.5" x2="13" y2="6" /></>,
  '/dashboard/clients': <><circle cx="10" cy="7" r="3" /><path d="M4 16.5c0-3 2.7-4.7 6-4.7s6 1.7 6 4.7" /></>,
  '/dashboard/products': <><path d="M10 2.5 16.5 6v8L10 17.5 3.5 14V6L10 2.5Z" /><path d="M3.5 6 10 9.5 16.5 6" /><line x1="10" y1="9.5" x2="10" y2="17.5" /></>,
  '/dashboard/inventory': <><path d="M10 3 17 6.5 10 10 3 6.5 10 3Z" /><path d="M3 10 10 13.5 17 10" /><path d="M3 13.5 10 17 17 13.5" /></>,
  '/dashboard/expenses': <><path d="M5 2.5h10v15l-2.5-1.5-2.5 1.5-2.5-1.5L5 17.5v-15Z" /><line x1="8" y1="7" x2="12" y2="7" /><line x1="8" y1="10.5" x2="12" y2="10.5" /></>,
  '/dashboard/reports': <><line x1="4.5" y1="16.5" x2="4.5" y2="10" /><line x1="10" y1="16.5" x2="10" y2="4" /><line x1="15.5" y1="16.5" x2="15.5" y2="8" /></>,
  '/dashboard/billing': <><rect x="2.5" y="4.5" width="15" height="11" rx="2" /><line x1="2.5" y1="8.5" x2="17.5" y2="8.5" /><line x1="5.5" y1="12.5" x2="8.5" y2="12.5" /></>,
  '/dashboard/settings': <><line x1="3" y1="6" x2="17" y2="6" /><line x1="3" y1="14" x2="17" y2="14" /><circle cx="7" cy="6" r="1.8" fill="currentColor" /><circle cx="13" cy="14" r="1.8" fill="currentColor" /></>,
}

const LINKS = [
  { href: '/dashboard', label: 'Dashboard', hint: 'Order board and what needs attention' },
  { href: '/dashboard/schedule', label: 'Schedule', hint: 'What’s late, due today, due this week' },
  { href: '/dashboard/clients', label: 'Clients', hint: 'Customers and what they owe' },
  { href: '/dashboard/products', label: 'Products', hint: 'Templates and their materials' },
  { href: '/dashboard/inventory', label: 'Inventory', hint: 'Stock on hand and low-stock alerts' },
  { href: '/dashboard/expenses', label: 'Expenses', hint: 'Money out, receipts, subscriptions' },
  { href: '/dashboard/reports', label: 'Reports', hint: 'Profitability, reorder list, tax export' },
  { href: '/dashboard/settings', label: 'Settings', hint: 'Pricing, payments, marketplaces' },
  { href: '/dashboard/billing', label: 'Plan & billing', hint: 'Your plan, trial and usage' },
]

const STORAGE_KEY = 'orderforge.sidebar.collapsed'

// The collapsed choice lives outside React so it can be read from browser
// storage without a setState-in-effect flash. Storage can be blocked, so the
// in-memory override keeps the toggle working even when nothing persists.
const listeners = new Set<() => void>()
let override: boolean | null = null

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

// With nothing stored yet, phones start on the icon rail — a full-width
// sidebar would eat most of the screen.
function readCollapsed(): boolean {
  if (override !== null) return override
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored !== null) return stored === '1'
  } catch { /* blocked storage: fall through to the default */ }
  return window.innerWidth < 768
}

function writeCollapsed(value: boolean) {
  override = value
  try { localStorage.setItem(STORAGE_KEY, value ? '1' : '0') } catch { /* fine without it */ }
  listeners.forEach(l => l())
}

// Phones (below Tailwind's `md`) get a bottom tab bar instead of the sidebar.
// The sidebar and tab bar are switched with CSS so there's no flash on load;
// this hook only decides which copy of the notification bell mounts, so it
// doesn't poll twice.
const PHONE_QUERY = '(max-width: 767px)'
function subscribePhone(cb: () => void) {
  const mq = window.matchMedia(PHONE_QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const useIsPhone = () =>
  useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE_QUERY).matches, () => false)

// The four tabs on the phone bar; everything else lives under More.
const PHONE_TABS = ['/dashboard', '/dashboard/schedule', '/dashboard/clients', '/dashboard/inventory']

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 shrink-0" aria-hidden="true">
      {children}
    </svg>
  )
}

export default function DashboardNav() {
  const router = useRouter()
  const pathname = usePathname()
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false)
  const toggle = () => writeCollapsed(!collapsed)
  const isPhone = useIsPhone()
  const [moreOpen, setMoreOpen] = useState(false)

  // The More sheet closes on Escape, like every other overlay in this app.
  useEffect(() => {
    if (!moreOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [moreOpen])

  const signOut = async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }

  // Longest match wins, so /dashboard/expenses doesn't also light up Dashboard.
  const activeHref = LINKS
    .filter(l => pathname === l.href || pathname.startsWith(`${l.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href

  const rowBase = 'flex items-center gap-3 rounded-xl text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-indigo-500'
  const rowSize = collapsed ? 'justify-center p-2.5' : 'px-3 py-2.5'

  return (
    <>
      <aside
        // Desktop and tablet only; phones get the bottom tab bar below.
        // dvh rather than vh so Sign out isn't pushed behind browser chrome.
        className={`hidden md:flex sticky top-0 left-0 z-40 h-screen supports-[height:100dvh]:h-dvh shrink-0 flex-col bg-gray-900 border-r border-gray-800 transition-[width] duration-200 ${collapsed ? 'w-16' : 'w-60'}`}
      >
        <div className={`shrink-0 flex items-center py-3 ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
          {!collapsed && <Link href="/dashboard" className="text-indigo-400 font-bold text-lg">{BRAND_NAME}</Link>}
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
            title={collapsed ? 'Expand menu' : 'Collapse menu'}
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5" aria-hidden="true">
              <rect x="3" y="3.5" width="14" height="13" rx="2" />
              <line x1="8" y1="3.5" x2="8" y2="16.5" />
              {collapsed ? <path d="m11.5 8 2 2-2 2" /> : <path d="m13.5 8-2 2 2 2" />}
            </svg>
          </button>
        </div>

        <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-1 space-y-1">
          {LINKS.map(l => {
            const active = l.href === activeHref
            return (
              <Link
                key={l.href}
                href={l.href}
                title={collapsed ? `${l.label} — ${l.hint}` : l.hint}
                aria-label={collapsed ? l.label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`${rowBase} ${rowSize} ${
                  active ? 'bg-indigo-500/15 text-indigo-300' : 'text-gray-300 hover:bg-gray-800 hover:text-white'
                }`}
              >
                <Icon>{ICONS[l.href]}</Icon>
                {!collapsed && <span>{l.label}</span>}
              </Link>
            )
          })}
        </nav>

        <div className="shrink-0 px-2 py-3 border-t border-gray-800 space-y-1">
          {!isPhone && <NotificationBell variant="sidebar" collapsed={collapsed} />}
          <button
            onClick={signOut}
            title="Sign out"
            aria-label={collapsed ? 'Sign out' : undefined}
            className={`${rowBase} ${rowSize} w-full text-gray-400 hover:bg-gray-800 hover:text-white`}
          >
            <Icon>
              <path d="M8 3.5H5A1.5 1.5 0 0 0 3.5 5v10A1.5 1.5 0 0 0 5 16.5h3" />
              <path d="M12.5 6.5 16 10l-3.5 3.5" />
              <line x1="16" y1="10" x2="8" y2="10" />
            </Icon>
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>
      {/* Phone top bar: name and the notification bell. */}
      <header className="md:hidden fixed top-0 inset-x-0 z-40 h-12 flex items-center justify-between px-4 bg-gray-900/95 backdrop-blur border-b border-gray-800">
        <Link href="/dashboard" className="text-indigo-400 font-bold text-lg">{BRAND_NAME}</Link>
        {isPhone && <NotificationBell variant="header" />}
      </header>

      {/* Phone tab bar. Padding at the bottom keeps it clear of the iPhone
          home indicator when installed to the home screen. */}
      <nav aria-label="Main" className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-gray-900/95 backdrop-blur border-t border-gray-800 pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5">
          {PHONE_TABS.map(href => {
            const l = LINKS.find(x => x.href === href)!
            const active = href === activeHref && !moreOpen
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setMoreOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 h-16 text-[11px] font-medium ${active ? 'text-indigo-300' : 'text-gray-400'}`}
              >
                <Icon>{ICONS[href]}</Icon>
                {l.label}
              </Link>
            )
          })}
          {(() => {
            // More lights up when the current page is one of the links under it.
            const inMore = !!activeHref && !PHONE_TABS.includes(activeHref)
            return (
              <button
                type="button"
                onClick={() => setMoreOpen(o => !o)}
                aria-expanded={moreOpen}
                className={`flex flex-col items-center justify-center gap-1 h-16 text-[11px] font-medium ${moreOpen || inMore ? 'text-indigo-300' : 'text-gray-400'}`}
              >
                <Icon><circle cx="4.5" cy="10" r="1.3" fill="currentColor" /><circle cx="10" cy="10" r="1.3" fill="currentColor" /><circle cx="15.5" cy="10" r="1.3" fill="currentColor" /></Icon>
                More
              </button>
            )
          })()}
        </div>
      </nav>

      {/* More sheet: the rest of the links, and Sign out. Slides up above the
          tab bar; tapping outside it, a link, or More again closes it. */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-30" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-black/50" aria-hidden="true" />
          <div
            onClick={e => e.stopPropagation()}
            className="absolute inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] bg-gray-900 border-t border-gray-800 rounded-t-2xl p-3"
          >
            <div className="space-y-1">
              {LINKS.filter(l => !PHONE_TABS.includes(l.href)).map(l => {
                const active = l.href === activeHref
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    onClick={() => setMoreOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium ${active ? 'bg-indigo-500/15 text-indigo-300' : 'text-gray-300'}`}
                  >
                    <Icon>{ICONS[l.href]}</Icon>
                    <span className="flex-1">{l.label}</span>
                    <span className="text-xs text-gray-500 truncate max-w-[50%] text-right">{l.hint}</span>
                  </Link>
                )
              })}
              <div className="border-t border-gray-800 my-1" aria-hidden="true" />
              <button
                onClick={() => { setMoreOpen(false); signOut() }}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium text-gray-400"
              >
                <Icon>
                  <path d="M8 3.5H5A1.5 1.5 0 0 0 3.5 5v10A1.5 1.5 0 0 0 5 16.5h3" />
                  <path d="M12.5 6.5 16 10l-3.5 3.5" />
                  <line x1="16" y1="10" x2="8" y2="10" />
                </Icon>
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
