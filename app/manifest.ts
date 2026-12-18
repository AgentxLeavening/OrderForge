import type { MetadataRoute } from 'next'
import { BRAND_NAME } from '@/lib/brand'

// Web app manifest: lets phones (and desktop Chrome/Edge) install Whittli to
// the home screen as its own full-screen app. Served at /manifest.webmanifest.
// Opens straight on the dashboard; the dashboard's own auth guard sends a
// signed-out user to /login. Colours match the dashboard's dark background
// (gray-950) so there's no white flash on launch.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/dashboard',
    name: BRAND_NAME,
    short_name: BRAND_NAME,
    description: 'Orders, inventory and profit for makers and small shops.',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#030712',
    theme_color: '#030712',
    icons: [
      { src: '/icons/app-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/app-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      // Full-bleed version with the mark inside Android's safe zone, so
      // launchers can crop it to a circle or squircle without clipping it.
      { src: '/icons/app-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
