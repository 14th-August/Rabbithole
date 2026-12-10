/*
 * Date: 2026-11-15
 * MessageBox: one conversation row in the Messages inbox.
 * Used by messages.tsx.
*/

import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { formatRelativeTime } from "@/lib/utils";

/** The sunken input fill, read as the pressed-row tint on Android. */
const RIPPLE = "#EFF1F5";

/** What {@link MessageBox} takes. */
export interface MessageBoxProps {
  /** The other participant in this conversation. */
  username: string;

  /** Not yet resolved -- always null until the avatar query lands. Falls
   *  back to the initials circle either way. */
  avatarUrl?: string | null;

  /** The last message's body. */
  lastMessage: string;

  /** The listing this conversation is about. */
  itemTitle: string;

  /** ISO 8601. The last message's `created_at`. */
  lastMessageAt: string;

  /** Whether a message from the OTHER party is unread. Bolds the name and
   *  preview and adds a small dot -- a numeric badge is a group-chat
   *  convention this 1:1 inbox has no use for. Defaults to false. */
  isUnread?: boolean;

  /** Whether the viewer sent the last message. Prefixes the preview with
   *  "You: ", the same way Messenger's own inbox does. Defaults to false. */
  isOwnLastMessage?: boolean;

  onPress?: () => void;
}

/*
* Def: MessageBox
* Desc: One conversation, full width and edge to edge -- not a bordered card.
* Meta's own Seller app for Marketplace threads messages by item the same
* way, which is where the item-title column comes from; Messenger itself has
* no listing concept to borrow that from.
* Return: the pressable row.
*/
export function MessageBox({
  username,
  avatarUrl,
  lastMessage,
  itemTitle,
  lastMessageAt,
  isUnread = false,
  isOwnLastMessage = false,
  onPress,
}: MessageBoxProps) {
  const initial = username.trim().charAt(0).toUpperCase();
  // The URL that failed to load, so the initial shows instead. Keyed on the
  // URL rather than a boolean: a new photo for the same row gets a fresh try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const avatarFailed = avatarUrl !== null && avatarUrl === failedUrl;
  const preview = isOwnLastMessage ? `You: ${lastMessage}` : lastMessage;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${username}, ${preview}, about ${itemTitle}, ${formatRelativeTime(lastMessageAt)}${isUnread ? ", unread" : ""}`}
      android_ripple={{ color: RIPPLE }}
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
    >
      <View style={styles.avatar}>
        {avatarUrl && !avatarFailed ? (
          <Image
            source={{ uri: avatarUrl }}
            style={styles.avatarImage}
            contentFit="cover"
            accessible={false}
            // A missing object 404s; the initial is a better face than a hole.
            onError={() => setFailedUrl(avatarUrl)}
          />
        ) : (
          <Text style={styles.avatarInitial}>{initial}</Text>
        )}
      </View>

      <View style={styles.body}>
        <Text numberOfLines={1} style={[styles.username, isUnread && styles.unreadText]}>
          {username}
        </Text>
        <Text numberOfLines={1} style={[styles.lastMessage, isUnread && styles.unreadText]}>
          {preview}
        </Text>
      </View>

      <View style={styles.meta}>
        <Text numberOfLines={1} style={styles.itemTitle}>
          {itemTitle}
        </Text>
        <View style={styles.dateRow}>
          {isUnread ? <View style={styles.unreadDot} /> : null}
          <Text style={styles.date}>{formatRelativeTime(lastMessageAt)}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    // Material's own two-line-with-avatar spec -- the closest thing to a
    // documented number either platform publishes for a row like this.
    minHeight: 72,
    paddingHorizontal: 16,
    // Transparent, on the inbox's white: no border, no radius, no separate
    // white -- full width and edge to edge.
  },
  rowPressed: {
    opacity: 0.7,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
    overflow: "hidden",
    // Input fill: the disc behind the initial, and under a loading photo.
    backgroundColor: "#EFF1F5",
  },
  avatarImage: {
    width: "100%",
    height: "100%",
  },
  avatarInitial: {
    fontSize: 18,
    fontFamily: "Figtree_700Bold",
    // Secondary text on the input-fill disc: 6.6:1.
    color: "#4C5566",
  },
  body: {
    flex: 1,
    gap: 2,
  },
  username: {
    fontSize: 17,
    lineHeight: 22,
    fontFamily: "Figtree_600SemiBold",
    // Primary text.
    color: "#12161D",
  },
  lastMessage: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    // Secondary text.
    color: "#4C5566",
  },
  // Bolds the name and preview over the read weights above -- Messenger's own
  // unread cue, read instead of a numeric badge, which is a group-chat
  // convention this 1:1 inbox has no use for.
  unreadText: {
    fontFamily: "Figtree_700Bold",
    // Primary text, not secondary -- an unread preview reads as important.
    color: "#12161D",
  },
  meta: {
    alignItems: "flex-end",
    gap: 2,
    marginLeft: 12,
    // Unset, this defaults to flexShrink: 0 -- fine for an ordinary title,
    // but an exceptionally long one (a multi-book bundle's own title can run
    // well past 100 characters) then claims its full natural width and
    // squeezes `body`'s flex: 1 username/preview down toward zero, where
    // numberOfLines=1 has nothing left to truncate into. Capped and allowed
    // to shrink, so itemTitle's own truncation is what gives, not body's.
    maxWidth: "45%",
    flexShrink: 1,
  },
  itemTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    textAlign: "right",
    // Tertiary text.
    color: "#6B7688",
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    // Brand, links.
    backgroundColor: "#0165F2",
  },
  date: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    textAlign: "right",
    // Tertiary text.
    color: "#6B7688",
  },
});
