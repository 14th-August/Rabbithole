-- Forgot password: a server-held flag that forces a new password after a reset.
--
-- The reset itself is Supabase's recovery code: verifying it signs the student
-- in. This flag is what keeps that session out of the app until a new password
-- is set. Only the server sets it (begin_password_reset, from a recovery
-- sign-in) and only a real password change clears it (the auth.users trigger).
-- Nobody can set it for another account, so a false positive only ever stops
-- its own caller -- which is what a magic-link sign-in is: GoTrue keeps those
-- in the same recovery columns, so one can pass begin_password_reset too.
-- The app never sends magic links, and the caller owns the inbox either way.

alter table public.profiles
  add column must_change_password boolean not null default false;

comment on column public.profiles.must_change_password is
  'Set by begin_password_reset after a recovery sign-in; cleared when the password changes. Read through my_profile only.';

-- Not added to the profiles SELECT grant: other users may read parts of a
-- profile, and who is mid-reset is not theirs to see. my_profile is the
-- owner-rights view of your own row, so it carries the flag. Recreated with
-- the new column last, which `create or replace` requires; grants persist.
create or replace view public.my_profile
  with (security_barrier = true)
as
select p.id,
       p.username,
       p.bio,
       p.campus,
       p.avatar_path,
       p.last_active_at,
       p.show_last_active,
       p.notify_messages,
       p.notify_orders,
       p.notify_new_listings,
       p.notify_listing_expiry,
       p.rating_avg,
       p.rating_count,
       p.status,
       p.created_at,
       p.updated_at,
       p.must_change_password
  from public.profiles p
 where p.id = (select auth.uid());

-- ---------------------------------------------------------------------------
-- begin_password_reset -- called right after a recovery code is verified
-- ---------------------------------------------------------------------------

-- Supabase records a recovery sign-in as amr method 'otp', the same as a
-- signup code, so the token alone cannot tell them apart. What can: an 'otp'
-- session that began after a recovery email was sent, inside the code's one
-- hour life, with that recovery token already spent.
create or replace function public.begin_password_reset()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller    uuid := (select auth.uid());
  signed_in timestamptz;
  usr       auth.users%rowtype;
begin
  select to_timestamp((a->>'timestamp')::double precision)
    into signed_in
    from jsonb_array_elements(coalesce(auth.jwt()->'amr', '[]'::jsonb)) a
   where a->>'method' = 'otp'
   order by (a->>'timestamp')::double precision desc
   limit 1;

  select * into usr from auth.users u where u.id = caller;

  if caller is null
     or signed_in is null
     or usr.recovery_sent_at is null
     -- amr timestamps are whole seconds; recovery_sent_at is not.
     or signed_in < date_trunc('second', usr.recovery_sent_at)
     or signed_in > usr.recovery_sent_at + interval '1 hour'
     or coalesce(usr.recovery_token, '') <> '' then
    raise exception 'Only a password-reset sign-in can start a reset'
      using errcode = 'insufficient_privilege';
  end if;

  update public.profiles set must_change_password = true where id = caller;
end;
$$;

revoke execute on function public.begin_password_reset() from public, anon;
grant execute on function public.begin_password_reset() to authenticated;

-- ---------------------------------------------------------------------------
-- Any real password change releases the account
-- ---------------------------------------------------------------------------

create or replace function private.clear_password_reset_flag()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
     set must_change_password = false
   where id = new.id and must_change_password;
  return new;
end;
$$;

revoke execute on function private.clear_password_reset_flag() from public, anon, authenticated;

create trigger clear_password_reset_flag
  after update of encrypted_password on auth.users
  for each row
  when (old.encrypted_password is distinct from new.encrypted_password)
  execute function private.clear_password_reset_flag();
