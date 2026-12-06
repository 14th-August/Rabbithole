/*
 * Date: 2026-11-15
 * Conversation -- one thread: the other party's messages, sending, and
 * mark-as-read. A root-level route, sibling of (tabs), not nested inside it
 * -- src/app/_layout.tsx declares it beside profile.tsx for the same reason:
 * nesting under (tabs) would leave the tab bar visible during a chat thread.
 * Opened from a MessageBox row in (tabs)/messages.tsx.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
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

import { ConversationMenu } from "@/components/ConversationMenu";
import { FieldError } from "@/components/FieldError";
import { ListingDetailSheet } from "@/components/ListingDetailSheet";
import { MediaViewer, type ViewerMedia } from "@/components/MediaViewer";
import { useListingDetail, useSignedMediaUrls, useThread, type LocalMedia } from "@/lib/hooks";
import { pickMessageMedia } from "@/lib/media";
import {
  getConversation,
  muteConversation,
  reportUser,
  unmuteConversation,
} from "@/lib/queries/conversations";
import { markConversationRead } from "@/lib/queries/messages";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/verification";
import { formatDuration, groupMessages, type MessageGroup } from "@/lib/utils";
import type { ConversationSummary, Message, ReportReason } from "@/types";

/** Brand blue. The back circle, the viewer's own bubbles, the send button --
 *  the same value as the Create tab's plus. */
const BRAND = "#0165F2";
/** On brand. Glyphs and text sitting on BRAND. */
const ON_BRAND = "#FFFFFF";
/** Primary text. */
const TEXT_PRIMARY = "#12161D";
/** Tertiary text. The item name, dividers, "Seen", "Muted". */
const TEXT_TERTIARY = "#6B7688";
/** Card white. The header, composer and received bubbles -- surfaces over the page. */
const SURFACE_CARD = "#FFFFFF";
/** Input fill. The composer pill and the avatar's initial disc. */
const SURFACE_SUNKEN = "#EFF1F5";
/** Hairline. The header's and composer's rules. */
const HAIRLINE = "#E2E6ED";

/** Header button tap area, matching (auth)/_layout.tsx's own dismiss button. */
const TAP_AREA = { top: 8, bottom: 8, left: 8, right: 8 };

/** The header's height below the safe-area inset: 8 top padding, the 44pt
 *  buttons, 12 bottom padding. Where the dropdown card hangs from. */
const HEADER_HEIGHT = 8 + 44 + 12;

/*
* Def: Conversation
* Desc: Fetches the conversation's header info once, reads/sends through
* useThread, and marks the thread read on mount -- harmless to re-run, since
* mark_conversation_read only ever flips rows still null. Also owns the ⋮
* menu's actions: the listing card by the conversation's own listing_id, the
* other party's profile, mute, and report -- and attachments: picking one,
* signing the thread's media for display, and the full-screen viewer.
* Return: the thread screen.
*/
export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useSession();
  const viewerId = session?.user.id ?? null;

  const [conversation, setConversation] = useState<ConversationSummary | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  // Set to the conversation's listing_id to open the card, null to close it.
  const [detailListingId, setDetailListingId] = useState<string | null>(null);
  const detail = useListingDetail(detailListingId);

  const [viewerMedia, setViewerMedia] = useState<ViewerMedia | null>(null);
  const [isPicking, setIsPicking] = useState(false);

  useEffect(() => {
    let active = true;

    getConversation(supabase, id).then((result) => {
      if (active && result.data !== null) {
        setConversation(result.data);
        setIsMuted(result.data.is_muted);
      }
    });

    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    markConversationRead(supabase, id);
  }, [id]);

  const thread = useThread(supabase, id, viewerId, conversation?.other_party.id ?? null);
  const groups = groupMessages(thread.messages);

  const lastOwnMessage = [...thread.messages].reverse().find((m) => m.sender_id === viewerId);
  const isSeen = lastOwnMessage !== undefined && lastOwnMessage.read_at !== null;

  const listRef = useRef<FlatList<MessageGroup>>(null);

  // The sender's own media shows from the local file, so only the rest is
  // signed.
  const signedUrls = useSignedMediaUrls(
    thread.messages
      .filter((m) => m.media_path !== null && thread.localMedia[m.id] === undefined)
      .map((m) => m.media_path as string),
  );

  /*
  * Def: mediaFor
  * Desc: What a media bubble shows: the local file and upload state when this
  * session sent it, otherwise the signed URL once it has arrived.
  * Return: the bubble's media, or null for a text message.
  */
  function mediaFor(message: Message): BubbleMedia | null {
    if (message.media_kind === null) return null;

    const local = thread.localMedia[message.id];
    if (local !== undefined) {
      return { kind: message.media_kind, uri: local.asset.uri, local };
    }

    const uri = message.media_path !== null ? (signedUrls[message.media_path] ?? null) : null;
    return { kind: message.media_kind, uri, local: null };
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
  * Desc: A failed bubble offers retry or remove; any other opens the viewer
  * once there is something to show.
  * Return: nothing.
  */
  function handleMediaPress(message: Message, media: BubbleMedia) {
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

  const otherAvatarUrl =
    conversation === null
      ? null
      : publicUrl(supabase, BUCKETS.avatars, conversation.other_party.avatar_path);
  const otherInitial = conversation?.other_party.username.trim().charAt(0).toUpperCase() ?? "";

  /*
  * Def: handleSeeDetails
  * Desc: Opens the listing card for the item this thread is about, by the
  * listing_id the conversation row already carries.
  * Return: nothing.
  */
  function handleSeeDetails() {
    setIsMenuOpen(false);
    if (conversation !== null) setDetailListingId(conversation.listing_id);
  }

  /*
  * Def: handleSeeProfile
  * Desc: Pushes the other party's public profile.
  * Return: nothing.
  */
  function handleSeeProfile() {
    setIsMenuOpen(false);
    if (conversation !== null) router.push({ pathname: "/user/[id]", params: { id: conversation.other_party.id } });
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
  * Def: handleMarkSold
  * Desc: A placeholder until the sold/received flow and its edge cases are
  * designed.
  * Return: nothing.
  */
  function handleMarkSold() {
    setIsMenuOpen(false);
    Alert.alert("Coming soon", "Marking an item sold or received isn't available yet.");
  }

  /*
  * Def: handleReport
  * Desc: Reports and blocks the other party, then leaves the thread. The
  * inbox refetches on focus and conversation_summaries no longer returns
  * this thread, so it is gone when the viewer lands there.
  * Return: nothing.
  */
  async function handleReport(reason: ReportReason) {
    if (conversation === null) return;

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
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={TAP_AREA}
          style={styles.back}
        >
          <Ionicons name="chevron-back" size={24} color={styles.backIcon.color} />
        </Pressable>

        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.headerUsername}>
            {conversation?.other_party.username ?? " "}
          </Text>
          <Text numberOfLines={1} style={styles.headerListing}>
            {conversation?.listing_title ?? " "}
            {isMuted ? " · Muted" : ""}
          </Text>
        </View>

        <Pressable
          onPress={() => setIsMenuOpen(true)}
          disabled={conversation === null}
          accessibilityRole="button"
          accessibilityLabel="Conversation options"
          hitSlop={TAP_AREA}
          style={styles.options}
        >
          <Ionicons name="ellipsis-vertical" size={22} color={styles.optionsIcon.color} />
        </Pressable>
      </View>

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
          />
        )}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
      />

      <Composer
        onSend={thread.send}
        isSending={thread.isSending}
        error={thread.sendError}
        onClearError={thread.clearSendError}
        bottomInset={insets.bottom}
        onAttach={handleAttach}
        isPicking={isPicking}
      />

      <ConversationMenu
        visible={isMenuOpen}
        top={insets.top + HEADER_HEIGHT}
        otherUsername={conversation?.other_party.username ?? ""}
        isMuted={isMuted}
        isSeller={conversation !== null && conversation.seller_id === viewerId}
        onSeeDetails={handleSeeDetails}
        onSeeProfile={handleSeeProfile}
        onToggleMute={handleToggleMute}
        onMarkSold={handleMarkSold}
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
        viewerId={viewerId}
        onDismiss={() => setDetailListingId(null)}
      />

      <MediaViewer media={viewerMedia} onDismiss={() => setViewerMedia(null)} />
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
}

/** What a media bubble renders. A view model -- camelCase, never a row. */
interface BubbleMedia {
  kind: "image" | "video";
  /** Local file or signed URL; null while the URL is still being signed. */
  uri: string | null;
  /** Set only for media this session sent. */
  local: LocalMedia | null;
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
}: BubbleProps) {
  const { message, isGroupStart, isGroupEnd } = group;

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

        {media !== null ? (
          <MediaTile message={message} media={media} onPress={onMediaPress} />
        ) : null}

        {message.body.trim().length > 0 ? (
          <View style={[styles.bubble, isOwn ? styles.bubbleOwn : styles.bubbleOther]}>
            <Text style={isOwn ? styles.bubbleTextOwn : styles.bubbleTextOther}>
              {message.body}
            </Text>
          </View>
        ) : null}
      </View>

      {isSeen ? <Text style={styles.seen}>Seen</Text> : null}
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
}: {
  message: Message;
  media: BubbleMedia;
  onPress: (message: Message, media: BubbleMedia) => void;
}) {
  const ratio =
    message.media_width !== null && message.media_height !== null && message.media_width > 0
      ? message.media_height / message.media_width
      : 1;
  const height = Math.min(MEDIA_MAX_HEIGHT, Math.max(MEDIA_MIN_HEIGHT, MEDIA_WIDTH * ratio));

  const status = media.local?.status ?? "sent";
  const kindLabel = media.kind === "video" ? "Video" : "Photo";
  const label =
    status === "uploading" ? `${kindLabel}, sending` : status === "failed" ? `${kindLabel}, not sent. Double tap for options` : kindLabel;

  return (
    <Pressable
      onPress={() => onPress(message, media)}
      accessibilityRole={media.kind === "image" ? "imagebutton" : "button"}
      accessibilityLabel={label}
      accessibilityState={{ busy: status === "uploading" }}
      // Inline: the height is computed from this message's dimensions.
      style={[styles.mediaTile, { height }]}
    >
      {media.kind === "image" && media.uri !== null ? (
        <Image
          source={{ uri: media.uri, cacheKey: message.media_path ?? undefined }}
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
    </Pressable>
  );
}

/** What {@link Composer} needs from the thread screen. */
interface ComposerProps {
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
  onSend,
  isSending,
  error,
  onClearError,
  bottomInset,
  onAttach,
  isPicking,
}: ComposerProps) {
  const [body, setBody] = useState("");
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

      <View style={styles.composerRow}>
        <View style={styles.composerPill}>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder="Message..."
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
              accessibilityLabel="Send"
              accessibilityState={{ disabled: isSending }}
              style={styles.sendButton}
            >
              <Ionicons name="send" size={16} color={styles.sendIcon.color} />
            </Pressable>
          ) : null}
        </View>

        <Pressable
          onPress={onAttach}
          disabled={isPicking}
          accessibilityRole="button"
          accessibilityLabel="Send a photo or video"
          accessibilityState={{ busy: isPicking }}
          style={styles.attachButton}
        >
          {isPicking ? (
            <ActivityIndicator color={styles.attachIcon.color} />
          ) : (
            <Ionicons name="images-outline" size={22} color={styles.attachIcon.color} />
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Page background.
    backgroundColor: "#F7F8FA",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
    // Card white -- the header is a surface over the page, like every other
    // pinned header in the app.
    backgroundColor: SURFACE_CARD,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: BRAND,
  },
  backIcon: {
    color: ON_BRAND,
  },
  headerText: {
    flex: 1,
  },
  headerUsername: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "600",
    color: TEXT_PRIMARY,
  },
  headerListing: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "400",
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
    color: TEXT_PRIMARY,
  },
  errorBanner: {
    paddingTop: 8,
    backgroundColor: SURFACE_CARD,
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
    fontWeight: "400",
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
    fontWeight: "600",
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
    // Card white -- a surface against the page's grey, the same contrast a
    // listing card wears.
    backgroundColor: SURFACE_CARD,
  },
  bubbleTextOwn: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "400",
    color: ON_BRAND,
  },
  bubbleTextOther: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "400",
    color: TEXT_PRIMARY,
  },
  seen: {
    textAlign: "right",
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    color: TEXT_TERTIARY,
    marginTop: 4,
  },
  composerWrap: {
    paddingHorizontal: 16,
    paddingTop: 8,
    backgroundColor: SURFACE_CARD,
    borderTopWidth: 1,
    borderTopColor: HAIRLINE,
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
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: SURFACE_SUNKEN,
  },
  attachIcon: {
    color: BRAND,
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
    fontWeight: "600",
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
    fontWeight: "600",
    color: ON_BRAND,
  },
  composerPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    // Field's own geometry: the sunken fill, a pill, grows downward.
    minHeight: 44,
    maxHeight: 112,
    paddingLeft: 16,
    // Less than the left side -- the button should sit close to the pill's
    // own edge, not centered in the same 16pt gutter the text gets.
    paddingRight: 6,
    // Shorter than before (was 10): the content band between top/bottom
    // padding now has to hold the 36pt send button without clipping it or
    // growing minHeight past 44.
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: SURFACE_SUNKEN,
  },
  composerInput: {
    flex: 1,
    // Stretches to the pill's full content band (36pt at rest, matching the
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
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "400",
    paddingTop: 7,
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
    width: 36,
    height: 36,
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
