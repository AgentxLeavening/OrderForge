// The product name lives here and only here, so a rename is a one-line change.
// Domains whittli.com and whittli.app are registered. A USPTO trademark search
// is the owner's to run; the name was only checked against live web results.
// Not covered: OAuth app display names registered with Etsy/eBay/Shopify/Stripe,
// and the internal `orderforge_*` Stripe metadata keys, which are separate
// decisions (changing the keys would orphan existing payment records).

export const BRAND_NAME = 'Whittli'

/** Lowercase form for file names and other machine-facing strings. */
export const BRAND_SLUG = BRAND_NAME.toLowerCase()
