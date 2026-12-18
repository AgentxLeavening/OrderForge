// Card payments from quotes (Stripe Connect) are built but switched off: the
// platform is still on test keys, and sellers have Venmo and PayPal buttons
// plus whatever card reader or phone app they already use in person.
//
// To bring it back: finish the live Connect setup (live STRIPE_SECRET_KEY, a
// live Connected-accounts webhook, Stripe's platform review), then set
// NEXT_PUBLIC_CARD_PAYMENTS=true in Vercel (Production) and redeploy. It is a
// NEXT_PUBLIC_ value because the Settings card is a client component, so it is
// baked in at build time.
export const CARD_PAYMENTS_ENABLED = process.env.NEXT_PUBLIC_CARD_PAYMENTS === 'true'

// Marketplaces switched off for now. Add a provider id here to hide its
// Connect/Sync buttons and skip it in the scheduled sync; connected rows stay
// in the database untouched. Etsy was paused 2026-12-16 after the original
// app was declined and is back on a new Etsy app (new ETSY_* values in Vercel).
// That new app is a Seller App (own shop only), so Etsy is also limited to the
// accounts in ETSY_ALLOWED_USERS — see lib/providerAccess.ts.
export const PAUSED_PROVIDERS: readonly string[] = []
export const isProviderPaused = (id: string) => PAUSED_PROVIDERS.includes(id)
