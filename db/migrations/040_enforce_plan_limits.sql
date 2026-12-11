-- Free-plan limits on orders and clients, enforced in the database.
--
-- Orders and clients are inserted straight from the browser (NewOrderModal,
-- the clients page) under the user's own session, so no API route sits in
-- front of them to check a plan. A trigger is the only place the limit cannot
-- be skipped by calling Supabase directly.
--
-- This mirrors lib/entitlements.ts: keep the two in step.
--   Pro = status 'active'
--       | 'trialing' while now < trial_ends_at
--       | 'past_due' until current_period_end + 7 days
--   Free limits: 15 orders per calendar month (UTC), 10 clients.
--
-- Only inserts made by a signed-in user are limited. Inserts with no
-- auth.uid() (the service role: marketplace sync, quotes, cron) always pass:
-- refusing an order a customer already paid for on Etsy would lose real data
-- to protect a quota. The cost is that imported orders still count toward the
-- month, so a busy shop on Free cannot ADD manual orders once it is over.
--
-- Run this AFTER the app that creates subscription rows is deployed and
-- migration 039's backfill has run. A user with no subscriptions row is
-- treated as Free, so applying it earlier would cap everyone at the Free
-- limits.

create or replace function user_has_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions s
    where s.user_id = uid
      and (
        s.status = 'active'
        or (s.status = 'trialing' and s.trial_ends_at is not null and now() < s.trial_ends_at)
        or (s.status = 'past_due' and s.current_period_end is not null
            and now() < s.current_period_end + interval '7 days')
      )
  );
$$;

create or replace function enforce_free_plan_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  used integer;
begin
  -- Service role and other non-user inserts are never limited (see above).
  if auth.uid() is null then
    return new;
  end if;
  if user_has_pro(new.user_id) then
    return new;
  end if;

  if tg_table_name = 'orders' then
    select count(*) into used from orders
      where user_id = new.user_id
        and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';
    if used >= 15 then
      raise exception 'Free plan limit reached: 15 orders per month. Upgrade to add more.'
        using errcode = 'P0001', hint = 'plan_limit_orders';
    end if;
  elsif tg_table_name = 'clients' then
    select count(*) into used from clients where user_id = new.user_id;
    if used >= 10 then
      raise exception 'Free plan limit reached: 10 clients. Upgrade to add more.'
        using errcode = 'P0001', hint = 'plan_limit_clients';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists orders_enforce_plan_limit on orders;
create trigger orders_enforce_plan_limit
  before insert on orders
  for each row execute function enforce_free_plan_limits();

drop trigger if exists clients_enforce_plan_limit on clients;
create trigger clients_enforce_plan_limit
  before insert on clients
  for each row execute function enforce_free_plan_limits();
