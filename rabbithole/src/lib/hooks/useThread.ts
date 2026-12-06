/*
 * Date: 2026-11-15
 * useThread: one conversation's messages, its realtime subscription, and
 * sending text and media.
 * Used by src/app/conversation/[id].tsx.
*/

import { useEffect, useState } from "react";

import {
  editMessage as editMessageQuery,
  getMessages,
  removeMessage as removeMessageQuery,
  sendMediaMessage,
  sendMessage,
} from "@/lib/queries/messages";
import type { MediaAsset } from "@/lib/queries/storage";
import type { Db } from "@/lib/supabase";
import type { Message } from "@/types";

/*
* Def: What useThread hands back to the thread screen.
* Desc: the messages and fetch state, plus send() and its own pending flag --
* kept in this hook rather than split into a second one, because sending and
* the message list share one piece of state (see send's own doc on the
* optimistic bubble) and splitting them would move ownership of that array
* out of the hook layer.
* Return: n/a, a type.
*/
export interface ThreadState {
  messages: Message[];
  isLoading: boolean;
  error: string | null;

  send: (body: string) => void;
  isSending: boolean;
  sendError: string | null;
  clearSendError: () => void;

  /** Sends a photo or video. Does not touch isSending: an upload takes
   *  seconds, and text must not wait behind it. */
  sendMedia: (asset: MediaAsset) => void;
  /** Re-runs a failed media send under the same bubble. */
  retryMedia: (messageId: string) => void;
  /** Drops a failed media bubble. */
  discardMedia: (messageId: string) => void;
  /** Local state for media this session sent, keyed by message id (temp id
   *  until the row is written, the real id after). */
  localMedia: Record<string, LocalMedia>;

  /** Edits the viewer's own text message. Resolves to an error sentence, or
   *  null on success. */
  editMessage: (messageId: string, body: string) => Promise<string | null>;
  /** Removes the viewer's own message. Resolves like editMessage. */
  removeMessage: (messageId: string) => Promise<string | null>;
}

/** A view model, not a row: what the sender's own media bubble needs while
 *  and after it uploads. Keeping the local file after success means the
 *  sender's own photo never has to be signed and downloaded back. */
export interface LocalMedia {
  asset: MediaAsset;
  status: "uploading" | "failed" | "sent";
  /** 0-1. */
  progress: number;
  error: string | null;
}

/*
* Def: reconcile
* Desc: Swaps an optimistic row for the written one. The Realtime echo of the
* same row can land before the insert's own response does; when it already
* has, the optimistic row is dropped instead, so the message never appears
* twice.
* Return: the next message array.
*/
function reconcile(previous: Message[], tempId: string, written: Message): Message[] {
  if (previous.some((m) => m.id === written.id)) {
    return previous.filter((m) => m.id !== tempId);
  }
  return previous.map((m) => (m.id === tempId ? written : m));
}

/** A temp id for an optimistic row, never a real uuid. */
function tempId(): string {
  return `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/*
* Def: useThread
* Desc: Fetches a conversation's messages, subscribes to INSERT (a new
* message) and UPDATE (read_at flipping via mark_conversation_read, which
* drives "Seen") on that conversation_id, and owns send(). A sent message
* appears immediately under a temp id; once the write resolves it is
* replaced by the server row by id, and the realtime INSERT echo of that same
* row is deduped by id against what is already in state, so the optimistic
* bubble and the echo never double up.
* Return: a ThreadState for the thread screen to render.
*/
export function useThread(
  db: Db,
  conversationId: string,
  viewerId: string | null,
  /** The other party -- needed only to type the optimistic bubble's
   *  `recipient_id` honestly; the server trigger computes the real value.
   *  `send()` waits for this, same as it already waits for `viewerId`. */
  recipientId: string | null,
): ThreadState {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [localMedia, setLocalMedia] = useState<Record<string, LocalMedia>>({});

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setError(null);

    getMessages(db, conversationId).then((result) => {
      if (!active) return;

      setIsLoading(false);

      if (result.error !== null) {
        setError(result.error);
        return;
      }

      setMessages(result.data ?? []);
    });

    return () => {
      active = false;
    };
  }, [db, conversationId]);

  useEffect(() => {
    const channel = db
      .channel(`messages:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const incoming = payload.new as Message;

          // Dedupes the realtime echo of a message this session just sent --
          // send() already placed the server row in state by the time this
          // fires.
          setMessages((previous) =>
            previous.some((m) => m.id === incoming.id) ? previous : [...previous, incoming],
          );
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const updated = payload.new as Message;

          setMessages((previous) => previous.map((m) => (m.id === updated.id ? updated : m)));
        },
      )
      .subscribe();

    return () => {
      db.removeChannel(channel);
    };
  }, [db, conversationId]);

  /*
  * Def: send
  * Desc: Appends an optimistic message under a temp id, then writes it. A
  * failure removes the optimistic bubble rather than marking it failed in
  * place -- a retry affordance is a reasonable follow-up, not built here.
  * Return: nothing.
  */
  function send(body: string) {
    const trimmed = body.trim();
    // Signed out, recipient not loaded yet, nothing to send, or already
    // sending -- a second tap mid flight would race its own round trip.
    if (viewerId === null || recipientId === null || trimmed.length === 0 || isSending) return;

    const id = tempId();

    const optimistic: Message = {
      id,
      conversation_id: conversationId,
      sender_id: viewerId,
      recipient_id: recipientId,
      body: trimmed,
      media_path: null,
      media_kind: null,
      media_width: null,
      media_height: null,
      media_duration_ms: null,
      created_at: new Date().toISOString(),
      read_at: null,
      edited_at: null,
      deleted_at: null,
    };

    setMessages((previous) => [...previous, optimistic]);
    setIsSending(true);
    setSendError(null);

    sendMessage(db, conversationId, viewerId, trimmed).then((result) => {
      setIsSending(false);

      if (result.error !== null) {
        setSendError(result.error);
        setMessages((previous) => previous.filter((m) => m.id !== id));
        return;
      }

      // result.data is never null when error is null -- AsyncResult just
      // cannot say so to the compiler. Falling back to the optimistic row
      // keeps this branch safe without a non-null assertion.
      setMessages((previous) => reconcile(previous, id, result.data ?? optimistic));
    });
  }

  /*
  * Def: uploadMedia
  * Desc: Runs one media send for an optimistic row already in state, and
  * reports progress into localMedia. Unlike text, a failure keeps the bubble
  * and marks it failed -- picking the file again is not as cheap as retyping.
  * On success the localMedia entry moves from the temp id to the real one.
  * Return: nothing.
  */
  function uploadMedia(id: string, asset: MediaAsset) {
    if (viewerId === null) return;

    sendMediaMessage(db, conversationId, viewerId, asset, (progress) =>
      setLocalMedia((previous) =>
        previous[id] === undefined ? previous : { ...previous, [id]: { ...previous[id], progress } },
      ),
    ).then((result) => {
      if (result.error !== null || result.data === null) {
        setLocalMedia((previous) => ({
          ...previous,
          [id]: { asset, status: "failed", progress: 0, error: result.error },
        }));
        return;
      }

      const written = result.data;
      setMessages((previous) => reconcile(previous, id, written));
      setLocalMedia((previous) => {
        const { [id]: _done, ...rest } = previous;
        return { ...rest, [written.id]: { asset, status: "sent", progress: 1, error: null } };
      });
    });
  }

  /*
  * Def: sendMedia
  * Desc: Appends an optimistic media bubble sized from the asset, then
  * uploads it. Waits for viewerId and recipientId, same as send().
  * Return: nothing.
  */
  function sendMedia(asset: MediaAsset) {
    if (viewerId === null || recipientId === null) return;

    const id = tempId();
    const optimistic: Message = {
      id,
      conversation_id: conversationId,
      sender_id: viewerId,
      recipient_id: recipientId,
      body: "",
      media_path: null,
      media_kind: asset.kind,
      media_width: asset.width,
      media_height: asset.height,
      media_duration_ms: asset.durationMs,
      created_at: new Date().toISOString(),
      read_at: null,
      edited_at: null,
      deleted_at: null,
    };

    setMessages((previous) => [...previous, optimistic]);
    setLocalMedia((previous) => ({
      ...previous,
      [id]: { asset, status: "uploading", progress: 0, error: null },
    }));
    uploadMedia(id, asset);
  }

  /*
  * Def: retryMedia
  * Desc: Re-runs a failed send under the same bubble. Ignores anything not
  * currently failed, so a double tap cannot start two uploads.
  * Return: nothing.
  */
  function retryMedia(id: string) {
    const entry = localMedia[id];
    if (entry === undefined || entry.status !== "failed") return;

    setLocalMedia((previous) => ({
      ...previous,
      [id]: { ...entry, status: "uploading", progress: 0, error: null },
    }));
    uploadMedia(id, entry.asset);
  }

  /*
  * Def: discardMedia
  * Desc: Removes a failed media bubble and its local entry.
  * Return: nothing.
  */
  function discardMedia(id: string) {
    setMessages((previous) => previous.filter((m) => m.id !== id));
    setLocalMedia((previous) => {
      const { [id]: _gone, ...rest } = previous;
      return rest;
    });
  }

  function clearSendError() {
    setSendError(null);
  }

  // No useCallback: reactCompiler is enabled and hand-memoising defeats it.
  /*
  * Def: applyChange
  * Desc: Shows an edit or removal at once, then writes it; a refusal puts the
  * original message back. The realtime UPDATE echo then lands as a no-op.
  * Return: the refusal sentence, or null.
  */
  async function applyChange(
    messageId: string,
    change: Partial<Message>,
    write: () => Promise<{ error: string | null }>,
  ): Promise<string | null> {
    const original = messages.find((m) => m.id === messageId);
    if (original === undefined) return null;

    setMessages((previous) => previous.map((m) => (m.id === messageId ? { ...m, ...change } : m)));

    const result = await write();
    if (result.error !== null) {
      setMessages((previous) => previous.map((m) => (m.id === messageId ? original : m)));
    }
    return result.error;
  }

  function editMessage(messageId: string, body: string): Promise<string | null> {
    const trimmed = body.trim();
    return applyChange(messageId, { body: trimmed, edited_at: new Date().toISOString() }, () =>
      editMessageQuery(db, messageId, trimmed),
    );
  }

  function removeMessage(messageId: string): Promise<string | null> {
    return applyChange(messageId, { body: "", deleted_at: new Date().toISOString() }, () =>
      removeMessageQuery(db, messageId),
    );
  }

  return {
    messages,
    isLoading,
    error,
    send,
    isSending,
    sendError,
    clearSendError,
    sendMedia,
    retryMedia,
    discardMedia,
    localMedia,
    editMessage,
    removeMessage,
  };
}
