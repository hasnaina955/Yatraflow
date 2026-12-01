begin;

-- #1103: the public page hides the buy button for a guide whose seller is not approved.
--
-- get_public_trip returns setof public.trips, so its signature stays as it is. The
-- page reads the seller answer from this function beside it. The answer is the same
-- expression checkout_offer uses (public.seller_is_approved, #1095), so the page and
-- checkout cannot disagree.
--
-- Returns true or false only for a listed, priced guide. Returns null for a missing,
-- unlisted or free guide, so the page keeps its existing states for those. For a
-- listed, priced guide the buy button already shows this answer, so nothing new leaks.
-- Written in plpgsql so the copy in schema.sql loads before the allowlist exists.

drop function if exists public.get_public_seller_approved(text);
create or replace function public.get_public_seller_approved(p_pub_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_pub public.published_itineraries;
begin
  select * into v_pub from public.published_itineraries
    where id = p_pub_id limit 1;
  if not found then
    return null;
  end if;
  if not public.publication_is_listed(v_pub.id) then
    return null;
  end if;
  if coalesce(v_pub.premium_price_inr, 0) < 1 then
    return null;
  end if;
  return public.seller_is_approved(v_pub.creator_id);
end;
$$;

revoke execute on function public.get_public_seller_approved(text) from public, anon;
grant execute on function public.get_public_seller_approved(text) to anon, authenticated;

commit;
