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
