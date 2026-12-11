# `src`

The application. Four folders, and one rule that explains all of them.

Every screen below is built; `AGENTS.md`'s State section says where the project
stands.

## The rule: dependencies point downward

```
app/         routes and screens      → may import components, lib, types
components/  shared UI               → may import lib, types
lib/         client, auth, queries   → may import types
types/       domain types            → imports nothing
```

Nothing imports *upward*. `types/` knows nothing about React, so it survives a UI
rewrite untouched. Break the direction and you get a cycle, and cycles are how a
codebase stops being separable into parts.

**There is no `theme/`.** Styles are file-scoped `StyleSheet.create` blocks with
literal values, declared in the file that uses them. The values table lives in
`.claude/rules/design-rules.md`.

## What each folder is

| Folder | Holds | Read |
| --- | --- | --- |
| `app/` | The route table. Every file in it is a URL. | below |
| `components/` | Shared UI: inputs, cards, sheets, the header glyphs, and the two full-screen states that are not routes (`BootScreen`, `WelcomeOverlay`) | `components/README.md` |
| `lib/` | The Supabase client, auth, session, the query modules, hooks and pure helpers | `lib/README.md` |
| `types/` | Domain types and the generated schema | `types/README.md` |

## The route table

| File | URL | Is |
| --- | --- | --- |
| `_layout.tsx` | — | The root guard. Picks `(auth)` or `(tabs)` from the session, holds a mid-reset session on `change-password`, and names where a failed guard lands |
| `(auth)/_layout.tsx` | — | Shared auth chrome: white page, gutter, back chevron |
| `(auth)/sign-in.tsx` | `/sign-in` | Email and password |
| `(auth)/sign-up.tsx` | `/sign-up` | Username, campus email, password twice |
| `(auth)/verify.tsx` | `/verify` | The 6-digit code and resend, for sign-up or a password reset |
| `(auth)/forgot-password.tsx` | `/forgot-password` | Asks for the VIU address and emails a reset code |
| `(tabs)/_layout.tsx` | — | The floating tab pill with Create as a raised circle, the compass backdrop, and the bell and profile glyphs |
| `(tabs)/index.tsx` | `/` | Discover — the feed, search, filters, and the listing popup |
| `(tabs)/messages.tsx` | `/messages` | The inbox |
| `(tabs)/create.tsx` | `/create` | Post a listing |
| `(tabs)/saved.tsx` | `/saved` | Listings you have hearted |
| `(tabs)/uploads.tsx` | `/uploads` | Your own listings: edit, renew, remove |
| `conversation/[id].tsx` | `/conversation/:id` | One thread: messages, media, the ⋮ menu, handoff and rating |
| `edit/[id].tsx` | `/edit/:id` | Edit a listing's photos and fields |
| `profile.tsx` | `/profile` | Your own profile as others see it, with edit and settings |
| `user/[id].tsx` | `/user/:id` | Another student's profile |
| `edit-profile.tsx` | `/edit-profile` | Photo, username, campus, bio |
| `change-password.tsx` | `/change-password` | Change password; also the only route reachable mid password reset |
| `notifications.tsx` | `/notifications` | Messages and account notices, from the bell |

Routes outside `(tabs)` are root-level on purpose, so the tab bar hides.

**`(parentheses)` group files without adding a URL segment.** `(auth)/sign-in.tsx`
is `/sign-in`, not `/auth/sign-in`. The group exists to attach a layout.

**There is no `(auth)/index.tsx`,** deliberately — it would compete with
`(tabs)/index.tsx` for `/`. `(auth)/_layout.tsx` names `sign-in` as its anchor
instead, which decides the screen the group opens on and tells the back control
it is at the bottom of the stack. Since SDK 58 the guard fallback is named
outright with `redirectTo` in `_layout.tsx`, so it rests on neither the anchor
nor declaration order.

## Imports

Always the alias, never a long relative chain:

```ts
import { useSession } from "@/lib/verification";
import type { MyProfile } from "@/types";
import { getMyProfile } from "@/lib/queries/profiles";
```

Import from a folder's barrel (`@/types`, `@/lib/verification`), not from files
inside it, so the internal split stays free to change. `queries/` is the
exception and is imported per module.
