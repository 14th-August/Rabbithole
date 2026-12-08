/*
 * Date: 2026-10-27
 * FieldError: the inline message belonging to one input.
 * Used by Field for its own errors, and standalone for form-level failures.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { StyleSheet, Text, View } from "react-native";

/** Props for {@link FieldError}. */
interface FieldErrorProps {
  /** What to fix, as a sentence. Not an error code. */
  message: string;
}

/*
* Def: FieldError
* Desc: One line attached to the field it is wrong about -- distinct from the
* form-level banner above a submit button.
* Return: an icon-and-text row, announced to screen readers on appearance.
*/
export function FieldError({ message }: FieldErrorProps) {
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={styles.row}
    >
      <Ionicons name="alert-circle" size={14} color={styles.text.color} />
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
    paddingHorizontal: 16,
    gap: 4,
  },
  text: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: "#DC2626",
  },
});
