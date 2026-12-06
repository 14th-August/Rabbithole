/*
 * Date: 2026-11-16
 * OverlayProvider: whether a screen currently has a full-screen sheet open.
 * Mounted in src/app/(tabs)/_layout.tsx; read by its own bell and profile glyphs.
*/

import { createContext, useContext, useState, type ReactNode } from "react";

/** What a screen reports, and what the floating glyphs read back. */
export interface OverlayState {
  isOpen: boolean;
  setOpen: (isOpen: boolean) => void;
}

/*
* Undefined rather than a default value, so a caller outside the provider
* throws instead of silently reading a stub that never reflects any screen.
*/
const OverlayContext = createContext<OverlayState | undefined>(undefined);

/*
* Def: OverlayProvider
* Desc: Holds one instance above the tabs, not inside each screen -- the bell
* and profile glyphs float in (tabs)/_layout.tsx, outside every screen's own
* tree, so a screen's bottom sheet (nested deep inside Tabs) can never out-rank
* them in paint order on its own. This is the signal that lets the glyphs step
* aside instead, since the sheet cannot step over them.
* Return: the provider.
*/
export function OverlayProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);

  return <OverlayContext.Provider value={{ isOpen, setOpen }}>{children}</OverlayContext.Provider>;
}

/*
* Def: useOverlay
* Desc: The shared overlay flag. A screen calls `setOpen` when its own sheet
* opens or closes; the glyphs read `isOpen` to hide themselves meanwhile.
* Return: the one OverlayState for the whole tab group.
*/
export function useOverlay(): OverlayState {
  const overlay = useContext(OverlayContext);

  if (overlay === undefined) {
    throw new Error("useOverlay must be used inside an <OverlayProvider>.");
  }

  return overlay;
}
