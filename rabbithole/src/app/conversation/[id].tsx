/*
 * Date: 2026-12-05
 * Conversation -- one thread: messages, photos/videos, the ⋮ menu, and an
 * "unavailable" state for a thread that is gone. Root-level so the tab bar hides.
 * Opened from (tabs)/messages.tsx and from a message notification.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { ConversationMenu } from "@/components/ConversationMenu";
import { HandoffBanner, HandoffStatus } from "@/components/HandoffBanner";
import { FieldError } from "@/components/FieldError";
import { ListingDetailSheet } from "@/components/ListingDetailSheet";
import { MediaViewer, type ViewerMedia } from "@/components/MediaViewer";
import { MessageActionSheet } from "@/components/MessageActionSheet";
import { RatingCard, RatingSheet } from "@/components/RatingSheet";
import {
  useListingDetail,
  useSignedMediaUrls,
  useThread,
  type AsyncResult,
  type LocalMedia,
} from "@/lib/hooks";
import { confirmAction } from "@/lib/confirm";
import { pickMessageMedia } from "@/lib/media";
import {
  confirmItemHandoff,
  getConversation,
  undoItemHandoff,
  muteConversation,
  reportUser,
  unmuteConversation,
} from "@/lib/queries/conversations";
import { markConversationRead } from "@/lib/queries/messages";
import { getMySaleRating, submitSaleRating } from "@/lib/queries/reviews";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/verification";
import {
  canChangeMessage,
  canEditMessage,
  formatDuration,
  groupMessages,
  handoffStage,
  isOwnLiveMessage,
  type MessageGroup,
} from "@/lib/utils";
import type { ConversationSummary, Message, ReportReason } from "@/types";

/** Brand blue, the back arrow's. The viewer's own bubbles, the send button,
 *  the back and options glyphs. */
const BRAND = "#023b8b";
/** On brand. Glyphs and text sitting on BRAND. */
const ON_BRAND = "#FFFFFF";
/** Primary text. */
const TEXT_PRIMARY = "#12161D";
/** Secondary text. The unavailable state's sentence. */
const TEXT_SECONDARY = "#4C5566";
/** Tertiary text. The item name, dividers, "Seen", "Muted". */
const TEXT_TERTIARY = "#6B7688";
/** Card white. Received bubbles and the composer's input, over the gradient. */
const SURFACE_CARD = "#FFFFFF";
/** Input fill. Skeletons and the avatar's initial disc. */
const SURFACE_SUNKEN = "#EFF1F5";
/** Hairline. The composer input's and a removed bubble's outline. */
const HAIRLINE = "#E2E6ED";

/** Header button tap area, matching (auth)/_layout.tsx's own dismiss button. */
const TAP_AREA = { top: 8, bottom: 8, left: 8, right: 8 };

/*
* Def: Conversation
* Desc: The route. Loads the conversation row first and mounts Thread only
* once it exists, so a thread that is gone -- deleted with its listing, or
* hidden by a block -- never fetches its messages or signs its media.
* Return: the loading, unavailable or error state, or the thread.
*/
export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  // Bumped by "Try again". The result is stored with the key it was fetched
  // for, so a retry shows the skeleton without clearing state in the effect.
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    result: AsyncResult<ConversationSummary | null>;
  } | null>(null);
  const key = `${id}:${attempt}`;

  useEffect(() => {
    let active = true;

    getConversation(supabase, id).then((result) => {
      if (active) setLoaded({ key: `${id}:${attempt}`, result });
    });

    return () => {
      active = false;
    };
  }, [id, attempt]);

  const result = loaded?.key === key ? loaded.result : null;

  if (result === null) {
    return (
      <ThreadShell>
        <ThreadSkeleton />
      </ThreadShell>
    );
  }

  if (result.error !== null) {
    return (
      <ThreadShell>
        <View style={styles.state}>
          <FieldError message={result.error} />
          <Button
            label="Try again"
            onPress={() => setAttempt((count) => count + 1)}
            style={styles.stateAction}
          />
        </View>
      </ThreadShell>
    );
  }

  if (result.data === null) {
    return (
      <ThreadShell>
        <View style={styles.state}>
          <Text style={styles.stateTitle}>This conversation is no longer available.</Text>
          <Text style={styles.stateBody}>
            {"It may have been deleted, or you've blocked this person."}
          </Text>
          <Button label="Back to messages" onPress={() => router.back()} style={styles.stateAction} />
        </View>
      </ThreadShell>
    );
  }

  return <Thread conversation={result.data} />;
}

/*
* Def: BackButton
* Desc: The blue back chevron -- the same in the thread's header and in the
* shell the other states use.
* Return: the button.
*/
function BackButton() {
  const router = useRouter();

  return (
    <Pressable
      onPress={() => router.back()}
      accessibilityRole="button"
      accessibilityLabel="Go back"
      hitSlop={TAP_AREA}
      style={styles.back}
    >
      <Ionicons name="chevron-back" size={24} color={styles.backIcon.color} />
    </Pressable>
  );
}

/*
* Def: ThreadShell
* Desc: The header with only the back button, over whatever state is showing,
* so loading, error and unavailable all keep a way out.
* Return: the shell around `children`.
*/
function ThreadShell({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <BackButton />
      </View>
      {children}
    </View>
  );
}

/*
* Def: ThreadSkeleton
* Desc: Bubble-shaped placeholders, alternating sides like a real thread, while
* the conversation row loads.
* Return: the placeholders.
*/
function ThreadSkeleton() {
  return (
    <View
      style={styles.skeleton}
      accessible
      accessibilityLabel="Loading conversation"
      accessibilityState={{ busy: true }}
    >
      {[false, true, false, true].map((isOwn, index) => (
        <View
          key={index}
          style={[styles.skeletonBubble, isOwn ? styles.skeletonBubbleOwn : null]}
        />
      ))}
    </View>
  );
}

/*
* Def: Thread
* Desc: The thread itself, for a conversation known to exist. Reads and sends
* through useThread, marks the thread read on mount, and owns the ⋮ menu's
* actions and attachments: picking, signing for display, and the viewer.
* Return: the thread screen.
*/
function Thread({ conversation }: { conversation: ConversationSummary }) {
  const id = conversation.id;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useSession();
  const viewerId = session?.user.id ?? null;

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(conversation.is_muted);
  const [isReporting, setIsReporting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  // Set to the conversation's listing_id to open the card, null to close it.
  const [detailListingId, setDetailListingId] = useState<string | null>(null);
  const detail = useListingDetail(detailListingId);

  const [viewerMedia, setViewerMedia] = useState<ViewerMedia | null>(null);
  const [isPicking, setIsPicking] = useState(false);

  // The viewer's stars for this sale: undefined until known, null while unrated.
  const [myRating, setMyRating] = useState<number | null | undefined>(undefined);
  const [isRatingOpen, setIsRatingOpen] = useState(false);
  // The popup opens on its own once per visit; after that, the card reopens it.
  const hasPromptedRating = useRef(false);

  // The handoff fields, seeded from the row and stamped locally on confirm --
  // the row itself isn't refetched (conversations isn't on Realtime).
  const [handoff, setHandoff] = useState({
    seller_sold_at: conversation.seller_sold_at,
    buyer_received_at: conversation.buyer_received_at,
    listing_status: conversation.listing_status,
  });
  const [isConfirming, setIsConfirming] = useState(false);
  // "Not yet". Local, so reopening the thread asks again.
  const [isBannerHidden, setIsBannerHidden] = useState(false);

  // The long-press sheet's target. Edit/expiry are decided when it opens --
  // Date.now() belongs in an event, not in render.
  const [action, setAction] = useState<{
    message: Message;
    canEdit: boolean;
    isExpired: boolean;
  } | null>(null);
  const [isRemovingMessage, setIsRemovingMessage] = useState(false);
  // The message the composer is editing, or null when composing.
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);

  useEffect(() => {
    markConversationRead(supabase, id);
  }, [id]);

  const thread = useThread(supabase, id, viewerId, conversation.other_party.id);
  const groups = groupMessages(thread.messages);

  const lastOwnMessage = [...thread.messages].reverse().find((m) => m.sender_id === viewerId);
  const isSeen = lastOwnMessage !== undefined && lastOwnMessage.read_at !== null;

  const listRef = useRef<FlatList<MessageGroup>>(null);

  // The sender's own media shows from the local file, so only the rest is
  // signed.
  const signed = useSignedMediaUrls(
    thread.messages
      .filter(
        (m) => m.media_path !== null && m.deleted_at === null && thread.localMedia[m.id] === undefined,
      )
      .map((m) => m.media_path as string),
  );

  /*
  * Def: mediaFor
  * Desc: What a media bubble shows: the local file and upload state when this
  * session sent it, otherwise the signed URL once it has arrived, or a
  * failed load.
  * Return: the bubble's media, or null for a text message.
  */
  function mediaFor(message: Message): BubbleMedia | null {
    if (message.media_kind === null || message.deleted_at !== null) return null;

    const local = thread.localMedia[message.id];
    if (local !== undefined) {
      return { kind: message.media_kind, uri: local.asset.uri, local, loadFailed: false };
    }

    const path = message.media_path;
    const loadFailed = path !== null && signed.failed[path] === true;
    const uri = path !== null && !loadFailed ? (signed.urls[path] ?? null) : null;
    return { kind: message.media_kind, uri, local: null, loadFailed };
  }

  /*
  * Def: longPressFor
  * Desc: The long-press handler for a bubble, or undefined where the sheet
  * doesn't apply: someone else's message, a removed one, or media still
  * uploading or failed (the tile's own retry prompt owns that).
  * Return: the handler, or undefined.
  */
  function longPressFor(message: Message): ((message: Message) => void) | undefined {
    if (!isOwnLiveMessage(message, viewerId)) return undefined;
    const local = thread.localMedia[message.id];
    if (local !== undefined && local.status !== "sent") return undefined;

    return (target) => {
      const now = Date.now();
      setAction({
        message: target,
        canEdit: canEditMessage(target, viewerId, now),
        isExpired: !canChangeMessage(target, viewerId, now),
      });
    };
  }

  /*
  * Def: handleRemoveMessage
  * Desc: Removes the sheet's message; the bubble turns into "Message removed"
  * at once and reverts if the server refuses.
  * Return: nothing.
  */
  async function handleRemoveMessage() {
    if (action === null) return;

    setIsRemovingMessage(true);
    const error = await thread.removeMessage(action.message.id);
    setIsRemovingMessage(false);
    setAction(null);

    if (error !== null) Alert.alert("Couldn't remove that message", error);
  }

  /*
  * Def: handleSubmitEdit
  * Desc: Sends the composer's text as the edit. An unchanged text just leaves
  * edit mode -- an "Edited" label on an identical message would mislead.
  * Return: nothing.
  */
  async function handleSubmitEdit(body: string) {
    if (editing === null) return;
    const target = editing;
    setEditing(null);
    if (body.trim() === target.body.trim()) return;

    const error = await thread.editMessage(target.id, body);
    if (error !== null) Alert.alert("Couldn't edit that message", error);
  }

  /*
  * Def: handleAttach
  * Desc: Picks one photo or video and sends it. A refusal (too long, too big,
  * unreadable) is an Alert: it is about the file just picked, not the chat.
  * Return: nothing.
  */
  async function handleAttach() {
    if (isPicking) return;

    setIsPicking(true);
    const result = await pickMessageMedia();
    setIsPicking(false);

    if (result.error !== null) {
      Alert.alert("Couldn't add that", result.error);
      return;
    }
    if (result.data !== null) thread.sendMedia(result.data);
  }

  /*
  * Def: handleMediaPress
  * Desc: A failed send offers retry or remove, a failed load re-signs, and
  * any other opens the viewer once there is something to show.
  * Return: nothing.
  */
  function handleMediaPress(message: Message, media: BubbleMedia) {
    if (media.loadFailed && message.media_path !== null) {
      signed.retry(message.media_path);
      return;
    }
    if (media.local?.status === "failed") {
      Alert.alert("Not sent", media.local.error ?? "That didn't send.", [
        { text: "Remove", style: "destructive", onPress: () => thread.discardMedia(message.id) },
        { text: "Retry", onPress: () => thread.retryMedia(message.id) },
      ]);
      return;
    }
    if (media.uri !== null) {
      setViewerMedia({ kind: media.kind, uri: media.uri, cacheKey: message.media_path ?? undefined });
    }
  }

  const otherAvatarUrl = publicUrl(supabase, BUCKETS.avatars, conversation.other_party.avatar_path);
  const otherInitial = conversation.other_party.username.trim().charAt(0).toUpperCase();

  const isSeller = conversation.seller_id === viewerId;
  // The server's stamp covers history older than the loaded page; the loaded
  // messages cover a reply sent since the row was read.
  const bothMessaged =
    conversation.both_messaged_at !== null ||
    (thread.messages.some((m) => m.sender_id === viewerId) &&
      thread.messages.some((m) => m.sender_id !== viewerId));
  const stage = handoffStage(
    { ...handoff, closed_at: conversation.closed_at, both_messaged: bothMessaged },
    isSeller,
  );
  // The banner and the menu item both offer "yes" only while it's the viewer's turn.
  const canConfirm = stage === "ask" || stage === "theyConfirmed";
  const isSaleDone = stage === "done";

  // Once the sale is done -- on open, or the moment this viewer completes it --
  // look up whether they've rated, and prompt the first time they haven't.
  useEffect(() => {
    if (!isSaleDone || viewerId === null) return;

    let active = true;
    getMySaleRating(supabase, id, viewerId).then((result) => {
      if (!active || result.error !== null) return;
      setMyRating(result.data);
      if (result.data === null && !hasPromptedRating.current) {
        hasPromptedRating.current = true;
        setIsRatingOpen(true);
      }
    });

    return () => {
      active = false;
    };
  }, [isSaleDone, id, viewerId]);

  /*
  * Def: handleSubmitRating
  * Desc: Sends the sheet's stars; on success the card turns into the rating.
  * Return: a failure sentence for the sheet, or null.
  */
  async function handleSubmitRating(rating: number): Promise<string | null> {
    const result = await submitSaleRating(supabase, id, rating);
    if (result.error !== null) return result.error;
    setMyRating(rating);
    return null;
  }

  /*
  * Def: handleSeeDetails
  * Desc: Opens the listing card for the item this thread is about, by the
  * listing_id the conversation row already carries.
  * Return: nothing.
  */
  function handleSeeDetails() {
    setIsMenuOpen(false);
    setDetailListingId(conversation.listing_id);
  }

  /*
  * Def: handleSeeProfile
  * Desc: Pushes the other party's public profile.
  * Return: nothing.
  */
  function handleSeeProfile() {
    setIsMenuOpen(false);
    router.push({ pathname: "/user/[id]", params: { id: conversation.other_party.id } });
  }

  /*
  * Def: handleToggleMute
  * Desc: Flips the label at once and reverts if the write fails -- a mute
  * that waits on a round trip reads as a dead button.
  * Return: nothing.
  */
  async function handleToggleMute() {
    setIsMenuOpen(false);
    if (viewerId === null) return;

    const next = !isMuted;
    setIsMuted(next);

    const result = next
      ? await muteConversation(supabase, id, viewerId)
      : await unmuteConversation(supabase, id, viewerId);

    if (result.error !== null) {
      setIsMuted(!next);
      Alert.alert("Couldn't update this chat", result.error);
    }
  }

  /*
  * Def: handleConfirmHandoff
  * Desc: Asks first -- a confirmation can't be undone -- then records it.
  * Shared by the banner's Yes and the menu's Mark as sold / received.
  * Return: nothing.
  */
  function handleConfirmHandoff() {
    setIsMenuOpen(false);
    const other = conversation.other_party.username;

    confirmAction({
      title: isSeller ? "Mark this item sold?" : "Mark this item received?",
      message: `The listing is marked sold once ${other} confirms too. Until then you can undo this from the ⋮ menu.`,
      confirmLabel: "Confirm",
      onConfirm: () => void submitHandoff(),
    });
  }

  /*
  * Def: handleUndoHandoff
  * Desc: Takes back the viewer's sold/received after a confirm alert, while
  * the other side still hasn't confirmed; clears the local stamp on success.
  * Return: nothing.
  */
  function handleUndoHandoff() {
    setIsMenuOpen(false);

    confirmAction({
      title: isSeller ? "Undo marking this sold?" : "Undo marking this received?",
      message: `${conversation.other_party.username} will no longer see that you confirmed.`,
      confirmLabel: "Undo",
      destructive: true,
      onConfirm: async () => {
        const result = await undoItemHandoff(supabase, id);
        if (result.error !== null) {
          Alert.alert("Couldn't undo", result.error);
          return;
        }
        setHandoff((previous) =>
          isSeller
            ? { ...previous, seller_sold_at: null }
            : { ...previous, buyer_received_at: null },
        );
        // The question comes back, so let the pills show again.
        setIsBannerHidden(false);
      },
    });
  }

  /*
  * Def: submitHandoff
  * Desc: Calls confirm_item_handoff and stamps the viewer's side locally on
  * success; with both sides in, the listing is now sold.
  * Return: nothing.
  */
  async function submitHandoff() {
    setIsConfirming(true);
    const result = await confirmItemHandoff(supabase, id);
    setIsConfirming(false);

    if (result.error !== null) {
      Alert.alert("Couldn't confirm", result.error);
      return;
    }

    const now = new Date().toISOString();
    setHandoff((previous) => {
      const next = isSeller
        ? { ...previous, seller_sold_at: previous.seller_sold_at ?? now }
        : { ...previous, buyer_received_at: previous.buyer_received_at ?? now };
      const isComplete = next.seller_sold_at !== null && next.buyer_received_at !== null;
      return isComplete ? { ...next, listing_status: "sold" as const } : next;
    });
  }

  /*
  * Def: handleReport
  * Desc: Reports and blocks the other party, then leaves the thread. The
  * inbox refetches on focus and conversation_summaries no longer returns
  * this thread, so it is gone when the viewer lands there.
  * Return: nothing.
  */
  async function handleReport(reason: ReportReason) {
    setIsReporting(true);
    setReportError(null);
    const result = await reportUser(supabase, conversation.other_party.id, reason);
    setIsReporting(false);

    if (result.error !== null) {
      setReportError(result.error);
      return;
    }

    setIsMenuOpen(false);
    router.back();
  }

  return (
    // "padding" on both platforms, not just iOS: SDK 58's edge-to-edge
    // default means Android no longer auto-resizes the window for the
    // keyboard, so a view with no `behavior` at all stays under it.
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <BackButton />

        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.headerUsername}>
            {conversation.other_party.username}
          </Text>
          <Text numberOfLines={1} style={styles.headerListing}>
            {conversation.listing_title}
            {isMuted ? " · Muted" : ""}
          </Text>
        </View>

        <Pressable
          onPress={() => setIsMenuOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Conversation options"
          hitSlop={TAP_AREA}
          style={styles.options}
        >
          <Ionicons name="ellipsis-vertical" size={22} color={styles.optionsIcon.color} />
        </Pressable>
      </View>

      <HandoffStatus
        stage={stage}
        isSeller={isSeller}
        otherUsername={conversation.other_party.username}
      />

      {thread.error !== null ? (
        <View style={styles.errorBanner}>
          <FieldError message={thread.error} />
        </View>
      ) : null}

      <FlatList
        ref={listRef}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        data={groups}
        keyExtractor={(group) => group.message.id}
        renderItem={({ item }) => (
          <Bubble
            group={item}
            isOwn={item.message.sender_id === viewerId}
            isSeen={isSeen && item.message.id === lastOwnMessage?.id}
            avatarUrl={otherAvatarUrl}
            initial={otherInitial}
            media={mediaFor(item.message)}
            onMediaPress={handleMediaPress}
            onMediaLoadError={(message) => {
              if (message.media_path !== null) signed.markFailed(message.media_path);
            }}
            onLongPress={longPressFor(item.message)}
          />
        )}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
      />

      {canConfirm && !isBannerHidden ? (
        <HandoffBanner
          isSeller={isSeller}
          onConfirm={handleConfirmHandoff}
          onDismiss={() => setIsBannerHidden(true)}
          isConfirming={isConfirming}
        />
      ) : null}

      {isSaleDone && myRating !== undefined ? (
        <RatingCard
          otherUsername={conversation.other_party.username}
          rating={myRating}
          onPress={() => setIsRatingOpen(true)}
        />
      ) : null}

      <Composer
        // Remounts into and out of edit mode, so the text starts from the
        // message being edited rather than whatever was half-typed.
        key={editing?.id ?? "compose"}
        editingBody={editing?.body ?? null}
        onCancelEdit={() => setEditing(null)}
        onSend={editing !== null ? handleSubmitEdit : thread.send}
        isSending={thread.isSending}
        error={thread.sendError}
        onClearError={thread.clearSendError}
        bottomInset={insets.bottom}
        onAttach={handleAttach}
        isPicking={isPicking}
      />

      <ConversationMenu
        visible={isMenuOpen}
        otherUsername={conversation.other_party.username}
        isMuted={isMuted}
        isSeller={isSeller}
        onSeeDetails={handleSeeDetails}
        onSeeProfile={handleSeeProfile}
        onToggleMute={handleToggleMute}
        onMarkSold={canConfirm ? handleConfirmHandoff : undefined}
        onUndoHandoff={stage === "waiting" ? handleUndoHandoff : undefined}
        onReport={handleReport}
        isReporting={isReporting}
        reportError={reportError}
        onDismiss={() => {
          setIsMenuOpen(false);
          setReportError(null);
        }}
      />

      <ListingDetailSheet
        listingId={detailListingId}
        detail={detail?.data ?? null}
        isLoading={detailListingId !== null && detail === null}
        error={detail?.error ?? null}
        imageUrls={(detail?.data?.images ?? [])
          .map((image) => publicUrl(supabase, BUCKETS.listingImages, image.storage_path))
          .filter((url): url is string => url !== null)}
        sellerAvatarUrl={publicUrl(supabase, BUCKETS.avatars, detail?.data?.seller.avatar_path ?? null)}
        viewerId={viewerId}
        onDismiss={() => setDetailListingId(null)}
        onSeeSeller={() => {
          // Close the card first: its Modal paints above pushed screens.
          const sellerId = detail?.data?.seller.id;
          setDetailListingId(null);
          if (sellerId === undefined) return;
          if (sellerId === viewerId) router.push("/profile");
          else router.push({ pathname: "/user/[id]", params: { id: sellerId } });
        }}
      />

      <RatingSheet
        visible={isRatingOpen}
        otherUsername={conversation.other_party.username}
        onSubmit={handleSubmitRating}
        onDismiss={() => setIsRatingOpen(false)}
      />

      <MediaViewer media={viewerMedia} onDismiss={() => setViewerMedia(null)} />

      <MessageActionSheet
        visible={action !== null}
        canEdit={action?.canEdit ?? false}
        isExpired={action?.isExpired ?? false}
        onEdit={() => {
          if (action !== null) setEditing({ id: action.message.id, body: action.message.body });
          setAction(null);
        }}
        onRemove={handleRemoveMessage}
        onDismiss={() => setAction(null)}
        isRemoving={isRemovingMessage}
      />
    </KeyboardAvoidingView>
  );
}

/** What {@link Bubble} needs to render one message. */
interface BubbleProps {
  group: MessageGroup;
  isOwn: boolean;
  /** Whether "Seen" renders beneath this bubble -- only the viewer's single
   *  most recent outgoing message ever carries it. */
  isSeen: boolean;
  /** The other party's avatar, already resolved. `null` falls back to `initial`. */
  avatarUrl: string | null;
  initial: string;
  /** Null for a text message. */
  media: BubbleMedia | null;
  onMediaPress: (message: Message, media: BubbleMedia) => void;
  onMediaLoadError: (message: Message) => void;
  /** Opens the edit/remove sheet. Undefined for messages it doesn't apply to. */
  onLongPress?: (message: Message) => void;
}

/** What a media bubble renders. A view model -- camelCase, never a row. */
interface BubbleMedia {
  kind: "image" | "video";
  /** Local file or signed URL; null while the URL is still being signed. */
  uri: string | null;
  /** Set only for media this session sent. */
  local: LocalMedia | null;
  /** The URL wouldn't sign or wouldn't load; the tile offers a retry. */
  loadFailed: boolean;
}

/** Media bubble width; the height follows the stored aspect ratio. */
const MEDIA_WIDTH = 220;
/** Clamp so a panorama or a tall screenshot stays a sensible tile. */
const MEDIA_MIN_HEIGHT = 120;
const MEDIA_MAX_HEIGHT = 300;

/*
* Def: Bubble
* Desc: One message: sent is brand-blue and right-aligned, received is white
* and left-aligned -- the same two surfaces design-rules.md already names,
* not new tokens. Every bubble stays a full pill (`borderRadius: 20` on all
* corners); grouping only affects spacing (group.isGroupStart) and dividers,
* not shape. A received message carries the sender's avatar on the last
* bubble of its cluster and an equal-width spacer on the rest, so a cluster's
* bubbles share one left edge. Media renders as a tile in place of the text
* bubble. Local to this screen -- one caller.
* Return: the divider (if any), then the bubble.
*/
function Bubble({
  group,
  isOwn,
  isSeen,
  avatarUrl,
  initial,
  media,
  onMediaPress,
  onMediaLoadError,
  onLongPress,
}: BubbleProps) {
  const { message, isGroupStart, isGroupEnd } = group;
  const isRemoved = message.deleted_at !== null;
  const isEdited = message.edited_at !== null && !isRemoved;
  const meta = [isEdited ? "Edited" : null, isSeen ? "Seen" : null].filter(Boolean).join(" · ");

  return (
    <View>
      {group.dividerLabel !== null ? (
        <Text style={styles.divider}>{group.dividerLabel}</Text>
      ) : null}

      <View
        style={[
          styles.bubbleRow,
          isOwn ? styles.bubbleRowOwn : styles.bubbleRowOther,
          isGroupStart ? styles.bubbleRowGroupStart : null,
        ]}
      >
        {!isOwn ? (
          isGroupEnd ? (
            <View style={styles.bubbleAvatar}>
              {avatarUrl !== null ? (
                <Image
                  source={{ uri: avatarUrl }}
                  style={styles.bubbleAvatarImage}
                  contentFit="cover"
                  accessible={false}
                />
              ) : (
                <Text style={styles.bubbleAvatarInitial}>{initial}</Text>
              )}
            </View>
          ) : (
            <View style={styles.bubbleAvatarSpacer} />
          )
        ) : null}

        {isRemoved ? (
          <View style={[styles.bubble, styles.bubbleRemoved]}>
            <Text style={styles.bubbleTextRemoved}>Message removed</Text>
          </View>
        ) : null}

        {!isRemoved && media !== null ? (
          <MediaTile
            message={message}
            media={media}
            onPress={onMediaPress}
            onLoadError={onMediaLoadError}
            onLongPress={onLongPress}
          />
        ) : null}

        {!isRemoved && message.body.trim().length > 0 ? (
          <Pressable
            onLongPress={onLongPress !== undefined ? () => onLongPress(message) : undefined}
            disabled={onLongPress === undefined}
            accessibilityHint={onLongPress !== undefined ? "Double tap and hold for options" : undefined}
            style={[styles.bubble, isOwn ? styles.bubbleOwn : styles.bubbleOther]}
          >
            <Text style={isOwn ? styles.bubbleTextOwn : styles.bubbleTextOther}>
              {message.body}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {meta !== "" ? (
        <Text style={[styles.seen, isOwn ? null : styles.metaOther]}>{meta}</Text>
      ) : null}
    </View>
  );
}

/*
* Def: MediaTile
* Desc: A photo or video at its own aspect ratio, sized from the stored
* dimensions so the box is reserved before anything loads. A video shows a
* play glyph and its length rather than a poster frame -- one would need a
* native player per bubble just to grab it. Uploading dims the tile with a
* spinner and percentage; failed shows a retry prompt.
* Return: the tappable tile.
*/
function MediaTile({
  message,
  media,
  onPress,
  onLoadError,
  onLongPress,
}: {
  message: Message;
  media: BubbleMedia;
  onPress: (message: Message, media: BubbleMedia) => void;
  onLoadError: (message: Message) => void;
  onLongPress?: (message: Message) => void;
}) {
  const ratio =
    message.media_width !== null && message.media_height !== null && message.media_width > 0
      ? message.media_height / message.media_width
      : 1;
  const height = Math.min(MEDIA_MAX_HEIGHT, Math.max(MEDIA_MIN_HEIGHT, MEDIA_WIDTH * ratio));

  const status = media.loadFailed ? "loadFailed" : (media.local?.status ?? "sent");
  const kindLabel = media.kind === "video" ? "Video" : "Photo";
  const label =
    status === "uploading"
      ? `${kindLabel}, sending`
      : status === "failed"
        ? `${kindLabel}, not sent. Double tap for options`
        : status === "loadFailed"
          ? `${kindLabel}, couldn't load. Double tap to retry`
          : kindLabel;

  return (
    <Pressable
      onPress={() => onPress(message, media)}
      onLongPress={onLongPress !== undefined ? () => onLongPress(message) : undefined}
      accessibilityRole={media.kind === "image" ? "imagebutton" : "button"}
      accessibilityLabel={label}
      accessibilityState={{ busy: status === "uploading" }}
      // Inline: the height is computed from this message's dimensions.
      style={[styles.mediaTile, { height }]}
    >
      {media.kind === "image" && media.uri !== null ? (
        <Image
          source={{ uri: media.uri, cacheKey: message.media_path ?? undefined }}
          onError={() => onLoadError(message)}
          style={styles.mediaImage}
          contentFit="cover"
          accessible={false}
        />
      ) : null}

      {media.kind === "video" ? (
        <View style={styles.videoTile}>
          <Ionicons name="play-circle" size={48} color={styles.videoGlyph.color} />
          {message.media_duration_ms !== null ? (
            <Text style={styles.videoDuration}>{formatDuration(message.media_duration_ms)}</Text>
          ) : null}
        </View>
      ) : null}

      {status === "uploading" ? (
        <View style={styles.mediaOverlay}>
          <ActivityIndicator color={styles.mediaOverlayText.color} />
          <Text style={styles.mediaOverlayText}>
            {Math.round((media.local?.progress ?? 0) * 100)}%
          </Text>
        </View>
      ) : null}

      {status === "failed" ? (
        <View style={styles.mediaOverlay}>
          <Ionicons name="alert-circle" size={28} color={styles.mediaOverlayText.color} />
          <Text style={styles.mediaOverlayText}>Not sent · Tap for options</Text>
        </View>
      ) : null}

      {status === "loadFailed" ? (
        <View style={styles.mediaOverlay}>
          <Ionicons name="refresh" size={28} color={styles.mediaOverlayText.color} />
          <Text style={styles.mediaOverlayText}>{"Couldn't load · Tap to retry"}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** What {@link Composer} needs from the thread screen. */
interface ComposerProps {
  /** The text of the message being edited, or null when composing. */
  editingBody: string | null;
  onCancelEdit: () => void;
  onSend: (body: string) => void;
  isSending: boolean;
  error: string | null;
  onClearError: () => void;
  bottomInset: number;
  /** Opens the photo/video picker. */
  onAttach: () => void;
  /** True while the picker is open or a photo is being re-encoded. */
  isPicking: boolean;
}

/*
* Def: Composer
* Desc: A growing pill, matching Field's own geometry. The send glyph only
* mounts once there is text, sitting inside the pill and pinned to its
* bottom edge as wrapped text stacks above it. Also owns the keyboard-visible
* toggle that drops the composer's safe-area padding while the keyboard is
* open -- scoped here, not the screen, so a show/hide doesn't re-render the
* header/list above it. The attach button sits outside the pill, to its
* right. Local to this screen, same reasoning as Bubble.
* Return: the input bar.
*/
function Composer({
  editingBody,
  onCancelEdit,
  onSend,
  isSending,
  error,
  onClearError,
  bottomInset,
  onAttach,
  isPicking,
}: ComposerProps) {
  const [body, setBody] = useState(editingBody ?? "");
  const isEditing = editingBody !== null;
  const hasText = body.trim().length > 0;

  // insets.bottom clears the home indicator at rest, but KeyboardAvoidingView
  // has already shifted the whole screen up once the keyboard is open -- at
  // that point the indicator's safe area is no longer what's below the
  // composer, and keeping the inset just leaves a dead gap above the keyboard.
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSubscription = Keyboard.addListener("keyboardDidShow", () =>
      setIsKeyboardVisible(true),
    );
    const hideSubscription = Keyboard.addListener("keyboardDidHide", () =>
      setIsKeyboardVisible(false),
    );

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  function handleSend() {
    if (!hasText || isSending) return;
    onSend(body);
    setBody("");
  }

  return (
    <View
      style={[
        styles.composerWrap,
        { paddingBottom: (isKeyboardVisible ? 0 : bottomInset) + 12 },
      ]}
    >
      {error !== null ? (
        <Pressable onPress={onClearError} style={styles.composerError}>
          <FieldError message={error} />
        </Pressable>
      ) : null}

      {isEditing ? (
        <View style={styles.editingBar}>
          <Ionicons name="create-outline" size={16} color={styles.editingLabel.color} />
          <Text style={styles.editingLabel}>Editing message</Text>
          <Pressable
            onPress={onCancelEdit}
            accessibilityRole="button"
            accessibilityLabel="Cancel editing"
            hitSlop={TAP_AREA}
            style={styles.editingCancel}
          >
            <Ionicons name="close" size={18} color={styles.editingLabel.color} />
          </Pressable>
        </View>
      ) : null}

      <View style={styles.composerRow}>
        <View style={styles.composerPill}>
          <TextInput
            value={body}
            onChangeText={setBody}
            autoFocus={isEditing}
            placeholder="Send a message"
            placeholderTextColor={styles.composerPlaceholder.color}
            multiline
            // Without this, react-native-web's multiline TextInput falls back
            // to the HTML <textarea> default of two rows even for one line of
            // text -- real dead space no flexbox alignment can center away,
            // since the textarea's own box already fills the available height.
            numberOfLines={1}
            style={styles.composerInput}
          />

          {hasText ? (
            <Pressable
              onPress={handleSend}
              disabled={isSending}
              accessibilityRole="button"
              accessibilityLabel={isEditing ? "Save edit" : "Send"}
              accessibilityState={{ disabled: isSending }}
              style={styles.sendButton}
            >
              <Ionicons
                name={isEditing ? "checkmark" : "send"}
                size={isEditing ? 20 : 16}
                color={styles.sendIcon.color}
              />
            </Pressable>
          ) : null}
        </View>

        {/* An edit is text only. */}
        {!isEditing ? (
          <Pressable
            onPress={onAttach}
            disabled={isPicking}
            accessibilityRole="button"
            accessibilityLabel="Send a photo"
            accessibilityState={{ busy: isPicking }}
            style={styles.attachButton}
          >
            {isPicking ? (
              <ActivityIndicator color={styles.attachIcon.color} />
            ) : (
              <Ionicons name="images-outline" size={22} color={styles.attachIcon.color} />
            )}
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Transparent: the navigator theme paints the page white.
  },
  state: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 8,
  },
  stateTitle: {
    textAlign: "center",
    fontSize: 17,
    lineHeight: 22,
    // The VIU logo's serif. Each weight is its own family, so no fontWeight.
    fontFamily: "BodoniModa_600SemiBold",
    color: TEXT_PRIMARY,
  },
  stateBody: {
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  stateAction: {
    marginTop: 16,
  },
  skeleton: {
    padding: 16,
    gap: 12,
  },
  skeletonBubble: {
    width: "55%",
    height: 40,
    borderRadius: 20,
    backgroundColor: SURFACE_SUNKEN,
  },
  skeletonBubbleOwn: {
    alignSelf: "flex-end",
    width: "40%",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
    // Transparent and unruled: the header sits on the same white as the
    // thread, at the same size it always had.
  },
  back: {
    width: 44,
    height: 44,
    // Flush with the page gutter, as ScreenHeader's -- the glyph is the edge.
    marginLeft: -10,
    alignItems: "center",
    justifyContent: "center",
  },
  backIcon: {
    // Brand, selected -- the same blue as a selected tab, on every back button.
    color: BRAND,
  },
  headerText: {
    flex: 1,
  },
  headerUsername: {
    fontSize: 17,
    lineHeight: 22,
    // The VIU logo's serif. Each weight is its own family, so no fontWeight.
    fontFamily: "BodoniModa_600SemiBold",
    color: TEXT_PRIMARY,
  },
  headerListing: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  options: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    // Optically flush with the header's right gutter, as the old back chevron
    // was with its left.
    marginRight: -12,
  },
  optionsIcon: {
    // Brand, selected -- the same blue as the back chevron and a selected tab.
    color: BRAND,
  },
  errorBanner: {
    paddingTop: 8,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
  },
  divider: {
    textAlign: "center",
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
    marginTop: 16,
    marginBottom: 8,
  },
  bubbleRow: {
    flexDirection: "row",
    // The avatar sits level with the cluster's last bubble's bottom edge.
    alignItems: "flex-end",
    gap: 8,
    // The tight spacing within a cluster; a group start gets the wider gap
    // below instead.
    marginTop: 2,
  },
  bubbleRowOwn: {
    justifyContent: "flex-end",
  },
  bubbleRowOther: {
    justifyContent: "flex-start",
  },
  bubbleRowGroupStart: {
    marginTop: 12,
  },
  bubbleAvatar: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: SURFACE_SUNKEN,
  },
  bubbleAvatarImage: {
    width: "100%",
    height: "100%",
  },
  bubbleAvatarInitial: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  bubbleAvatarSpacer: {
    width: 28,
  },
  bubble: {
    maxWidth: "78%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
  },
  bubbleOwn: {
    backgroundColor: BRAND,
  },
  bubbleOther: {
    // Card white over the gradient; its grey middle would swallow a grey bubble.
    backgroundColor: SURFACE_CARD,
  },
  bubbleTextOwn: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: ON_BRAND,
  },
  bubbleTextOther: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_PRIMARY,
  },
  bubbleRemoved: {
    borderWidth: 1,
    borderColor: HAIRLINE,
  },
  bubbleTextRemoved: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: "Figtree_400Regular_Italic",
    color: TEXT_TERTIARY,
  },
  metaOther: {
    textAlign: "left",
    // Past the 28pt avatar column and its 8pt gap, under the bubble.
    marginLeft: 36,
  },
  editingBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  editingLabel: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_500Medium",
    color: TEXT_TERTIARY,
  },
  editingCancel: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  seen: {
    textAlign: "right",
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
    marginTop: 4,
  },
  composerWrap: {
    // The design reference's 12pt edge inset; no band or rule -- the composer
    // sits on the page, under the handoff pills when they show.
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  composerError: {
    marginBottom: 4,
  },
  composerRow: {
    flexDirection: "row",
    // The attach button stays at the bottom as the pill grows upward.
    alignItems: "flex-end",
    gap: 8,
  },
  attachButton: {
    // The reference's 48pt circle, level with the 48pt input.
    width: 48,
    height: 48,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    // Brand, selected -- the back chevron's blue.
    backgroundColor: BRAND,
  },
  attachIcon: {
    color: ON_BRAND,
  },
  mediaTile: {
    width: MEDIA_WIDTH,
    borderRadius: 14,
    overflow: "hidden",
    // The tile's skeleton until the image arrives.
    backgroundColor: SURFACE_SUNKEN,
  },
  mediaImage: {
    width: "100%",
    height: "100%",
  },
  videoTile: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    // Primary text as a surface: a dark tile reads as "video" at a glance.
    backgroundColor: TEXT_PRIMARY,
  },
  videoGlyph: {
    color: ON_BRAND,
  },
  videoDuration: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Figtree_600SemiBold",
    color: ON_BRAND,
  },
  mediaOverlay: {
    // absoluteFillObject is gone in RN 0.88; spelled out instead.
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: "rgba(18, 22, 29, 0.55)",
  },
  mediaOverlayText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_600SemiBold",
    color: ON_BRAND,
  },
  composerPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    // The design reference: a white, outlined pill, 48pt at rest.
    minHeight: 48,
    maxHeight: 112,
    paddingLeft: 20,
    // Less than the left side -- the button should sit close to the pill's
    // own edge, not centered in the same 16pt gutter the text gets.
    paddingRight: 6,
    // 4 + 38pt send button + 4 = 46, inside the 1pt border on each side.
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: HAIRLINE,
    // White over the gradient, so typed text never sits on the blue.
    backgroundColor: SURFACE_CARD,
  },
  composerInput: {
    flex: 1,
    // Stretches to the pill's full content band (38pt at rest, matching the
    // send button) instead of sizing to its own one-line content and then
    // being repositioned within it -- repositioning a view after sizing it
    // (what `alignSelf: "center"` was doing) is what desynced its layout
    // bounds from where native iOS expects touches to land for cursor and
    // selection placement. Stretching keeps the view's real bounds honest.
    alignSelf: "stretch",
    // iOS top-aligns multiline text natively; Android centers it unless
    // told otherwise. Matches Field.tsx's own cross-platform reasoning:
    // pick one behavior and state it, rather than let platforms disagree.
    textAlignVertical: "top",
    fontSize: 17,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    paddingTop: 8,
    paddingBottom: 0,
    paddingHorizontal: 0,
    includeFontPadding: false,
    color: TEXT_PRIMARY,
  },
  composerPlaceholder: {
    // Placeholder grey.
    color: "#9AA4B4",
  },
  sendButton: {
    width: 38,
    height: 38,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    // Pins to the bottom of a tall, multi-line pill rather than drifting
    // to its vertical center.
    alignSelf: "flex-end",
    // Brand, links. Always this -- the button only exists once there's
    // text, so there's no disabled/muted state left to render.
    backgroundColor: BRAND,
  },
  sendIcon: {
    color: ON_BRAND,
  },
});
