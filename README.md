# Rabbithole

A student marketplace for **Vancouver Island University**. Students buy, sell and
give away textbooks and second-hand items to each other, on one campus, and settle
in person.

Built with [Expo](https://expo.dev) SDK 58 and React Native 0.88, for iOS, Android
and web from one codebase, on a [Supabase](https://supabase.com) backend.

## What it does (V1)

- **VIU-only accounts.** Sign-up is limited to `@my.viu.ca` addresses, enforced on
  the server, and confirmed with a 6-digit emailed code. Forgot password sends a
  code too, then makes you choose a new password.
- **Discover.** A feed of listings with search and filters (campus, category,
  price, recency), and a detail popup for each listing.
- **Selling.** Post a listing with up to four photos. Edit it, reorder its photos,
  renew it or remove it from Uploads.
- **Saved.** Heart a listing to come back to it.
- **Messages.** One thread per buyer and listing, with photos and videos, edits,
  removals and mute. Once both sides have messaged, each confirms the handoff, and
  then they rate each other.
- **Profiles.** Avatar, bio, campus, presence, and ratings from completed sales.
- **Safety.** Report someone from a conversation, which blocks them in the same
  step. Delete your own account.

Payments are deliberately out of scope: V1 settles in person.

## How it fits together

There is no custom API server. The app talks to Supabase directly through
`supabase-js`, and **row-level security is the authorization layer**. Every rule
about who may read or write a row is a database policy, a trigger or a
`security definer` function. One Auth hook, `before_user_created`, rejects
sign-ups that are not from `@my.viu.ca`.

| Where | What | Read |
| --- | --- | --- |
| `rabbithole/src/` | The app: routes, components, queries, types | `rabbithole/src/README.md` |
| `rabbithole/supabase/` | Migrations, seed, email templates, checks | `rabbithole/supabase/README.md`, `SCHEMA.md` |
| `rabbithole/.claude/` | Rules and agents for Claude Code sessions | `rabbithole/AGENTS.md` |

## Running it locally

**Requirements:** Node.js 22.13+, Docker Desktop, and an emulator, a simulator, or
a phone running a development build.

> [!IMPORTANT]
> **Run every command from `rabbithole/`, never from the repository root.** The
> Supabase CLI names its Docker stack after the folder. Run from the root, it
> starts a second, empty stack that collides with the real one.

```bash
cd rabbithole
npm install
npx supabase start                   # local Supabase in Docker
npx supabase db reset                # every migration, then the seed
node supabase/seed-storage.mjs       # the seed listings' photos
cp .env.example .env                 # fill in from `npx supabase status`
npx expo start
```

On a physical phone, use your computer's LAN IP in `.env` (`http://192.168.x.x:54321`),
not `localhost`.

### Test accounts

The seed creates five confirmed accounts. **All of them use the password `rabbithole`.**

`maya.chen` (the fullest account), `devon.okafor`, `alex.reid`, `priya.raman`,
`sam.whitmore`, each `@my.viu.ca`.

### Local URLs

| Service | URL |
| --- | --- |
| API | http://localhost:54321 |
| Studio | http://localhost:54323 |
| Mailpit (sign-up and reset codes land here) | http://localhost:54324 |
| Postgres | `postgresql://postgres:postgres@localhost:54322/postgres` |

### Scripts

| Script | What it does |
| --- | --- |
| `npm start` | The Metro dev server |
| `npm run android` / `npm run ios` | A native build on an emulator or simulator |
| `npm run web` | The web target |
| `npm run lint` | `expo lint` |
| `npx tsc --noEmit` | Type-check |

Add or upgrade dependencies with `npx expo install`, never `npm install <pkg>` or
`npm update`. Expo pins them to SDK-compatible versions.

## License

[MIT](LICENSE)
