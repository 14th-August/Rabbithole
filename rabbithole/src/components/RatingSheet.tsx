/*
 * Date: 2026-12-10
 * RatingSheet (rate the other side of a completed sale, 1-5 stars) and RatingCard (its prompt in the thread).
 * Used by src/app/conversation/[id].tsx once both sides confirmed the handoff.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { FieldError } from "@/components/FieldError";

/** Brand, selected. A chosen star. */
const BRAND_SELECTED = "#023b8b";
/** Secondary text. The prompt line, and the card once rated. */
const TEXT_SECONDARY = "#4C5566";

const STARS = [1, 2, 3, 4, 5] as const;

/** Grows the 28pt pill's tap area to the 44pt floor, as HandoffBanner's. */
const PILL_HIT_SLOP = { top: 8, bottom: 8, left: 0, right: 0 };

/** What {@link RatingSheet} takes. */
export interface RatingSheetProps {
  visible: boolean;
  otherUsername: string;
  /** Sends the rating; resolves to a failure sentence, or null once recorded. */
  onSubmit: (rating: number) => Promise<string | null>;
  /** "Not now", the backdrop, or Done after a rating went in. */
  onDismiss: () => void;
}

/*
* Def: RatingSheet
* Desc: A slide-up sheet in ActionSheet's style: a title, five 44pt stars
* (each announced as "N stars" and `selected`), Submit and Not now. A rating
* is final, so after it lands the sheet thanks them and offers only Done.
* Return: the sheet.
*/
export function RatingSheet({ visible, otherUsername, onSubmit, onDismiss }: RatingSheetProps) {
  const insets = useSafeAreaInsets();
  const [rating, setRating] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDone, setIsDone] = useState(false);

  function handleDismiss() {
    if (!isSubmitting) onDismiss();
  }

  async function handleSubmit() {
    if (rating === 0 || isSubmitting) return;

    setIsSubmitting(true);
    setError(null);
    const failure = await onSubmit(rating);
    setIsSubmitting(false);

    if (failure !== null) setError(failure);
    else setIsDone(true);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleDismiss}>
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close rating"
          onPress={handleDismiss}
          style={styles.backdrop}
        />

        {/* Inline: the runtime safe-area inset. */}
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 24 }]}>
          <Text style={styles.title}>{isDone ? "Thanks" : `Rate ${otherUsername}`}</Text>
          <Text style={styles.prompt}>
            {isDone
              ? "Your rating is in."
              : `How was the sale with ${otherUsername}? Ratings are final once sent.`}
          </Text>

          <View style={styles.stars} accessibilityRole="radiogroup">
            {STARS.map((value) => (
              <Pressable
                key={value}
                onPress={() => setRating(value)}
                disabled={isDone || isSubmitting}
                accessibilityRole="radio"
                accessibilityLabel={value === 1 ? "1 star" : `${value} stars`}
                accessibilityState={{ checked: value === rating, selected: value === rating, disabled: isDone }}
                style={styles.star}
              >
                <Ionicons
                  name={value <= rating ? "star" : "star-outline"}
                  size={32}
                  color={styles.starIcon.color}
                />
              </Pressable>
            ))}
          </View>

          {error !== null ? <FieldError message={error} /> : null}

          {isDone ? (
            <Button label="Done" onPress={onDismiss} />
          ) : (
            <>
              <Button
                label="Submit rating"
                onPress={handleSubmit}
                isPending={isSubmitting}
                disabled={rating === 0}
              />
              <Button label="Not now" variant="ghost" onPress={handleDismiss} disabled={isSubmitting} />
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

/** What {@link RatingCard} takes. */
export interface RatingCardProps {
  otherUsername: string;
  /** The viewer's stars, or null while they haven't rated. */
  rating: number | null;
  onPress: () => void;
}

/*
* Def: RatingCard
* Desc: Above the composer once the sale is done: a "Rate X" pill that
* reopens the sheet after Not now, or, once rated, the stars they gave.
* Return: the pill or the rated line.
*/
export function RatingCard({ otherUsername, rating, onPress }: RatingCardProps) {
  if (rating !== null) {
    return (
      <View
        style={styles.cardRow}
        accessible
        accessibilityLabel={`You rated ${otherUsername} ${rating} of 5 stars`}
      >
        <Text style={styles.ratedText}>You rated {otherUsername}</Text>
        <Ionicons name="star" size={14} color={styles.ratedText.color} />
        <Text style={styles.ratedText}>{rating}</Text>
      </View>
    );
  }

  return (
    <View style={styles.cardRow}>
      <Pressable
        onPress={onPress}
        hitSlop={PILL_HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel={`Rate ${otherUsername}`}
        style={styles.pill}
      >
        <Ionicons name="star-outline" size={16} color={styles.starIcon.color} />
        <Text style={styles.pillLabel}>Rate {otherUsername}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    // Black at 40%, as ActionSheet.
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  sheet: {
    gap: 16,
    paddingHorizontal: 24,
    paddingTop: 24,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    // Card white.
    backgroundColor: "#FFFFFF",
  },
  title: {
    textAlign: "center",
    fontSize: 20,
    lineHeight: 26,
    fontFamily: "BodoniModa_600SemiBold",
    // Primary text.
    color: "#12161D",
  },
  prompt: {
    textAlign: "center",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  stars: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
  },
  star: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  starIcon: {
    // Not a layout style -- Ionicons takes a `color` prop, and this is where
    // the value it reads lives.
    color: BRAND_SELECTED,
  },
  cardRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 20,
    // The same 16 above / 8 below as HandoffBanner's pills.
    paddingTop: 16,
    paddingBottom: 8,
  },
  pill: {
    flex: 1,
    height: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: BRAND_SELECTED,
    // Card white.
    backgroundColor: "#FFFFFF",
  },
  pillLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: "Figtree_500Medium",
    color: BRAND_SELECTED,
  },
  ratedText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
});
