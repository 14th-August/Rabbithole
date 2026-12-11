# Rabbithole — agent instructions

A student marketplace for Vancouver Island University — textbooks and second-hand
items, traded between students on one campus. Expo SDK 58 / React Native /
TypeScript, targeting iOS, Android, and web from one codebase.

## Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v58.0.0/ before
writing any code. SDK 58 changed enough that model memory and most tutorials are
actively wrong about it — the project moved 57 to 58 on 2026-10-24, and React
Native went 0.86 to 0.88 with it.

## Rules

These load into every session. Follow them.

@.claude/rules/workflow.md
@.claude/rules/technical-defaults.md
@.claude/rules/design-rules.md

## Where things are

The git repository root is `Rabbithole/`; the Expo app lives in the nested
`rabbithole/` directory, which is where all paths below are rooted.

| Path | Holds |
| --- | --- |
| `src/app/` | The route table. Every file in it is a URL. |
| `src/components/` | Shared UI: inputs, sheets, cards, the header glyphs. Read `src/components/README.md`. |
| `src/types/` | Domain types, plus the generated schema. Read `src/types/README.md`. |
| `src/lib/` | Supabase client, auth, session, queries. Read `src/lib/README.md`. |
| `supabase/` | Migrations, seed, email templates, checks. `README.md` is the runbook, `SCHEMA.md` the map. Run the CLI from `rabbithole/`. |
| `.claude/rules/` | The standards imported above. |
| `.claude/agents/` | The eleven routed in `workflow.md`'s delegation table. Read `.claude/agents/README.md`. |
| `.claude/skills/` | `/daily-brief`, `/verify`. |
| `../ARCHITECTURE.md` | v1/v2 system design. **Gitignored** — local only, and absent in a worktree. |

There is no `src/theme`. Styles are file-scoped `StyleSheet.create` blocks with
literal values — see `design-rules.md`.

## State

**Feature-complete for V1 as of 2026-12-10; the work now is testing and release.**
The plan of record is: tests (pgTAP for the database, then unit, query-layer and
Maestro end-to-end), GitHub Actions CI, a staging project, then EAS builds and the
stores. Post-V1 candidates, in order: push notifications, a moderation console,
textbook features.

- **Auth** — sign-up with an emailed 6-digit code, the server-side `@my.viu.ca`
  gate (`before_user_created`), sign-in, the five-day staleness policy, forgot
  password (an emailed code, then a forced new password), change password, and
  account deletion.
- **The signed-in app** — five tabs, all built. Discover is the feed with search,
  filters and the listing detail popup; Messages is the inbox, with threads at
  `conversation/[id]`; Create posts a listing; Saved holds hearted listings;
  Uploads is your own listings with edit (`edit/[id]`), renew and remove.
  Profiles, notifications and the handoff-then-rate flow sit above the tabs.
- **The database** — 13 public tables, RLS, triggers, views; `supabase/SCHEMA.md`
  is the map. `user_devices` is unused, kept for push notifications.
  `src/types/database.ts` is generated from it and in sync. Hosted has every
  migration.
- **Tests** — none automated yet. `supabase/checks/rls.sql` is a hand-run
  permission check; `test-engineer` sets up the harness when that work starts.
- **Launch blockers outside the code** — Resend has no verified domain, so hosted
  email reaches only the owner's address; the hosted email templates and rate
  limit are set by hand (`supabase/README.md`, the dashboard checklist).
