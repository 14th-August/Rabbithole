-- Report threshold notice: an account reported by 3 different people gets one
-- system notification that its account may be reviewed.
--
-- Owns: private.notify_on_report_threshold() and its trigger on private.reports.
-- Does not own: acting on reports -- moderation stays manual.
-- Known limit: accounts already past the threshold before this migration get
--   no notice; the trigger fires only on new reports.

create or replace function private.notify_on_report_threshold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  threshold constant int := 3;
  target    uuid;
  reporters int;
begin
  -- A report has exactly one target; resolve it to the account behind it.
  target := coalesce(
    new.reported_user_id,
    (select l.seller_id from public.listings l where l.id = new.reported_listing_id),
    (select m.sender_id from public.messages m where m.id = new.reported_message_id)
  );

  if target is null then
    return null;
  end if;

  -- Fire once per account, ever.
  if exists (
    select 1 from public.notifications n
     where n.user_id = target and n.kind = 'account_review'
  ) then
    return null;
  end if;

  -- Distinct reporters, so one person reporting three times doesn't count as
  -- three. Dismissed reports don't count at all.
  select count(distinct r.reporter_id) into reporters
    from private.reports r
    left join public.listings l on l.id = r.reported_listing_id
    left join public.messages m on m.id = r.reported_message_id
   where r.status <> 'dismissed'
     and coalesce(r.reported_user_id, l.seller_id, m.sender_id) = target;

  if reporters >= threshold then
    -- No actor: reporters stay anonymous.
    insert into public.notifications (user_id, kind, actor_id, conversation_id)
    values (target, 'account_review', null, null);
  end if;

  return null;
end;
$$;

revoke execute on function private.notify_on_report_threshold() from public, anon, authenticated;

create trigger reports_threshold_notice
  after insert on private.reports
  for each row execute function private.notify_on_report_threshold();
