/*
 * Date: 2026-11-03
 * SavesProvider: one save-state instance shared by every grid that shows a heart.
 * Mounted in src/app/(tabs)/_layout.tsx; read through useSaves().
*/

import { createContext, useContext, type ReactNode } from "react";

import { useSaveToggle, type SaveToggle } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/verification";

/*
* Undefined rather than a default value, so a card rendered outside the
* provider throws instead of silently holding its own private state -- which
* is the bug this provider exists to fix.
*/
const SavesContext = createContext<SaveToggle | undefined>(undefined);

/*
* Def: SavesProvider
* Desc: Holds the save overrides once, above the tabs. Discover and Saved stay
* mounted at the same time -- expo-router v58 hides an unfocused tab with
* React's Activity rather than unmounting it -- so a hook called in each screen
* gives two maps that never see each other. One instance up here is the fix.
* Return: the provider.
*/
export function SavesProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const saves = useSaveToggle(supabase, session?.user.id ?? null);

  return <SavesContext.Provider value={saves}>{children}</SavesContext.Provider>;
}

/*
* Def: useSaves
* Desc: The shared save state. Read it in the component that renders a heart
* rather than threading it through a FlatList's renderItem: FlatList is a
* PureComponent, reactCompiler gives an inline renderItem a stable reference,
* and a prop that changes without `extraData` would not reach the cell. Context
* crosses that boundary by design.
* Return: the one SaveToggle for the whole tab group.
*/
export function useSaves(): SaveToggle {
  const saves = useContext(SavesContext);

  if (saves === undefined) {
    throw new Error("useSaves must be used inside a <SavesProvider>.");
  }

  return saves;
}
