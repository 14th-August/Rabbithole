-- notification_kind gains 'account_review' -- the notice an account gets
-- after repeated reports.
--
-- Alone in its own file: a new enum value can't be used in the transaction
-- that adds it, and 20261205160100 writes it.

alter type public.notification_kind add value if not exists 'account_review';
