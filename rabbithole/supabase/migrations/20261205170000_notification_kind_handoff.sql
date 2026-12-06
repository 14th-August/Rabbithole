-- notification_kind gains 'handoff_confirmed' -- one side of a thread said
-- the item was sold or received.
--
-- Alone in its own file: a new enum value can't be used in the transaction
-- that adds it, and 20261205170100 writes it.

alter type public.notification_kind add value if not exists 'handoff_confirmed';
