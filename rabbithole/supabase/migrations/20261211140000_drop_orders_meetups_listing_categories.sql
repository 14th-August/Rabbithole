-- Drop the order system, meetup spots, and secondary listing categories.
--
-- None is used by the app any more: "sold / received" in the thread
-- (confirm_item_handoff) replaced orders, the listing form lost its meetup
-- spot, and a listing has exactly one category_id. user_devices stays -- push
-- notifications are still planned.
--
-- Order-era reviews are kept: they still count toward each seller's rating.
-- Without order_id they have no sale link, which is fine now that clients can
-- only rate through submit_sale_rating; reviews_has_a_sale is dropped with it.

-- ---------------------------------------------------------------------------
-- 1. Views that join meetup_spots: rebuilt without the meetup_spot field
-- ---------------------------------------------------------------------------

drop view public.listing_summaries;
drop view public.listing_detail;

create view public.listing_summaries
  with (security_invoker = on)
as
SELECT l.id,
    l.seller_id,
    l.category_id,
    l.title,
    l.description,
    l.price_cents,
    l.condition,
    l.status,
    l.campus,
    l.pickup_hint,
    l.is_negotiable,
    l.accepts_cash,
    l.accepts_etransfer,
    l.bumped_at,
    l.expires_at,
    l.created_at,
    l.updated_at,
    l.sold_at,
    jsonb_build_object('id', p.id, 'username', p.username, 'avatar_path', p.avatar_path, 'rating_avg', p.rating_avg, 'rating_count', p.rating_count) AS seller,
    ( SELECT jsonb_build_object('id', i.id, 'listing_id', i.listing_id, 'storage_path', i.storage_path, 'position', i."position", 'width', i.width, 'height', i.height) AS jsonb_build_object
           FROM public.listing_images i
          WHERE i.listing_id = l.id AND i."position" = 0) AS primary_image,
    ( SELECT count(*)::integer AS count
           FROM public.listing_images i
          WHERE i.listing_id = l.id) AS image_count,
    (EXISTS ( SELECT 1
           FROM public.saved_listings sl
          WHERE sl.listing_id = l.id AND sl.user_id = (( SELECT auth.uid() AS uid)))) AS is_saved,
    l.search_vector
   FROM public.listings l
     JOIN public.profiles p ON p.id = l.seller_id;

create view public.listing_detail
  with (security_invoker = on)
as
SELECT l.id,
    l.seller_id,
    l.category_id,
    l.title,
    l.description,
    l.price_cents,
    l.condition,
    l.status,
    l.campus,
    l.pickup_hint,
    l.is_negotiable,
    l.accepts_cash,
    l.accepts_etransfer,
    l.bumped_at,
    l.expires_at,
    l.created_at,
    l.updated_at,
    l.sold_at,
    jsonb_build_object('id', p.id, 'username', p.username, 'avatar_path', p.avatar_path, 'rating_avg', p.rating_avg, 'rating_count', p.rating_count) AS seller,
    jsonb_build_object('id', c.id, 'parent_category_id', c.parent_category_id, 'slug', c.slug, 'name', c.name, 'position', c."position") AS category,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', i.id, 'listing_id', i.listing_id, 'storage_path', i.storage_path, 'position', i."position", 'width', i.width, 'height', i.height) ORDER BY i."position") AS jsonb_agg
           FROM public.listing_images i
          WHERE i.listing_id = l.id), '[]'::jsonb) AS images,
    (EXISTS ( SELECT 1
           FROM public.saved_listings sl
          WHERE sl.listing_id = l.id AND sl.user_id = (( SELECT auth.uid() AS uid)))) AS is_saved
   FROM public.listings l
     JOIN public.profiles p ON p.id = l.seller_id
     JOIN public.categories c ON c.id = l.category_id;

-- New views get Supabase's default grants -- every privilege -- so revoke first.
revoke all on public.listing_summaries from anon, public, authenticated;
revoke all on public.listing_detail from anon, public, authenticated;
grant select on public.listing_summaries to authenticated;
grant select on public.listing_detail to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Reviews let go of orders
-- ---------------------------------------------------------------------------

drop trigger reviews_enforce_eligibility on public.reviews;
drop function public.enforce_review_eligibility();
alter table public.reviews drop constraint reviews_has_a_sale;
-- Takes the order_id unique constraint and foreign key with it.
alter table public.reviews drop column order_id;

-- ---------------------------------------------------------------------------
-- 3. The order system
-- ---------------------------------------------------------------------------

drop function public.request_order(uuid, public.payment_method);
drop function public.accept_order(uuid, uuid, timestamp with time zone);
drop function public.decline_order(uuid);
drop function public.cancel_order(uuid);
drop function public.confirm_meetup(uuid);
drop function public.confirm_handoff(uuid);
drop function public.expire_stale_orders(interval);

create or replace function public.delete_my_account()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller   uuid := (select auth.uid());
  old_name extensions.citext;
begin
  if caller is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;

  select p.username into old_name from public.profiles p where p.id = caller;

  insert into private.retired_usernames (username, user_id)
  values (old_name, caller)
  on conflict (username) do update set user_id = excluded.user_id, retired_at = now();

  update public.profiles
     set username         = left('deleted_' || replace(gen_random_uuid()::text, '-', ''), 20),
         bio              = null,
         avatar_path      = null,
         campus           = null,
         last_active_at   = null,
         show_last_active = false,
         status           = 'deleted'
   where id = caller;

  -- `removed` rather than deleted, so a sold item's thread or a reported one
  -- still points at a readable listing.
  update public.listings
     set status = 'removed'
   where seller_id = caller
     and status in ('draft', 'active', 'reserved');

  delete from public.saved_listings where user_id = caller;
  delete from public.user_devices   where user_id = caller;

  -- Ban the sign-in and end every session. Guarded: if a platform ever stops
  -- this role writing to auth, the account is still inert through the
  -- is_account_active checks above, and the client signs itself out.
  begin
    update auth.users set banned_until = 'infinity' where id = caller;
    delete from auth.sessions where user_id = caller;
  exception when insufficient_privilege then
    raise warning 'delete_my_account: could not ban auth user %', caller;
  end;
end;
$function$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Its trigger goes with the table; the function does not.
drop table public.orders;
drop function public.enforce_order_payment_method();
drop type public.order_status;
drop type public.payment_method;

-- ---------------------------------------------------------------------------
-- 4. Meetup spots
-- ---------------------------------------------------------------------------

drop trigger listings_validate on public.listings;
drop function public.validate_listing();
alter table public.listings drop column default_meetup_spot_id;
drop table public.meetup_spots;

-- ---------------------------------------------------------------------------
-- 5. Secondary listing categories
-- ---------------------------------------------------------------------------

drop table public.listing_categories;
drop function public.enforce_listing_categories();
