import { BRAND_NAME } from '@/lib/brand'
import type { Metadata } from 'next'
import Link from 'next/link'
import EtsyDisclaimer from '@/app/components/EtsyDisclaimer'

export const metadata: Metadata = {
  title: `Terms of Service · ${BRAND_NAME}`,
  description: `The terms for using ${BRAND_NAME}, including plans, billing, cancellation and refunds.`,
}

// Public (no auth), like /privacy. Keep the billing section in step with the
// real plan: prices and the trial live in lib/billing.ts and the billing page,
// and the refund window is a policy decision (7 days on annual charges).
// This is a plain-language draft and should get a lawyer's review.
const CONTACT_EMAIL = 'support@whittli.com'
const LAST_UPDATED = '16 December 2026'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="text-lg font-semibold text-white mb-3">{title}</h2>
      <div className="space-y-3 text-gray-400 text-sm leading-relaxed">{children}</div>
    </section>
  )
}

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-gray-950 px-6 py-12">
      <div className="max-w-2xl mx-auto">
        <Link href="/" className="text-indigo-400 hover:text-indigo-300 text-sm">
          ← {BRAND_NAME}
        </Link>

        <h1 className="text-3xl font-bold text-white mt-6 mb-2">Terms of Service</h1>
        <p className="text-gray-500 text-sm mb-10">Last updated {LAST_UPDATED}</p>

        <Section title="Agreeing to these terms">
          <p>
            By creating an account or using {BRAND_NAME}, you agree to these terms and to our{' '}
            <Link href="/privacy" className="text-indigo-400 hover:text-indigo-300">
              Privacy Policy
            </Link>
            . If you do not agree, please do not use the service.
          </p>
        </Section>

        <Section title={`What ${BRAND_NAME} is`}>
          <p>
            {BRAND_NAME} is an order, inventory and pricing tool for independent makers and
            small shops. It helps you keep track of your own business. It is not accounting,
            tax or legal advice, and the figures it shows, such as suggested prices, profit
            and tax summaries, are only as good as the information you enter. You are
            responsible for your own bookkeeping and tax filings.
          </p>
        </Section>

        <Section title="Your account">
          <ul className="list-disc pl-5 space-y-1.5">
            <li>You must be at least 18 and able to enter a binding agreement.</li>
            <li>Give accurate details and keep your password safe. You are responsible for activity on your account.</li>
            <li>One person per account. Please do not share logins.</li>
          </ul>
        </Section>

        <Section title="Plans, the free trial and billing">
          <p>
            {BRAND_NAME} has a Free plan with usage limits, and a paid Pro plan with no such
            limits and additional features. Pro is $12 a month or $99 a year, plus any sales
            tax that applies where you live. Payments are handled by Stripe.
          </p>
          <p>
            New accounts can try Pro free for 14 days. If you add a card, you may be offered
            an introductory price of $75 for the first year or $7.99 for the first month. It
            applies to your first paid period only, and the regular price applies after
            that. One free trial is allowed per person, and we may refuse a second one.
          </p>
          <p>
            Paid plans renew automatically at the end of each period until you cancel. We
            may change prices for future periods and will tell you in advance.
          </p>
        </Section>

        <Section title="Cancelling and refunds">
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <span className="text-gray-300">Cancel any time</span> from the Billing page in
              the app. You keep Pro until the end of the period you have paid for, and it
              does not renew.
            </li>
            <li>
              <span className="text-gray-300">Free trial:</span> cancel before it ends and you
              are never charged.
            </li>
            <li>
              <span className="text-gray-300">Yearly plan:</span> if you ask within 7 days of
              a yearly charge, including a renewal you did not mean to keep, we will refund
              it in full. After 7 days, yearly charges are not refundable.
            </li>
            <li>
              <span className="text-gray-300">Monthly plan:</span> monthly charges are not
              refundable, but you can cancel at any time.
            </li>
            <li>
              <span className="text-gray-300">Mistakes:</span> if we charged you in error or
              twice, we will correct it.
            </li>
          </ul>
          <p>
            To ask for a refund, email{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-indigo-400 hover:text-indigo-300">
              {CONTACT_EMAIL}
            </a>{' '}
            from the address on your account. When a plan ends, your account moves to Free.
            Your records are kept, but Free plan limits apply.
          </p>
        </Section>

        <Section title="Your data">
          <p>
            Your orders, inventory and other records belong to you. You give us permission to
            store and process them only to run the service for you. How we handle them is
            described in the Privacy Policy. You can ask us for an export or to delete your
            account at any time.
          </p>
        </Section>

        <Section title="Marketplace connections">
          <p>
            You can connect Etsy, eBay or Shopify accounts. Those are separate
            services with their own terms, and you must follow them. {BRAND_NAME} is not
            affiliated with or endorsed by those companies. We are not responsible for
            changes, outages or limits on their side that affect syncing.
          </p>
        </Section>

        <Section title="Acceptable use">
          <p>
            Do not use {BRAND_NAME} to break the law, to harm or disrupt the service or other
            users, to try to access data that is not yours, or to resell access without our
            permission. We may suspend or close an account that does.
          </p>
        </Section>

        <Section title="Availability and changes">
          <p>
            We work to keep {BRAND_NAME} running, but it is provided &quot;as is&quot; and may
            sometimes be unavailable or contain errors. Keep your own copy of anything
            critical. We may improve, change or remove features, and we will try to give
            notice of significant changes.
          </p>
        </Section>

        <Section title="Limits on our responsibility">
          <p>
            To the extent the law allows, {BRAND_NAME} is not liable for indirect or
            consequential losses, lost profit, or lost data, and our total liability to you
            for any claim is limited to the amount you paid us in the 12 months before it.
            Nothing here limits rights you have under the law that cannot be waived.
          </p>
        </Section>

        <Section title="Ending your account">
          <p>
            You can stop using {BRAND_NAME} or ask us to close your account at any time. We
            may suspend or close accounts that break these terms. What we keep after an
            account closes is described in the Privacy Policy.
          </p>
        </Section>

        <Section title="Governing law">
          <p>
            These terms are governed by the laws of the State of New Hampshire, USA, without
            regard to its conflict-of-law rules. Disputes will be heard in the state or
            federal courts located in New Hampshire.
          </p>
        </Section>

        <Section title="Changes to these terms">
          <p>
            If these terms change in a way that matters, we will update the date at the top
            of this page and, for significant changes, tell you in the app or by email.
            Continuing to use {BRAND_NAME} after a change means you accept it.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Questions about these terms can go to{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-indigo-400 hover:text-indigo-300">
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </Section>

        <EtsyDisclaimer className="pt-4 border-t border-gray-800" />
      </div>
    </div>
  )
}
