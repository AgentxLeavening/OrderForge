'use client'

import { BRAND_NAME } from '@/lib/brand'
import { useEffect, useState } from 'react'

// Chrome/Edge/Android fire this before showing their own install prompt; it
// isn't in TypeScript's DOM lib.
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type Platform = 'installed' | 'ios' | 'prompt' | 'other'

function detectPlatform(): Platform {
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (standalone) return 'installed'
  // iPadOS reports itself as a Mac, so check for touch too.
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  return 'other'
}

// "Install the app" card for Settings. Android and desktop Chrome get a
// button that opens the browser's install dialog; iPhone/iPad Safari has no
// such API, so it gets the Share → Add to Home Screen steps instead. Hidden
// once the app is already running installed.
export default function InstallAppCard() {
  const [platform, setPlatform] = useState<Platform | null>(null)
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads browser-only APIs after mount
    setPlatform(detectPlatform())
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setDeferred(e as BeforeInstallPromptEvent)
      setPlatform('prompt')
    }
    const onInstalled = () => {
      setDeferred(null)
      setPlatform('installed')
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (platform === null || platform === 'installed') return null

  async function install() {
    if (!deferred) return
    await deferred.prompt()
    await deferred.userChoice
    // The event can only be used once either way.
    setDeferred(null)
  }

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 mt-6">
      <h2 className="text-white font-semibold mb-1">Install the app</h2>
      <p className="text-gray-500 text-xs mb-4">
        Put {BRAND_NAME} on your home screen. It opens full screen like any other app, and you stay signed in.
      </p>

      {platform === 'prompt' && deferred && (
        <button onClick={install} className="text-sm bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded">
          Install {BRAND_NAME}
        </button>
      )}

      {platform === 'ios' && (
        <ol className="text-sm text-gray-300 space-y-1 list-decimal list-inside">
          <li>Open this page in Safari.</li>
          <li>Tap the Share button.</li>
          <li>Tap <span className="text-white font-medium">Add to Home Screen</span>, then <span className="text-white font-medium">Add</span>.</li>
        </ol>
      )}

      {(platform === 'other' || (platform === 'prompt' && !deferred)) && (
        <p className="text-sm text-gray-300">
          On your phone, open {BRAND_NAME} in Chrome (Android) or Safari (iPhone) and use the browser menu&apos;s
          {' '}<span className="text-white font-medium">Install app</span> or <span className="text-white font-medium">Add to Home Screen</span>.
        </p>
      )}
    </div>
  )
}
