/*
 * Date: 2026-12-05
 * Notifications -- the /notifications screen: new messages and account notices.
 * Opened from the bell (tabs)/_layout.tsx floats over every tab.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { FieldError } from "@/components/FieldError";
import { ScreenHeader } from "@/components/ScreenHeader";
import type { AsyncResult } from "@/lib/hooks";
import { getNotifications, markNotificationsRead } from "@/lib/queries/notifications";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { formatRelativeTime } from "@/lib/utils";
import type { Notification, NotificationKind } from "@/types";

/** Primary text. Names and unread sentences. */
const TEXT_PRIMARY = "#12161D";
/** Secondary text. Read sentences and the empty copy. */
const TEXT_SECONDARY = "#4C5566";
/** Input fill. Skeleton blocks and the avatar's initial disc. */
const SURFACE_SUNKEN = "#EFF1F5";

/*
* Def: Notifications
* Desc: Fetches on every focus, then marks everything read. The rows keep
* the unread state they were fetched with, so this visit still shows what was
* new; the next one shows it read. A refocus keeps the old list up while the
* new one loads rather than flashing the skeleton.
* Return: the notifications screen.
*/
export default function Notifications() {
  const router = useRouter();
  const isFocused = useIsFocused();

  const [result, setResult] = useState<AsyncResult<Notification[]> | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  /*
  * Def: handleRetry
  * Desc: Back to the skeleton, then a fresh fetch.
  * Return: nothing.
  */
  function handleRetry() {
    setResult(null);
    setReloadKey((key) => key + 1);
  }

  useEffect(() => {
    if (!isFocused) return;

    let active = true;

    getNotifications(supabase).then((next) => {
      if (!active) return;
      setResult(next);
      if (next.error === null) markNotificationsRead(supabase);
    });

    return () => {
      active = false;
    };
  }, [isFocused, reloadKey]);

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Notifications" onBack={() => router.back()} />

      {result === null ? <LoadingState /> : null}

      {result !== null && result.error !== null ? (
        <View style={styles.state}>
          <FieldError message="We couldn't load your notifications." />
          <Button label="Try again" onPress={handleRetry} />
        </View>
      ) : null}

      {result !== null && result.data !== null ? (
        <FlatList
          data={result.data}
          keyExtractor={(item) => item.id}
          contentContainerStyle={result.data.length === 0 ? styles.emptyContainer : null}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              Messages and account notices will show up here.
            </Text>
          }
          renderItem={({ item }) => (
            <NotificationRow
              notification={item}
              onPress={
                (item.kind === "message" || item.kind === "handoff_confirmed") &&
                item.conversation_id !== null
                  ? () => router.push(`/conversation/${item.conversation_id}`)
                  : undefined
              }
            />
          )}
        />
      ) : null}
    </View>
  );
}

/** What {@link NotificationRow} needs to render one notification. */
interface NotificationRowProps {
  notification: Notification;
  /** Omitted for a row with nowhere to go -- a block or review notice. */
  onPress?: () => void;
}

/*
* Def: NotificationRow
* Desc: Avatar, sentence, age. Unread rows carry a dot AND a heavier
* sentence, so the state never rests on colour alone. Local to this screen.
* Return: the row.
*/
function NotificationRow({ notification, onPress }: NotificationRowProps) {
  const { actor, kind, body, read_at, created_at } = notification;
  const isUnread = read_at === null;
  // The actor can be gone -- the row outlives the account.
  const name = actor?.username ?? "Someone";
  const avatarUrl = publicUrl(supabase, BUCKETS.avatars, actor?.avatar_path ?? null);

  const sentence = sentenceFor(kind, name, body);

  return (
    <Pressable
      onPress={onPress}
      disabled={onPress === undefined}
      accessibilityRole={onPress !== undefined ? "button" : "text"}
      accessibilityLabel={`${isUnread ? "Unread. " : ""}${sentence}, ${formatRelativeTime(created_at)}`}
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
    >
      <View style={styles.avatar}>
        {kind === "account_review" ? (
          // A system notice: no person to show.
          <Ionicons name="shield-outline" size={20} color={styles.systemIcon.color} />
        ) : avatarUrl !== null ? (
          <Image source={{ uri: avatarUrl }} style={styles.avatarImage} contentFit="cover" />
        ) : (
          <Text style={styles.avatarInitial}>{name.charAt(0).toUpperCase()}</Text>
        )}
      </View>

      <Text
        numberOfLines={2}
        style={[styles.sentence, isUnread ? styles.sentenceUnread : null]}
      >
        {sentence}
      </Text>

      <View style={styles.meta}>
        <Text style={styles.age}>{formatRelativeTime(created_at)}</Text>
        {isUnread ? <View style={styles.unreadDot} /> : null}
      </View>
    </Pressable>
  );
}

/*
* Def: sentenceFor
* Desc: The row's text by kind. An exhaustive switch, so a new kind fails the
* type check here until it has a sentence.
* Return: the sentence.
*/
function sentenceFor(kind: NotificationKind, name: string, body: string): string {
  switch (kind) {
    case "message":
      return `${name}: ${body}`;
    case "user_blocked":
      return `You blocked ${name}. You won't see their messages.`;
    case "account_review":
      return "Your account has received several reports. Our team may review it.";
    case "handoff_confirmed":
      // The body is the rest of the sentence, written by confirm_item_handoff.
      return `${name} ${body}`;
  }
}

/*
* Def: LoadingState
* Desc: Three rows shaped like the real ones, on the input fill.
* Return: the skeleton.
*/
function LoadingState() {
  return (
    <View accessibilityState={{ busy: true }} accessibilityLabel="Loading notifications">
      {[0, 1, 2].map((index) => (
        <View key={index} style={styles.row}>
          <View style={styles.avatar} />
          <View style={styles.skeletonText}>
            <View style={styles.skeletonLine} />
            <View style={[styles.skeletonLine, styles.skeletonLineShort]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Transparent: the navigator theme paints the page white.
  },
  state: {
    paddingHorizontal: 24,
    paddingTop: 24,
    gap: 12,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  emptyText: {
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderBottomWidth: 1,
    // Hairline.
    borderBottomColor: "#E2E6ED",
  },
  rowPressed: {
    // Card white -- the pressed row lifts off the page grey.
    backgroundColor: "#FFFFFF",
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: SURFACE_SUNKEN,
  },
  avatarImage: {
    width: "100%",
    height: "100%",
  },
  systemIcon: {
    // Primary text. Ionicons takes a `color` prop; this is where it lives.
    color: TEXT_PRIMARY,
  },
  avatarInitial: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  sentence: {
    flex: 1,
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  sentenceUnread: {
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  meta: {
    alignItems: "flex-end",
    gap: 4,
  },
  age: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    // Tertiary / labels.
    color: "#6B7688",
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    // Brand -- the unread mark.
    backgroundColor: "#0165F2",
  },
  skeletonText: {
    flex: 1,
    gap: 8,
  },
  skeletonLine: {
    height: 12,
    borderRadius: 6,
    backgroundColor: SURFACE_SUNKEN,
  },
  skeletonLineShort: {
    width: "60%",
  },
});
