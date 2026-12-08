# Technical defaults

Stack-level rules. When a choice is not specified, these are the answer.
Loaded into every session via `AGENTS.md`.

## Platform

| Thing | Version | Notes |
| --- | --- | --- |
| Expo SDK | `^58.0.19` | Read https://docs.expo.dev/versions/v58.0.0/ before using any API |
| React Native | `0.88.0` | Strict types: `ColorValue` admits `null` and `number` |
| React | `19.3.0` | |
| TypeScript | `~6.0.3` | `strict: true` |
| Node | ≥ 22.13 | `^22.13 \|\| ^24.3 \|\| ^26 \|\| >=27`, per SDK 58 |

**Add dependencies with `npx expo install <pkg>`, never `npm install`.** Expo pins
packages to SDK-compatible ranges; hand-bumping a native module past the supported
range breaks the build in ways that surface at runtime, not install time. Upgrade
with `npx expo install --check`, never `npm update`.

## React

- **`reactCompiler` is enabled** (`app.json` → `experiments`). Do **not** write
  `useMemo`, `useCallback`, or `React.memo`, and do not comment about memoisation.
  The compiler handles it, and hand-memoising can defeat it.
- Follow the Rules of React strictly — no mutation during render, no conditional
  hooks. The compiler bails **silently** on violations, so a broken rule costs you
  the optimisation with no error to tell you.
- Function components with named exports. `export default function Screen()` for
  route files, because expo-router requires a default export per route.

## Routing

- `src/app/` **is** the route table. Every file in it is a URL; nothing else is.
- `_layout.tsx` arranges its directory and is not itself a route.
- `(group)/` adds no URL segment. `[id].tsx` is a dynamic segment.
- Import `Tabs` from **`expo-router/js-tabs`** — importing it from `expo-router`
  directly is deprecated. The subpath survived the SDK 58 router rework —
  `expo-router/js-tabs` is still in the package's exports map.
- `typedRoutes` is on, so route strings are checked against the tree. A missing or
  stale `.expo/` means route types will not resolve; `npx expo start` regenerates them.

## Imports

```ts
import { useSession } from "@/lib/verification";   // → src/lib/verification
import type { MyProfile } from "@/types";
import { getMyProfile } from "@/lib/queries/profiles";
import logo from "@/assets/images/logo-round.png";
```

Always the alias, never a long relative chain. Import from a folder's barrel
(`@/types`), not from files inside it (`@/types/listing`), so the internal split
stays free to change.

## Data conventions

These exist so the hand-written types and the eventual database agree without a
translation layer. Breaking one means writing a mapping layer, and mapping layers
fail silently.

- **Domain data types are `snake_case`**, mirroring database columns exactly.
  Component props and local view models are `camelCase`. The boundary: if the value
  came from or is going to the database, it is snake_case.
- **Money is integer cents** in a `*_cents` field, CAD. Never a float, never a
  pre-formatted string. `0` means free, not unpriced.
- **Timestamps are ISO 8601 strings**, never `Date` objects. That is what JSON
  carries and what PostgREST returns. Parse at render.
- **Nullable carries meaning.** `rating_avg: null` is "no reviews yet" and must not
  render as zero. `primary_image: null` is a listing with no photos — a real case.
- **Closed sets are unions**, not free text, so adding a member produces errors
  everywhere it must be handled.
- **No behaviour in `src/types`.** Types only. Formatters and validators go in `src/lib`.
- **Every new or recreated table, view or function states its grants.** Supabase's
  default privileges give `anon` and `authenticated` everything on a new object,
  so a migration revokes from `anon, public` (and `authenticated` where clients
  must not write) before granting exactly what is needed -- column-level for
  writes. Three holes so far came from leaving the defaults in place.

## Layering

```
src/app/        routes and screens
src/components/ shared UI
src/types/      domain types           ← no imports from anything but itself
src/lib/        client, queries, session
```

- **No screen calls `supabase` for data.** Screens read through
  `src/lib/queries/`, which is the single place the database is touched. Auth is
  the one exception: a screen passes the client to `signIn`/`signUp`/`signOut`,
  because those take it as an argument rather than importing the singleton.
- **There is no `src/theme`.** Styles are file-scoped `StyleSheet.create` blocks
  with literal values — see `design-rules.md`.

## Documentation

**`src/lib/verification/validation.ts` is the reference file.** Match it.

**File header on every file** — a dated block saying what it exports and where
that is used. Three or four lines, no more:

```ts
/*
 * Date: YYYY-MM-DD
 * <what this file exports, one line>
 * <where it is used, one line>
*/
```

**A labelled block above each function**, one to four lines of description:

```ts
/*
* Def: <what it is>
* Desc: <two to four lines on what it does, and the single non-obvious reason
* it is written that way>
* Return: <what comes back>
*/
```

A one-line `/** ... */` is fine for a constant, a prop, or a type whose name
nearly says it already. Reach for the labelled form when there is more than a
line to say.

**No rationale essays.** Not in a header, not above a function. No "the
alternative I rejected" paragraph, no doc cross-references, no restating a
constraint three ways. State it in a sentence; the long version belongs in
`ARCHITECTURE.md` or a folder `README.md`, which are read on demand.

**"Why" comments at non-obvious decisions**, never narration:

```ts
// BAD  — restates the code
// map over the listings
// GOOD — explains a decision the code cannot
// Denormalised from reviews; sorting the feed on a correlated subquery
// would need an index we don't have.
```

**A `README.md` in each `src/*` folder** saying what belongs there and what does not.

Prefer a precise type and a good name over prose. TypeScript is the documentation
that cannot go stale.

**The repo is mixed, deliberately.** This template arrived 2026-10-30. The
Discover feed, the formatters, `usePaged`, and the photo pipeline use it; roughly
25 older files still carry the previous convention (a prose module header with a
`Returns:` line, and TSDoc on every exported symbol). Convert a file when you are
already editing it. Converting as its own pass is not wanted.

## Style

Double quotes, 2-space indent, semicolons. `StyleSheet.create` at the bottom of
the file. Static layout in the StyleSheet, theme-dependent values inline.

## Not yet chosen

Do not introduce these without asking — each is an architectural decision, not a
dependency:

- State manager (Zustand / Redux / Jotai)
- Data fetching (TanStack Query / SWR)
- Forms and validation (react-hook-form / zod)
- Backend client (`@supabase/supabase-js` is planned, not installed)
- Anything payment-related — see `ARCHITECTURE.md`, deferred to v2 on purpose
