/*
 * Date: 2026-11-16
 * SearchField: the debounced keyword search box.
 * Used by Discover.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Field } from "@/components/Field";

/** Placeholder grey. The glyph and the invitation beside it are one thing. */
const PLACEHOLDER = "#9AA4B4";

/** How long typing has to stop before a search fires. Short enough that
 *  results follow the typing ("Calc" shows the calculus book as you type it),
 *  long enough not to send a request per keystroke. */
const DEBOUNCE_MS = 250;

/** What {@link SearchField} needs. */
export interface SearchFieldProps {
  /** Committed, trimmed query. Fires once per pause in typing and
   *  immediately on submit -- never mid-keystroke. */
  onSearch: (query: string) => void;
}

/*
* Def: SearchField
* Desc: Owns its own text so keystrokes render with no lag, and a debounce
* timer so typing doesn't fire a request per character. Submitting commits
* immediately, bypassing the wait.
* Return: the search box.
*/
export function SearchField({ onSearch }: SearchFieldProps) {
  const [text, setText] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // "Clear filters" remounts this box; a timer left running would fire the
  // old text into the cleared feed a moment later.
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  function handleChangeText(value: string) {
    setText(value);

    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => onSearch(value), DEBOUNCE_MS);
  }

  function handleSubmit() {
    if (timer.current !== null) clearTimeout(timer.current);
    onSearch(text);
  }

  return (
    // Field's own style prop lands on its inner pill, not its 100%-wide
    // wrapper, so flexing it in the controls row has to happen out here.
    <View style={styles.slot}>
      <Field
        placeholder="Search listings"
        value={text}
        onChangeText={handleChangeText}
        onSubmitEditing={handleSubmit}
        returnKeyType="search"
        leading={<Ionicons name="search" size={18} color={styles.glyph.color} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    flex: 1,
  },
  glyph: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: PLACEHOLDER,
  },
});
