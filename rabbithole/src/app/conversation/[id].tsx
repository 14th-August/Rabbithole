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

import { FieldError } from "@/components/FieldError";
import { useThread } from "@/lib/hooks";
import { getConversation } from "@/lib/queries/conversations";
import { markConversationRead } from "@/lib/queries/messages";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/verification";
import { groupMessages, type MessageGroup } from "@/lib/utils";
import type { ConversationSummary, Message } from "@/types";

/** Back-chevron tap area, matching (auth)/_layout.tsx's own dismiss button. */
const TAP_AREA = { top: 8, bottom: 8, left: 8, right: 8 };

/*
* Def: Conversation
* Desc: Fetches the conversation's header info once, reads/sends through
* useThread, and marks the thread read on mount -- harmless to re-run, since
* mark_conversation_read only ever flips rows still null.
* Return: the thread screen.
*/
export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useSession();
  const viewerId = session?.user.id ?? null;

  const [conversation, setConversation] = useState<ConversationSummary | null>(null);

  useEffect(() => {
    let active = true;

    getConversation(supabase, id).then((result) => {
      if (active && result.data !== null) setConversation(result.data);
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

        <View style={styles.headerAvatar}>
          {conversation !== null &&
          publicUrl(supabase, BUCKETS.avatars, conversation.other_party.avatar_path) !== null ? (
            <Image
              source={{
                uri: publicUrl(supabase, BUCKETS.avatars, conversation.other_party.avatar_path)!,
              }}
              style={styles.headerAvatarImage}
              contentFit="cover"
              accessible={false}
            />
          ) : (
            <Text style={styles.headerAvatarInitial}>
              {conversation?.other_party.username.trim().charAt(0).toUpperCase() ?? ""}
            </Text>
          )}
        </View>

        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.headerUsername}>
            {conversation?.other_party.username ?? " "}
          </Text>
          <Text numberOfLines={1} style={styles.headerListing}>
            {conversation?.listing_title ?? " "}
          </Text>
        </View>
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
}

/*
* Def: Bubble
* Desc: One message: sent is brand-blue and right-aligned, received is white
* and left-aligned -- the same two surfaces design-rules.md already names,
* not new tokens. Every bubble stays a full pill (`borderRadius: 20` on all
* corners); grouping only affects spacing (group.isGroupStart) and dividers,
* not shape. Local to this screen -- one caller, same rule Row follows in
* profile.tsx.
* Return: the divider (if any), then the bubble.
*/
function Bubble({ group, isOwn, isSeen }: BubbleProps) {
  const { message, isGroupStart } = group;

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
        <View style={[styles.bubble, isOwn ? styles.bubbleOwn : styles.bubbleOther]}>
          <Text style={isOwn ? styles.bubbleTextOwn : styles.bubbleTextOther}>
            {message.body}
          </Text>
        </View>
      </View>

      {isSeen ? <Text style={styles.seen}>Seen</Text> : null}
    </View>
  );
}

/** What {@link Composer} needs from the thread screen. */
interface ComposerProps {
  onSend: (body: string) => void;
  isSending: boolean;
  error: string | null;
  onClearError: () => void;
  bottomInset: number;
}

/*
* Def: Composer
* Desc: A growing pill, matching Field's own geometry. The send glyph only
* mounts once there is text, sitting inside the pill and pinned to its
* bottom edge as wrapped text stacks above it. Also owns the keyboard-visible
* toggle that drops the composer's safe-area padding while the keyboard is
* open -- scoped here, not the screen, so a show/hide doesn't re-render the
* header/list above it. Local to this screen, same reasoning as Bubble.
* Return: the input bar.
*/
function Composer({ onSend, isSending, error, onClearError, bottomInset }: ComposerProps) {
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
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    // Hairline.
    borderBottomColor: "#E2E6ED",
  },
  back: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -12,
  },
  backIcon: {
    // Primary text.
    color: "#12161D",
  },
  headerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: "#000000",
  },
  headerAvatarImage: {
    width: "100%",
    height: "100%",
  },
  headerAvatarInitial: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  headerText: {
    flex: 1,
  },
  headerUsername: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "600",
    // Primary text.
    color: "#12161D",
  },
  headerListing: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "400",
    // Tertiary text.
    color: "#6B7688",
  },
  errorBanner: {
    paddingTop: 8,
    backgroundColor: "#FFFFFF",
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
    // Tertiary text.
    color: "#6B7688",
    marginTop: 16,
    marginBottom: 8,
  },
  bubbleRow: {
    flexDirection: "row",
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
  bubble: {
    maxWidth: "78%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
  },
  bubbleOwn: {
    // Brand, links.
    backgroundColor: "#0165F2",
  },
  bubbleOther: {
    // Card white -- a surface against the page's grey, the same contrast a
    // listing card wears.
    backgroundColor: "#FFFFFF",
  },
  bubbleTextOwn: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "400",
    // On brand.
    color: "#FFFFFF",
  },
  bubbleTextOther: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "400",
    // Primary text.
    color: "#12161D",
  },
  seen: {
    textAlign: "right",
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    // Tertiary text.
    color: "#6B7688",
    marginTop: 4,
  },
  composerWrap: {
    paddingHorizontal: 16,
    paddingTop: 8,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    // Hairline.
    borderTopColor: "#E2E6ED",
  },
  composerError: {
    marginBottom: 4,
  },
  composerPill: {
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
    backgroundColor: "#EFF1F5",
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
    // Primary text.
    color: "#12161D",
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
    backgroundColor: "#0165F2",
  },
  sendIcon: {
    // On brand.
    color: "#FFFFFF",
  },
});
