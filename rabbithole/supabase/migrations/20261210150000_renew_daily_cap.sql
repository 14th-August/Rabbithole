-- Renewals: a per-user daily cap on top of the per-listing one.
--
-- 20261207140000 limits each listing to one renewal a day, but a seller with
-- many listings could still renew all of them daily and hold the top of the
-- feed. Twenty a day across all of a seller's listings is well past honest use.
-- Same trigger, same refusal (PT429, hint rate_limited); a job that renews has
-- no auth.uid() and hit_rate_limit lets it through.

create or replace function private.rate_limit_listing_renew()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.hit_rate_limit('renew:' || new.id::text, 1, interval '1 day');
  perform private.hit_rate_limit('renew', 20, interval '1 day');
  return new;
end;
$$;

revoke execute on function private.rate_limit_listing_renew() from public, anon, authenticated;
