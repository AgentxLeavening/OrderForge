import Link from 'next/link'

/** Shown in place of a Pro-only feature. `what` reads as a noun phrase: "The tax export". */
export default function UpgradePrompt({ what, className = '' }: { what: string; className?: string }) {
  return (
    <div className={`bg-gray-900 border border-indigo-900/60 rounded-xl p-6 text-center ${className}`}>
      <p className="text-white font-semibold mb-1">{what} is a Pro feature</p>
      <p className="text-gray-400 text-sm mb-4">Start the free trial or upgrade to unlock it.</p>
      <Link href="/dashboard/billing" className="inline-block bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium px-4 py-2 rounded-lg">
        See plans
      </Link>
    </div>
  )
}
