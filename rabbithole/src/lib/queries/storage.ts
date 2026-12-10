/*
 * Date: 2026-10-30
 * Storage object paths, public URLs, listing-photo and avatar uploads, and chat media.
 * Used by createListing, the Discover feed for publicUrl, and useThread.
*/

// Columns store object paths, never URLs: a URL pins the row to a project ref
// and CDN host, so restoring a backup into a new project breaks every image.

// `bytes()` is the whole reason this import exists. `fetch(uri).blob()` is the
// intuitive alternative and it uploads ZERO bytes from React Native — the
// request succeeds, the object is empty, and nothing reports a failure.
import { File as FsFile, UploadType } from "expo-file-system";
import { Platform } from "react-native";

import type { Db } from "@/lib/supabase";
import type { AsyncResult } from "@/lib/hooks";

import { fail, ok } from "./errors";

/** The buckets this app writes to. Both are public-read; writes are owner-only. */
export const BUCKETS = {
  listingImages: "listing-images",
  avatars: "avatars",
} as const;

export type BucketName = (typeof BUCKETS)[keyof typeof BUCKETS];

/*
* Def: readImageBytes
* Desc: A picked or re-encoded photo's bytes. Native reads through
* expo-file-system (see the import's comment); web has no file system there,
* but the picker's blob URL fetches fine, so it reads that.
* Return: the bytes; throws, like the file API, when the file is gone.
*/
async function readImageBytes(uri: string): Promise<Uint8Array> {
  if (Platform.OS === "web") {
    return new Uint8Array(await (await fetch(uri)).arrayBuffer());
  }
  return new FsFile(uri).bytes();
}

/*
* Def: ImageAsset
* Desc: One photo ready to upload -- the OUTPUT of normalizeToJpeg, not a raw
* picker asset. The bytes behind `uri` are guaranteed JPEG and the dimensions
* are post-resize. That guarantee is what lets the upload state a content type
* instead of guessing, so do not widen this to take a picked asset directly.
*/
export interface ImageAsset {
  /** A local `file://` URI. */
  uri: string;
  width: number;
  height: number;
}

/** One uploaded photo, shaped for a `listing_images` insert. */
export interface UploadedImage {
  storage_path: string;
  /** 0-based. Position 0 is the cover. */
  position: number;
  width: number;
  height: number;
}

/*
* Def: publicUrl
* Desc: Resolves a stored object path to a loadable URL. Both buckets are
* public-read, so this is a local string build with no expiry and no round trip
* -- which is what makes a feed of cards affordable.
* Return: the URL, or null when the path is null so callers can fall through to
* a placeholder. Photoless listings are common, not errors.
*/
export function publicUrl(db: Db, bucket: BucketName, path: string | null): string | null {
  if (!path) return null;

  return db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

/*
* Def: listingImagePath
* Desc: Builds the object path for a photo of a listing being created. The
* owner's uuid MUST be the first segment -- the storage policy matches
* (storage.foldername(name))[1] against auth.uid(). Once a listing is edited
* the name no longer tracks position; added photos use freshListingImagePath.
* Return: <sellerId>/<listingId>/<position>.jpg, position 0 being the cover.
* The .jpg is accurate, not decorative: every photo is re-encoded before here.
*/
export function listingImagePath(
  sellerId: string,
  listingId: string,
  position: number,
): string {
  return `${sellerId}/${listingId}/${position}.jpg`;
}

/*
* Def: avatarPath
* Desc: Builds the object path for a new avatar. A fresh name per upload, not
* one overwritten file: the public URL would otherwise stay the same, and
* expo-image (and the CDN) would keep showing the old photo. The uuid is the
* first segment because the storage policy requires it.
* Return: <userId>/avatar-<version>.jpg.
*/
export function avatarPath(userId: string, version: number): string {
  return `${userId}/avatar-${version}.jpg`;
}

/*
* Def: uploadAvatar
* Desc: Uploads a normalised photo as the user's next avatar. It does not
* touch the profile -- the caller saves the returned path with the rest of
* the edit, then calls removeAvatar on the old one, so a failed save never
* leaves the profile pointing at nothing.
* Return: the new object path.
*/
export async function uploadAvatar(
  db: Db,
  userId: string,
  asset: ImageAsset,
): Promise<AsyncResult<string>> {
  const path = avatarPath(userId, Date.now());

  let bytes: Uint8Array;
  try {
    bytes = await readImageBytes(asset.uri);
  } catch (cause) {
    // Same as uploadListingImage: the file API throws, and a picked asset can
    // be gone by now.
    console.warn(`Could not read ${asset.uri}:`, cause);
    return fail("We couldn't read that photo. Try picking it again.");
  }

  const { error } = await db.storage.from(BUCKETS.avatars).upload(path, bytes, {
    // normalizeToJpeg re-encoded it, and the bucket accepts only JPEG.
    contentType: "image/jpeg",
    upsert: false,
  });

  if (error) {
    console.warn(`Avatar upload failed for ${path}:`, error);
    return fail("Your photo didn't upload. Check your connection and try again.");
  }

  return ok(path);
}

/*
* Def: removeAvatar
* Desc: Deletes a replaced avatar, best effort. Only paths inside the user's
* own folder are attempted -- the seed's legacy "avatars/..." paths and
* anything else would just be refused by the policy.
* Return: nothing; a leftover file costs storage, not correctness.
*/
export async function removeAvatar(db: Db, userId: string, path: string | null): Promise<void> {
  if (path === null || !path.startsWith(`${userId}/`)) return;

  const { error } = await db.storage.from(BUCKETS.avatars).remove([path]);
  if (error) console.warn(`Could not remove old avatar ${path}:`, error);
}

/*
* Def: freshListingImagePath
* Desc: Builds the object path for a photo added to a listing that already
* exists. A fresh name rather than <position>.jpg, for avatarPath's reason --
* the same URL would keep showing the cached old photo -- and because
* overwriting a live photo before set_listing_images commits would change the
* listing even if that save then failed.
* Return: <sellerId>/<listingId>/<time>-<random>.jpg.
*/
export function freshListingImagePath(sellerId: string, listingId: string): string {
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${sellerId}/${listingId}/${name}.jpg`;
}

/*
* Def: putListingImage
* Desc: Reads a normalised photo and uploads it to `path` in the listing
* bucket. Shared by both listing uploads, which differ only in the path and
* in whether an existing object may be overwritten.
* Return: ok(null) once stored, or the sentence to show.
*/
async function putListingImage(
  db: Db,
  path: string,
  asset: ImageAsset,
  upsert: boolean,
): Promise<AsyncResult<null>> {
  let bytes: Uint8Array;
  try {
    bytes = await readImageBytes(asset.uri);
  } catch (cause) {
    // Unlike supabase-js, the file API throws. A picked asset can be gone by
    // now: iOS purges the cropped-image cache, and an iCloud original may never
    // have been downloaded.
    console.warn(`Could not read ${asset.uri}:`, cause);
    return fail("We couldn't read that photo. Try picking it again.");
  }

  const { error } = await db.storage.from(BUCKETS.listingImages).upload(path, bytes, {
    // Flat, not read off the asset: `normalizeToJpeg` has already re-encoded
    // the bytes, so the path, this header and the file all agree. The bucket
    // also rejects anything else, which is what keeps that true.
    contentType: "image/jpeg",
    upsert,
  });

  if (error) {
    // A StorageError, not a PostgrestError — no `code` to map, so `toMessage`
    // would log an unmapped-code warning and return the generic line anyway.
    console.warn(`Upload failed for ${path}:`, error);
    return fail("That photo didn't upload. Check your connection and try again.");
  }

  return ok(null);
}

/*
* Def: uploadListingImage
* Desc: Uploads one photo of a listing being created. `upsert` is on so
* retrying a half-finished publish overwrites rather than failing on a
* duplicate -- the path is deterministic, so a retry at the same position
* means the same photo. Position is 0-based and must be 0-7; a CHECK enforces it.
* Return: the path and the post-resize dimensions, which listing_images needs so
* a card can reserve the right box instead of reflowing when the image arrives.
*/
export async function uploadListingImage(
  db: Db,
  sellerId: string,
  listingId: string,
  position: number,
  asset: ImageAsset,
): Promise<AsyncResult<UploadedImage>> {
  const path = listingImagePath(sellerId, listingId, position);
  const { error } = await putListingImage(db, path, asset, true);
  if (error !== null) return fail(error);

  return ok({ storage_path: path, position, width: asset.width, height: asset.height });
}

/*
* Def: uploadNewListingImage
* Desc: Uploads a photo added to an existing listing, under a fresh name. No
* upsert: a fresh name that already exists is a bug, not a retry. Position is
* left to set_listing_images, which takes the photos in order.
* Return: the path and dimensions, everything a new listing_images row needs
* but its position.
*/
export async function uploadNewListingImage(
  db: Db,
  sellerId: string,
  listingId: string,
  asset: ImageAsset,
): Promise<AsyncResult<Omit<UploadedImage, "position">>> {
  const path = freshListingImagePath(sellerId, listingId);
  const { error } = await putListingImage(db, path, asset, false);
  if (error !== null) return fail(error);

  return ok({ storage_path: path, width: asset.width, height: asset.height });
}

/*
* Def: removeListingImages
* Desc: Best-effort delete of listing photos -- ones a save dropped, or
* uploads a failed save left behind. Never throws and never reports: the
* caller has already succeeded or failed on its own terms, and a leftover
* file costs storage, not correctness.
* Return: nothing.
*/
export async function removeListingImages(db: Db, paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;

  const { error } = await db.storage.from(BUCKETS.listingImages).remove([...paths]);
  if (error) console.warn(`Could not remove listing photos ${paths.join(", ")}:`, error);
}

/*
* Def: PRIVATE_BUCKETS
* Desc: Buckets read through signed URLs only. Kept apart from BUCKETS on
* purpose: publicUrl takes a BucketName, and a public URL into a private
* bucket type-checks and then 400s. Not being in BUCKETS makes that a compile
* error.
*/
export const PRIVATE_BUCKETS = {
  messageMedia: "message-media",
} as const;

/** How long a signed media URL stays valid, in seconds. A thread open longer
 *  than this re-signs when it remounts. */
const SIGNED_URL_TTL = 60 * 60;

/** A picked photo or video, ready to send -- photos already re-encoded by
 *  normalizeToJpeg, videos untouched. */
export interface MediaAsset {
  /** A local `file://` URI (a `blob:` URI on web). */
  uri: string;
  kind: "image" | "video";
  width: number;
  height: number;
  /** Videos only. */
  durationMs: number | null;
  contentType: "image/jpeg" | "video/mp4" | "video/quicktime";
}

/** File extension per content type, so the stored name says what it is. */
const EXTENSIONS: Record<MediaAsset["contentType"], string> = {
  "image/jpeg": "jpg",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/*
* Def: messageMediaPath
* Desc: Builds the object path for a chat attachment. The conversation id MUST
* be the first segment: both storage policies and the messages_media_in_thread
* CHECK key on it. The name is random rather than the message id because the
* upload happens before the message row exists.
* Return: <conversationId>/<random>.<ext>.
*/
export function messageMediaPath(conversationId: string, asset: MediaAsset): string {
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${conversationId}/${name}.${EXTENSIONS[asset.contentType]}`;
}

/*
* Def: uploadMessageMedia
* Desc: Uploads one attachment without reading it into JS memory. Native asks
* Storage for a signed upload URL -- RLS checks membership at that step --
* then hands the file to File.upload, which streams it from disk. A 50 MB
* video through File.bytes() would sit whole in the JS heap. Web has no
* File.upload; there the picker's blob goes through supabase-js directly.
* Return: ok(null) once the object exists, or a failure sentence.
*/
export async function uploadMessageMedia(
  db: Db,
  path: string,
  asset: MediaAsset,
  onProgress?: (fraction: number) => void,
): Promise<AsyncResult<null>> {
  const bucket = db.storage.from(PRIVATE_BUCKETS.messageMedia);
  const failure = asset.kind === "video" ? "That video didn't send." : "That photo didn't send.";

  if (Platform.OS === "web") {
    try {
      const blob = await (await fetch(asset.uri)).blob();
      const { error } = await bucket.upload(path, blob, { contentType: asset.contentType });
      if (error) throw error;
      return ok(null);
    } catch (cause) {
      console.warn(`Upload failed for ${path}:`, cause);
      return fail(`${failure} Check your connection and try again.`);
    }
  }

  const { data, error } = await bucket.createSignedUploadUrl(path);
  if (error || !data) {
    // Most often RLS: the thread closed, or this isn't the caller's thread.
    console.warn(`Could not sign an upload for ${path}:`, error);
    return fail(`${failure} This chat may no longer be open.`);
  }

  try {
    const result = await new FsFile(asset.uri).upload(data.signedUrl, {
      httpMethod: "PUT",
      uploadType: UploadType.BINARY_CONTENT,
      mimeType: asset.contentType,
      headers: { "content-type": asset.contentType, "x-upsert": "false" },
      onProgress: onProgress
        ? ({ bytesSent, totalBytes }) => {
            // Typed as number, but the native side can hand over BigInt (a
            // 64-bit byte count); BigInt maths then throws at the render's * 100.
            const sent = Number(bytesSent);
            const total = Number(totalBytes);
            if (total > 0) onProgress(Math.min(1, sent / total));
          }
        : undefined,
    });

    // 413 is the bucket's file_size_limit refusing it.
    if (result.status === 413) return fail(`${failure} It's over the 50 MB limit.`);
    if (result.status < 200 || result.status >= 300) {
      console.warn(`Upload for ${path} returned ${result.status}: ${result.body}`);
      return fail(`${failure} Check your connection and try again.`);
    }
    return ok(null);
  } catch (cause) {
    // Same as uploadListingImage: the file API throws, and a picked file can
    // be gone from the cache by the time a retry runs.
    console.warn(`Upload failed for ${path}:`, cause);
    return fail(`${failure} Try picking it again.`);
  }
}

/*
* Def: removeMessageMedia
* Desc: Best-effort delete of an upload whose message never got written.
* Never throws and never reports -- the caller is already returning the
* failure that made this necessary, and an orphan only costs storage.
* Return: nothing.
*/
export async function removeMessageMedia(db: Db, path: string): Promise<void> {
  const { error } = await db.storage.from(PRIVATE_BUCKETS.messageMedia).remove([path]);
  if (error) console.warn(`Could not remove orphaned ${path}:`, error);
}

/** Storage remove() takes at most 1000 paths; a smaller batch keeps one
 *  sweep quick, and the next sweep picks up the rest. */
const CLEANUP_BATCH = 100;

/*
* Def: sweepMessageMediaCleanup
* Desc: Deletes chat media that remove_listing() queued in
* message_media_cleanup, then clears those rows. Best effort, like
* removeMessageMedia: a failure leaves the rows for the next sweep. A path
* remove() skips is already gone -- the cleanup policy always lets the
* seller delete it -- so its row is cleared too.
* Return: nothing.
*/
export async function sweepMessageMediaCleanup(db: Db): Promise<void> {
  const { data: queued, error: readError } = await db
    .from("message_media_cleanup")
    .select("path")
    .limit(CLEANUP_BATCH);

  if (readError) {
    console.warn("Could not read the media cleanup queue:", readError);
    return;
  }
  if (queued.length === 0) return;

  const paths = queued.map((row) => row.path);
  const { error: removeError } = await db.storage.from(PRIVATE_BUCKETS.messageMedia).remove(paths);
  if (removeError) {
    console.warn("Could not remove queued chat media:", removeError);
    return;
  }

  const { error: clearError } = await db.from("message_media_cleanup").delete().in("path", paths);
  if (clearError) console.warn("Could not clear the media cleanup queue:", clearError);
}

/*
* Def: signMessageMedia
* Desc: Signs a batch of attachment paths in one round trip. RLS decides
* which ones the caller may read; a refused path is simply absent from the
* result rather than failing the batch.
* Return: path -> signed URL, for the paths that signed.
*/
export async function signMessageMedia(
  db: Db,
  paths: string[],
): Promise<AsyncResult<Record<string, string>>> {
  if (paths.length === 0) return ok({});

  const { data, error } = await db.storage
    .from(PRIVATE_BUCKETS.messageMedia)
    .createSignedUrls(paths, SIGNED_URL_TTL);

  if (error) {
    console.warn("Could not sign message media:", error);
    return fail("Some photos couldn't load.");
  }

  const urls: Record<string, string> = {};
  for (const entry of data) {
    if (entry.path !== null && entry.signedUrl !== null) urls[entry.path] = entry.signedUrl;
  }
  return ok(urls);
}
