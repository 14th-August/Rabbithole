/*
 * Date: 2026-11-15
 * groupMessages: clusters consecutive same-sender messages and marks where a
 * day/gap divider belongs.
 * Used by src/app/conversation/[id].tsx.
*/

import type { Message } from "@/types";

import { formatClockTime, formatDayDivider } from "./format";

/** Same-sender messages within this window cluster into one visual group --
 *  corners tighten on the shared edge, and only the last one anchors an
 *  avatar. */
const CLUSTER_WINDOW_MS = 5 * 60_000;

/** A same-day gap past this gets its own divider -- long enough that "what
 *  time was that" is worth answering again. */
const DIVIDER_GAP_MS = 30 * 60_000;

/** One message, plus where it sits in its cluster and whether a divider
 *  precedes it. */
export interface MessageGroup {
  message: Message;
  isGroupStart: boolean;
  isGroupEnd: boolean;
  /** Text for a divider rendered above this message, or null for none. */
  dividerLabel: string | null;
}

/*
* Def: groupMessages
* Desc: Walks a thread in order and decides, for each message, whether it
* starts or ends a same-sender cluster, and whether a divider belongs above
* it -- a day label on a calendar-day change, a clock time on a same-day gap
* past DIVIDER_GAP_MS. The first message always gets a divider: there is no
* previous message to compare it to, so it is treated as a day change.
* Return: one MessageGroup per message, same order and length as the input.
*/
export function groupMessages(messages: Message[]): MessageGroup[] {
  return messages.map((message, index) => {
    const previous = messages[index - 1] ?? null;
    const next = messages[index + 1] ?? null;

    const gapBefore =
      previous === null
        ? null
        : new Date(message.created_at).getTime() - new Date(previous.created_at).getTime();
    const gapAfter =
      next === null
        ? null
        : new Date(next.created_at).getTime() - new Date(message.created_at).getTime();

    const isGroupStart =
      previous === null ||
      previous.sender_id !== message.sender_id ||
      (gapBefore ?? 0) > CLUSTER_WINDOW_MS;

    const isGroupEnd =
      next === null ||
      next.sender_id !== message.sender_id ||
      (gapAfter ?? 0) > CLUSTER_WINDOW_MS;

    const dayChanged = previous === null || isNewCalendarDay(previous.created_at, message.created_at);

    const dividerLabel = dayChanged
      ? formatDayDivider(message.created_at)
      : (gapBefore ?? 0) > DIVIDER_GAP_MS
        ? formatClockTime(message.created_at)
        : null;

    return { message, isGroupStart, isGroupEnd, dividerLabel };
  });
}

function isNewCalendarDay(previousIso: string, iso: string): boolean {
  const a = new Date(previousIso);
  const b = new Date(iso);
  return (
    a.getFullYear() !== b.getFullYear() || a.getMonth() !== b.getMonth() || a.getDate() !== b.getDate()
  );
}
