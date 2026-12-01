-- #1095: YatraFlow is the only seller of paid itineraries.
--
-- Founder decision (2026-12-01): creator sales are paused until compliance is
-- sorted (CA review #234, PAN, bank KYC through Razorpay Route, seller agreement).
-- Only an account on a server-side allowlist can have a priced trip sold.
-- Creator profiles and free public plans do not change.
--
-- This migration does four things:
--   1. A seller allowlist no client can write.
--   2. checkout_offer returns seller_approved. api/_checkout.js refuses a
--      priced guide whose creator is not on the list.
--   3. A trigger refuses a new or higher price from a creator who is not on the
--      list. It does NOT touch existing rows.
--   4. A client reader that answers one question: can I set a price?
--
-- The migration seeds nothing. The founder adds the YatraFlow account by hand:
--   insert into public.approved_sellers (user_id, note)
--   values ('<YatraFlow account uuid>', 'YatraFlow');

-- ---------------------------------------------- 1. the allowlist
create table if not exists public.approved_sellers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);

alter table public.approved_sellers enable row level security;

-- No client writes this table. The service role and the SQL editor bypass RLS.
-- The only client path is an admin read, so the founder can list the table.
revoke all on public.approved_sellers from public, anon, authenticated;
grant select on public.approved_sellers to authenticated;

drop policy if exists "admin read" on public.approved_sellers;
create policy "admin read" on public.approved_sellers
  for select to authenticated
  using (public.is_admin());

-- ---------------------------------------------- 2. the helper readers
-- Internal check by user id. Not callable by a client: a client must not be able
-- to probe other accounts.
drop function if exists public.seller_is_approved(uuid);
create or replace function public.seller_is_approved(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null
    and exists (select 1 from public.approved_sellers s where s.user_id = p_user)
$$;

revoke all on function public.seller_is_approved(uuid) from public, anon, authenticated;
grant execute on function public.seller_is_approved(uuid) to service_role;

-- The caller's own answer, for the publish form. It reads auth.uid(), so it
-- never reveals another account. anon gets false, not an error.
drop function if exists public.is_approved_seller();
create or replace function public.is_approved_seller()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.seller_is_approved(auth.uid())
$$;

revoke all on function public.is_approved_seller() from public, anon;
grant execute on function public.is_approved_seller() to authenticated;

-- ---------------------------------------------- 3. checkout facts
-- Same facts as 20261127a, plus seller_approved. Service role only.
-- seller_approved is false when the publication is missing or its creator is not
-- on the list, so a missing row fails closed.
create or replace function public.checkout_offer(p_pub_id text, p_buyer uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'buyer_found', exists (select 1 from public.profiles pr where pr.id = p_buyer),
    'buyer_disabled', coalesce((select pr.is_disabled from public.profiles pr where pr.id = p_buyer), false),
    'publication_found', p.id is not null,
    'listed', public.publication_is_listed(p_pub_id),
    'price_inr', p.premium_price_inr,
    'creator_id', p.creator_id,
    'trip_id', p.trip_id,
    'buyer_is_creator', p.creator_id = p_buyer,
    'seller_approved', public.seller_is_approved(p.creator_id)
  )
  from (select 1) k
  left join public.published_itineraries p on p.id = p_pub_id
$$;

revoke all on function public.checkout_offer(text, uuid) from public, anon, authenticated;
grant execute on function public.checkout_offer(text, uuid) to service_role;

-- ---------------------------------------------- 4. the price write guard
-- A creator who is not on the list cannot set a price, and cannot raise one.
-- Existing priced rows stay as they are: an unpublish, a free-day edit or a move
-- to free still works. Checkout refuses them through seller_approved.
-- NULL and 0 mean free and are always allowed.
drop trigger if exists publication_price_seller_guard on public.published_itineraries;
drop function if exists public.guard_publication_price_seller();
create or replace function public.guard_publication_price_seller()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.premium_price_inr, 0) > 0
    and (
      tg_op = 'INSERT'
      or new.premium_price_inr is distinct from old.premium_price_inr
    )
    and not public.seller_is_approved(new.creator_id) then
    raise exception 'Selling is paused until compliance is sorted.' using errcode = 'PT403';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_publication_price_seller() from public, anon, authenticated;

create trigger publication_price_seller_guard
  before insert or update on public.published_itineraries
  for each row execute function public.guard_publication_price_seller();

-- Read-only probe for existing priced rows by accounts not on the list.
-- Run it by hand. This migration does not change those rows.
--   select count(*) from public.published_itineraries p
--   where coalesce(p.premium_price_inr, 0) > 0
--     and not exists (select 1 from public.approved_sellers s where s.user_id = p.creator_id);
