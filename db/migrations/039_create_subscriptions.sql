-- Paid subscriptions for the app itself. This is NOT the Stripe Connect code
-- (stripe_accounts, migration 034), which lets sellers take payments from their
-- own customers. Here the platform bills its users, through a separate Stripe
-- account, for the Free / Pro plans.
--
-- One row per user. A user with no row is on Free with no trial; the server
-- creates the row when a trial starts. There is deliberately no trigger on
-- auth.users: the trial starts only after the email is confirmed, and that
-- decision belongs in application code.
--
-- Plan is derived, not stored: Pro while status is trialing/active (or
-- past_due inside the grace period), Free otherwise. Storing a `plan` column
-- would just be a second copy of what the webhook already tells us.
create table if not exists subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,

  -- Null until the user goes through Stripe Checkout. A trial that needed no
  -- card lives entirely in this table (status 'trialing' + trial_ends_at).
  stripe_customer_id text unique,
  stripe_subscription_id text unique,

  status text not null default 'trialing'
    check (status in ('trialing', 'active', 'past_due', 'canceled', 'incomplete', 'expired')),
  billing_interval text check (billing_interval in ('month', 'year')),

  trial_ends_at timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,

  -- The first-term discount ($7.99 first month / $75 first year) is once per
  -- person. Set when the intro coupon is applied, and never cleared, so cancel
  -- and re-subscribe cannot earn it twice.
  intro_offer_used boolean not null default false,

  -- Mirrors stripe_accounts.livemode: a test-mode subscription must never be
  -- mistaken for a live one.
  livemode boolean not null default false,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table subscriptions enable row level security;

-- Users can read their own plan state (the billing page and upgrade prompts
-- need it). Every write goes through the service-role client: a status the
-- browser could write is a Pro plan the browser could grant itself.
drop policy if exists "Users read own subscription" on subscriptions;
create policy "Users read own subscription" on subscriptions
  for select using (auth.uid() = user_id);

-- One free trial per person. Each row is one identifier a trial has been
-- claimed with; a second claim on any of them is refused.
--   kind 'email' — salted hash of the normalised email (Gmail dots and +tags
--                  collapsed), so aliases of one address count once
--   kind 'card'  — Stripe card fingerprint, stable across a card's lifetime
--   kind 'shop'  — connected marketplace shop, as '<channel>:<shop id>'
-- Identifiers are stored hashed (email) or as opaque ids (card, shop), never
-- raw. claimed_by has NO foreign key on purpose: deleting an account must not
-- hand its owner a fresh trial. The privacy policy needs a line saying this.
create table if not exists trial_claims (
  kind text not null check (kind in ('email', 'card', 'shop')),
  identifier text not null,
  claimed_by uuid not null,
  created_at timestamptz not null default now(),
  primary key (kind, identifier)
);

alter table trial_claims enable row level security;
-- No policies: service-role only. Users have no business reading these.

-- Soft abuse signals (disposable email domain, bursts of signups from one IP,
-- a card or shop already seen). These are for review and never block anyone
-- automatically — shared wifi and households make hard IP rules unfair.
-- Like trial_claims there is no foreign key, so history survives deletion.
create table if not exists abuse_flags (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  reason text not null,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists abuse_flags_user_id_idx on abuse_flags (user_id);

alter table abuse_flags enable row level security;
-- No policies: service-role only.

-- Existing users: a 14-day Pro trial starting when this runs, then Free. No
-- Stripe objects are created. Re-running is a no-op (on conflict do nothing).
insert into subscriptions (user_id, status, trial_ends_at)
select id, 'trialing', now() + interval '14 days'
from auth.users
on conflict (user_id) do nothing;
