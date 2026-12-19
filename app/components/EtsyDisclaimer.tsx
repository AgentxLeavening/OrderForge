// Etsy's API terms require this notice, word for word, on any app that uses
// the Etsy API (developers.etsy.com, "Commercial Access" review criteria).
// Shown in the site footer, the dashboard, and the Terms and Privacy pages,
// so it sits wherever Etsy is mentioned or connected.
export const ETSY_DISCLAIMER =
  "The term 'Etsy' is a trademark of Etsy, Inc. This application uses the Etsy API but is not endorsed or certified by Etsy, Inc."

export default function EtsyDisclaimer({ className = '' }: { className?: string }) {
  return <p className={`text-xs text-gray-600 ${className}`}>{ETSY_DISCLAIMER}</p>
}
