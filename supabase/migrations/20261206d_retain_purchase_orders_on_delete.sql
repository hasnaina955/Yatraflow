-- ============================================================
-- 20261206d_retain_purchase_orders_on_delete.sql
--
-- #1143: an account deletion keeps its purchase order rows.
--
-- Tax and gateway dispute rules need the order record after the buyer leaves.
-- The buyer link becomes NULL. The amount, status, gateway ids and dates stay.
--
-- This file changes only purchase_orders.user_id. entitlements.user_id already
-- uses ON DELETE SET NULL in 20260918_payments_security.sql.
--
-- The claim function is replaced because a NULL buyer makes
-- `v_order.user_id <> auth.uid()` NULL. That comparison does not refuse. The
-- new branch refuses a retained order with no buyer.
--
-- Safe to re-run. The foreign key drop reads pg_constraint. The NOT NULL drop
-- is idempotent. The named foreign key is recreated in the same pass.
-- Apply this file in the Supabase SQL editor.
-- ============================================================

begin;

-- 1. Drop every single-column FK from purchase_orders.user_id to profiles.
-- The original FK was created inline by 20260918_payments_rail.sql. A catalog
-- lookup also handles a differently named copy left by a manual repair.
do $retain_purchase_orders_fk$
declare
  v_constraint text;
begin
  for v_constraint in
    select c.conname
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid
     and a.attname = 'user_id'
    where c.conrelid = 'public.purchase_orders'::regclass
      and c.contype = 'f'
      and c.confrelid = 'public.profiles'::regclass
      and cardinality(c.conkey) = 1
      and c.conkey[1] = a.attnum
  loop
    execute format('alter table public.purchase_orders drop constraint %I', v_constraint);
  end loop;
end;
$retain_purchase_orders_fk$;

-- 2. The buyer link becomes optional.
alter table public.purchase_orders
  alter column user_id drop not null;

-- 3. The retained row loses its personal link, not its money record.
alter table public.purchase_orders
  drop constraint if exists purchase_orders_user_id_fkey,
  add constraint purchase_orders_user_id_fkey
    foreign key (user_id) references public.profiles (id)
    on delete set null;

-- 4. The buyer claim fails closed when the buyer is gone.
-- This is the 20261127a body with one added null branch. Every earlier guard
-- stays: the opaque refusal, the paid and refund checks, the withdrawn-
-- publication carve-out, the row lock and the snapshot price.
create or replace function public.claim_paid_order(p_razorpay_order_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.purchase_orders;
  v_ent entitlements.id%type;
  -- Unpublished marker (ms epoch) of the order's publication, if any.
  v_unpublished bigint;
  -- Why the claim was refused, for the LOG only. It is never returned.
  v_refused text;
begin
  select * into v_order from public.purchase_orders
    where razorpay_order_id = p_razorpay_order_id
    for update;

  if not found then
    v_refused := 'no such order';
  elsif v_order.user_id is null then
    v_refused := 'order buyer no longer exists';
  elsif v_order.user_id <> auth.uid() then
    v_refused := 'order belongs to another user';
  elsif v_order.status <> 'paid' then
    v_refused := 'order is not paid (status ' || v_order.status || ')';
  elsif v_order.refunded_paise >= v_order.amount_inr * 100 then
    v_refused := 'order is fully refunded';
  else
    -- The marker gate and the in-flight carve-out. A withdrawn publication
    -- refuses an order created AFTER the stamp. An order created before it
    -- claims exactly as before. The boundary instant belongs to the buyer.
    select p.unpublished_at into v_unpublished
      from public.published_itineraries p
      where p.id = v_order.pub_id;
    if v_unpublished is not null
      and (extract(epoch from v_order.created_at) * 1000)::bigint > v_unpublished then
      v_refused := 'publication withdrawn before this order was created';
    end if;
  end if;

  if v_refused is not null then
    -- `raise log` writes to the server log and returns NOTHING to the caller.
    raise log 'claim_paid_order refused (%, order %): %',
      v_refused, p_razorpay_order_id, coalesce(auth.uid()::text, 'anonymous');
    -- ONE code and ONE message for all refusals (#355).
    raise exception 'claim refused';
  end if;

  insert into public.entitlements (user_id, pub_id, order_id, amount_paid_inr)
  values (v_order.user_id, v_order.pub_id, v_order.id, v_order.price_snapshot_inr)
  on conflict (user_id, pub_id) do nothing
  returning id into v_ent;

  return v_ent;
end;
$$;

revoke all on function public.claim_paid_order(text) from public, anon;
grant execute on function public.claim_paid_order(text) to authenticated;

commit;
