/*
 * Date: 2026-12-05
 * pickMessageMedia: picks one photo for a chat and readies it to send (videos are paused).
 * Used by src/app/conversation/[id].tsx's attach button.
*/

import { File as FsFile } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

import type { AsyncResult } from "./hooks";
import { normalizeToJpeg } from "./images";
import type { MediaAsset } from "./queries/storage";

/** Longest video a chat accepts, in seconds. Phone 1080p runs roughly
 *  40-150 MB a minute; 30 s keeps typical clips under the 50 MB bucket cap. */
export const MAX_VIDEO_SECONDS = 30;

/** Matches the message-media bucket's file_size_limit (50 MiB). Checked here
 *  so the refusal is a sentence before upload, not a 413 after it. */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

/*
* Def: pickMessageMedia
* Desc: Opens the library for one photo, re-encoded by normalizeToJpeg as
* listing photos are. Videos are paused for now -- the bucket accepts JPEG
* only -- so prepareVideo stays for when they return, unreachable today.
* Return: the asset; `null` data with no error when the user cancelled; or a
* failure sentence.
*/
export async function pickMessageMedia(): Promise<AsyncResult<MediaAsset | null>> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: false,
  });

  if (result.canceled || result.assets.length === 0) return { data: null, error: null };

  const picked = result.assets[0]!;

  // Belt and braces: the picker is images-only, and the bucket refuses video.
  if (picked.type === "video") return { data: null, error: "Only photos can be sent for now." };

  const normalized = await normalizeToJpeg(picked);
  if (normalized === null) {
    return { data: null, error: "We couldn't use that photo. Try picking it again." };
  }

  return {
    data: { ...normalized, kind: "image", durationMs: null, contentType: "image/jpeg" },
    error: null,
  };
}

/*
* Def: prepareVideo
* Desc: Validates a picked video by duration, size and container. fileSize is
* optional on the asset, so the file is measured on disk when it is missing --
* File.size reads metadata, not bytes.
* Return: the asset, or a failure sentence. Exported, unused, while videos
* are paused -- pickMessageMedia calls it again when they return.
*/
export function prepareVideo(picked: ImagePicker.ImagePickerAsset): AsyncResult<MediaAsset> {
  // `duration` is milliseconds; null when the platform didn't report it.
  if (picked.duration !== null && picked.duration !== undefined) {
    // A second of slack: trimmed clips often report 30.02 s.
    if (picked.duration > (MAX_VIDEO_SECONDS + 1) * 1000) {
      return {
        data: null,
        error: `Videos can be up to ${MAX_VIDEO_SECONDS} seconds. Trim it and try again.`,
      };
    }
  }

  let size = picked.fileSize ?? null;
  if (size === null && Platform.OS !== "web") {
    try {
      size = new FsFile(picked.uri).size;
    } catch {
      size = null;
    }
  }
  if (size !== null && size > MAX_VIDEO_BYTES) {
    return { data: null, error: "That video is over 50 MB. Try a shorter clip." };
  }

  const contentType = videoContentType(picked);
  if (contentType === null) {
    return { data: null, error: "That video format isn't supported. Try an MP4 or MOV." };
  }

  return {
    data: {
      uri: picked.uri,
      kind: "video",
      // Some Android providers report 0; the bubble falls back to 16:9.
      width: picked.width > 0 ? picked.width : 16,
      height: picked.height > 0 ? picked.height : 9,
      durationMs: picked.duration ?? null,
      contentType,
    },
    error: null,
  };
}

/*
* Def: videoContentType
* Desc: Reads the container from the MIME type, falling back to the file
* extension since mimeType can be null. Only the two the bucket accepts.
* Return: the content type, or null for anything else.
*/
function videoContentType(
  picked: ImagePicker.ImagePickerAsset,
): "video/mp4" | "video/quicktime" | null {
  const mime = picked.mimeType?.toLowerCase() ?? "";
  if (mime === "video/mp4") return "video/mp4";
  if (mime === "video/quicktime") return "video/quicktime";

  const name = (picked.fileName ?? picked.uri).toLowerCase();
  if (name.endsWith(".mp4") || name.endsWith(".m4v")) return "video/mp4";
  if (name.endsWith(".mov")) return "video/quicktime";
  return null;
}
