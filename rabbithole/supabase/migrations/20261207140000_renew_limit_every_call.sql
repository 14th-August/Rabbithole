-- Renew rate limit: count every renewal, not only ones that change bumped_at.
--
-- 20261207130000 counted a renew only when bumped_at's value changed, but two
-- renews in one transaction (or the same instant) write the same now(), so the
-- second slipped through. The trigger already fires only for updates that SET
-- bumped_at, and clients can no longer write that column, so every such update
-- is renew_listing().

create or replace function private.rate_limit_listing_renew()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.hit_rate_limit('renew:' || new.id::text, 1, interval '1 day');
  return new;
end;
$$;

revoke execute on function private.rate_limit_listing_renew() from public, anon, authenticated;
