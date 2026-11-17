-- conversation_summaries -- the Messages inbox's shape.
--
-- Owns: the composed row the inbox renders. Does not own: filtering or
--   ordering -- callers do that; this is a shape, not a query.
--
-- src/types/README.md already names ConversationSummary as "a forward
-- declaration of a Postgres view", alongside ListingSummary. This is that
-- view, kept in its own file rather than appended to
-- 20260918132203_views.sql, whose header claims a closed set of three.

create view public.conversation_summaries
with (security_invoker = on)
as
select
  c.id,
  c.listing_id,
  c.buyer_id,
  c.seller_id,
  c.last_message_at,
  c.closed_at,
  c.created_at,

  -- Whichever party the caller is NOT. Exactly ProfilePreview's shape, same
  -- reasoning listing_summaries.seller gives: this is a standing statement of
  -- how much profile data the inbox costs to join.
  jsonb_build_object(
    'id',           op.id,
    'username',     op.username,
    'avatar_path',  op.avatar_path,
    'rating_avg',   op.rating_avg,
    'rating_count', op.rating_count
  ) as other_party,

  l.title as listing_title,

  -- NULL for a conversation with no messages yet -- a real, seeded case.
  (
    select jsonb_build_object(
      'id',         m.id,
      'sender_id',  m.sender_id,
      'body',       m.body,
      'created_at', m.created_at
    )
      from public.messages m
     where m.conversation_id = c.id
     order by m.created_at desc
     limit 1
  ) as last_message,

  -- Per-viewer, same reason listing_summaries.is_saved is: whether a message
  -- from the OTHER party is unread depends on who's asking.
  exists (
    select 1
      from public.messages m
     where m.conversation_id = c.id
       and m.sender_id <> (select auth.uid())
       and m.read_at is null
  ) as has_unread

from public.conversations c
join public.listings l on l.id = c.listing_id
join public.profiles op
  on op.id = case when c.buyer_id = (select auth.uid()) then c.seller_id else c.buyer_id end;

-- security_invoker = on is load-bearing, same as listing_summaries: without
-- it this view runs as its owner, bypasses the conversations SELECT policy
-- (auth.uid() in (buyer_id, seller_id)), and leaks every conversation in the
-- database to every authenticated caller.
comment on view public.conversation_summaries is
  'Messages inbox shape for ConversationSummary. security_invoker = on is load-bearing: it keeps the conversations RLS policy in force and resolves other_party/has_unread per viewer.';

revoke all on public.conversation_summaries from anon, public;
grant select on public.conversation_summaries to authenticated;
