import DashboardNav from '@/app/components/DashboardNav'
import { PlanProvider } from '@/app/components/PlanProvider'
import EtsyDisclaimer from '@/app/components/EtsyDisclaimer'

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <PlanProvider>
    <div className="flex min-h-screen bg-gray-950">
      <DashboardNav />
      {/* min-w-0 lets wide content (the kanban board) scroll inside its own
          area instead of stretching the page past the sidebar. */}
      {/* On phones, room for the fixed top bar (h-12) and tab bar (h-16 plus
          the home-indicator inset) so neither covers the page. */}
      <div className="flex-1 min-w-0 pt-12 pb-[calc(4rem+env(safe-area-inset-bottom))] md:pt-0 md:pb-0">
        {children}
        {/* Etsy's required trademark notice: orders, clients and Settings all mention or connect Etsy. */}
        <EtsyDisclaimer className="px-6 py-6 text-center" />
      </div>
    </div>
    </PlanProvider>
  )
}
