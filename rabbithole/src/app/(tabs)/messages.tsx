/*
 * Date: 2026-11-15
 * Messages -- the /messages tab. Reads getConversations through
 * useConversationsFeed and renders real MessageBox rows; tapping one opens
 * src/app/conversation/[id].tsx.
*/

import { useIsFocused, useRouter } from "expo-router";
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import { useEffect, useRef } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { FieldError } from "@/components/FieldError";
import { MessageBox } from "@/components/MessageBox";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useConversationsFeed } from "@/lib/hooks";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { formatMessagePreview } from "@/lib/utils";
import { useSession } from "@/lib/verification";
import type { ConversationsFeedState } from "@/lib/hooks";

/** Secondary text. The empty state's sentence. */
const TEXT_SECONDARY = "#4C5566";

/*
* Def: Messages
* Desc: The buyer/seller inbox, sorted by last_message_at -- recency, not
* creation order, since touch_conversation() is what moves a thread to the
* top on a new message. Refreshes on regaining focus: mark_conversation_read
* only ever touches `messages`, never `conversations`, so returning from a
* thread produces no realtime event here to clear the bold/unread treatment.
* Return: the Messages screen.
*/
export default function Messages() {
  const router = useRouter();
  const { session } = useSession();
  const viewerId = session?.user.id ?? null;

  const feed = useConversationsFeed(supabase, viewerId);
  const insets = useSafeAreaInsets();
  // The pill floats over this scene: its height, its 8pt lift and a 16pt gap.
  const tabBarHeight = useBottomTabBarHeight();

  const isFocused = useIsFocused();
  const wasFocused = useRef(isFocused);

  useEffect(() => {
    const previously = wasFocused.current;
    wasFocused.current = isFocused;
    if (isFocused && !previously) feed.refresh();
    // `feed` is a fresh object each render; listing it would refetch forever
    // -- the same reasoning saved.tsx gives for its own focus effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused]);

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Messages" />
      <MessagesBody
        feed={feed}
        viewerId={viewerId}
        bottomInset={tabBarHeight + insets.bottom + 24}
        onOpen={(id) => router.push({ pathname: "/conversation/[id]", params: { id } })}
      />
    </View>
  );
}

/** What {@link MessagesBody} needs to pick a state and render it. */
interface MessagesBodyProps {
  feed: ConversationsFeedState;
  viewerId: string | null;
  /** Clears the floating tab pill under the last row. */
  bottomInset: number;
  onOpen: (id: string) => void;
}

/*
* Def: MessagesBody
* Desc: Picks one of the states this list owes: loading, error, empty, or the
* rows. Same branch order Saved uses, for the same reason.
* Return: whichever state applies.
*/
function MessagesBody({ feed, viewerId, bottomInset, onOpen }: MessagesBodyProps) {
  if (feed.isLoading) return <InboxSkeleton />;

  if (feed.error !== null && feed.items.length === 0) {
    return (
      <View style={styles.state}>
        <FieldError message={feed.error} />
        <Button label="Try again" onPress={feed.refresh} style={styles.stateAction} />
      </View>
    );
  }

  if (feed.items.length === 0) {
    return (
      <View style={styles.state}>
        <Text style={styles.body}>Conversations with buyers and sellers will appear here.</Text>
      </View>
    );
  }

  return (
    <FlatList
      data={feed.items}
      keyExtractor={(item) => item.id}
      // Inline: a runtime inset.
      contentContainerStyle={{ paddingBottom: bottomInset }}
      renderItem={({ item }) => (
        <MessageBox
          username={item.other_party.username}
          avatarUrl={publicUrl(supabase, BUCKETS.avatars, item.other_party.avatar_path)}
          lastMessage={formatMessagePreview(item.last_message)}
          itemTitle={item.listing_title}
          lastMessageAt={item.last_message?.created_at ?? item.created_at}
          isUnread={item.has_unread}
          isOwnLastMessage={item.last_message?.sender_id === viewerId}
          onPress={() => onOpen(item.id)}
        />
      )}
    />
  );
}

/*
* Def: InboxSkeleton
* Desc: The loading state, shaped like a row of MessageBox rather than a
* centred spinner -- design-rules.md's loading rule. One label for the whole
* block, so a screen reader hears a sentence instead of four empty rows.
* Return: the placeholder rows.
*/
function InboxSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading conversations" accessibilityState={{ busy: true }}>
      {[0, 1, 2, 3].map((index) => (
        <View key={index} style={styles.skeletonRow} accessible={false}>
          <View style={styles.skeletonAvatar} />
          <View style={styles.skeletonBody}>
            <View style={styles.skeletonBar} />
            <View style={[styles.skeletonBar, styles.skeletonBarShort]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Unpainted: the tab scene behind it is white.
  },
  state: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  body: {
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  stateAction: {
    marginTop: 24,
  },
  skeletonRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 72,
    paddingHorizontal: 16,
  },
  skeletonAvatar: {
    width: 48,
    height: 48,
    borderRadius: 999,
    marginRight: 12,
    backgroundColor: "#EFF1F5",
  },
  skeletonBody: {
    flex: 1,
    gap: 6,
  },
  skeletonBar: {
    height: 14,
    borderRadius: 6,
    backgroundColor: "#EFF1F5",
  },
  skeletonBarShort: {
    width: "60%",
  },
});
