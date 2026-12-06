/*
 * Date: 2026-12-05
 * MediaViewer: a chat attachment full screen -- the photo, or the video playing.
 * Used by src/app/conversation/[id].tsx when a media bubble is tapped.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** What is open: a resolved URI (signed URL, or the sender's local file) and
 *  its kind. `cacheKey` is the storage path, so a re-signed URL still hits
 *  expo-image's cache. */
export interface ViewerMedia {
  kind: "image" | "video";
  uri: string;
  cacheKey?: string;
}

/** What {@link MediaViewer} takes. */
export interface MediaViewerProps {
  /** `null` = closed. */
  media: ViewerMedia | null;
  onDismiss: () => void;
}

/*
* Def: MediaViewer
* Desc: A black, full-bleed Modal with a close button. The video player lives
* in its own child, mounted only while a video is open, so a thread full of
* videos holds at most one player -- each one is a native decoder.
* Return: the viewer.
*/
export function MediaViewer({ media, onDismiss }: MediaViewerProps) {
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={media !== null} animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.screen}>
        {media?.kind === "image" ? (
          <Image
            source={{ uri: media.uri, cacheKey: media.cacheKey }}
            style={styles.fill}
            contentFit="contain"
            accessibilityLabel="Photo"
          />
        ) : null}

        {media?.kind === "video" ? <VideoPlayback uri={media.uri} /> : null}

        <Pressable
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Close"
          // Inline: a runtime safe-area inset.
          style={[styles.close, { top: insets.top + 8 }]}
        >
          <Ionicons name="close" size={24} color={styles.closeIcon.color} />
        </Pressable>
      </View>
    </Modal>
  );
}

/*
* Def: VideoPlayback
* Desc: Creates the player for one URI and starts it. useVideoPlayer releases
* the player when this unmounts, which is what closing the viewer does.
* Return: the native video view with platform controls.
*/
function VideoPlayback({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (created) => {
    created.play();
  });

  return <VideoView player={player} style={styles.fill} contentFit="contain" nativeControls />;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: "center",
    // Black, not the page grey: media reads truest against it, and every
    // platform viewer uses it.
    backgroundColor: "#000000",
  },
  fill: {
    width: "100%",
    height: "100%",
  },
  close: {
    position: "absolute",
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    // A translucent disc so the glyph stays legible over a white photo.
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  closeIcon: {
    // On dark.
    color: "#FFFFFF",
  },
});
