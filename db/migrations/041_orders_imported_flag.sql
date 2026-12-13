-- Orders that arrive from outside the user's own session (marketplace sync,
-- quote requests, recurring-order cron) no longer count toward the Free plan's
-- 15-orders-a-month cap. The cap now limits only orders the user adds by hand.
--
-- Why a flag the database sets, not `external_source`: manual orders are
-- inserted by the browser under the user's own session, so a user could write
-- `external_source` themselves and make their manual orders look imported.
-- `imported` is decided by the trigger from who is inserting, and can't be
-- changed by the user afterwards:
--   insert with no auth.uid() (service role)  -> imported = true
--   insert by a signed-in user                -> imported = false (whatever they sent)
--   update by a signed-in user                -> imported is left as it was
--
-- Imports were never blocked (see 040); this only stops them eating the
-- manual-order allowance. Free keeps its other limits: 10 clients, 1 marketplace
-- connection, and the Pro-only features.
--
-- Safe to apply before the app that reads the column is deployed: the old code
-- ignores it. Idempotent.

alter table orders add column if not exists imported boolean not null default false;

-- Existing marketplace orders were all imported by the service role.
update orders set imported = true where external_source is not null and imported = false;

create or replace function mark_order_imported() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.imported := (auth.uid() is null);
  elsif auth.uid() is not null then
    new.imported := old.imported;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_a_mark_imported on orders;
create trigger orders_a_mark_imported
  before insert or update on orders
  for each row execute function mark_order_imported();

-- Same limits as 040, but the monthly order count skips imported orders.
create or replace function enforce_free_plan_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  used integer;
begin
  -- Service role and other non-user inserts are never limited.
  if auth.uid() is null then
    return new;
  end if;
  if user_has_pro(new.user_id) then
    return new;
  end if;

  if tg_table_name = 'orders' then
    select count(*) into used from orders
      where user_id = new.user_id
        and not imported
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
