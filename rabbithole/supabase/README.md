# `supabase`

The backend: every migration, the seed, the email templates, and the checks. The
schema map is `SCHEMA.md`; this file is the runbook.

**Run every command from `rabbithole/`, never the repo root.** The CLI names its
Docker stack after the folder, so from `Rabbithole/` it starts a second, empty stack
that collides with the real one on port 54322 and can tear the healthy one down.

| Path | Holds |
| --- | --- |
| `migrations/` | The source of truth. Each file carries its own reasoning inline. |
| `seed.sql` | Local test data. Deliberately awkward (a free item, a photoless listing, a null rating). Do not tidy it. |
| `seed-storage.mjs` | Uploads the seed listings' photos. `seed.sql` can write rows but not Storage objects. |
| `templates/` | The sign-up (`confirmation.html`) and reset (`recovery.html`) emails. |
| `checks/rls.sql` | Hand-run permission checks: read the header for how to run them and how many errors to expect. |
| `config.toml` | The local stack. Not pushed to the hosted project. |

## The loop

```bash
npx supabase start                    # local stack; needs Docker running
npx supabase db reset                 # replay every migration, then seed.sql
node supabase/seed-storage.mjs        # after every reset
npx supabase migration up             # apply new migrations without a reset
npx supabase gen types typescript --local > src/types/database.ts

npx supabase db push --remote --dry-run    # preview what hosted would get
npx supabase db push --remote --yes        # apply it
npx supabase migration list --remote       # local and hosted side by side
```

The CLI targets the **local** stack unless you pass `--remote`. `npx supabase login`
and `link` need an interactive terminal, so run them yourself, not from a Claude
session.

## The hosted dashboard checklist

These are clicks, not code, so none of them is in version control and any can
silently regress. Re-check after a project restore.

- [ ] **Auth → Providers → Email:** enabled, *Confirm email* on.
- [ ] **Auth → Hooks → Before User Created:** enabled, pointed at
      `public.before_user_created_viu_gate`. This is the only authoritative part of
      the `@my.viu.ca` gate; Supabase has no allowed-domains setting.
- [ ] **Auth → Email Templates:**
      - *Confirm signup*: paste `templates/confirmation.html`.
      - *Reset Password*: paste `templates/recovery.html`, with the subject
        "Your Rabbithole reset code".

      Both must send `{{ .Token }}`, not a link.
- [ ] **Auth → SMTP Settings:** Resend, host `smtp.resend.com`, **port 587** (465
      hangs GoTrue until a 504), username `resend`, password the API key.
- [ ] **Resend → Domains:** a verified sending domain. **Until there is one, Resend
      delivers only to the account owner's address**, and every other sign-up
      fails silently.
- [ ] **Auth → Rate Limits:** raise the emails-per-hour limit above the default.

### Proving the gate works

A passing sign-up in the app proves nothing, because the client regex stops a bad
address first. Test from outside it:

```bash
curl -X POST "$SUPABASE_URL/auth/v1/signup" \
  -H "apikey: $SUPABASE_KEY" -H "Content-Type: application/json" \
  -d '{"email":"someone@gmail.com","password":"test12345"}'
```

Expect a **403** with the hook's message. A `200` means the gate is off.

## Expected differences from hosted

`npx supabase config diff` is only useful while its output is signal. These
differences are expected. **Do not `config push` to close them**: it would carry
local workarounds up to production.

| Difference | Why |
| --- | --- |
| `auth.email.max_frequency` local `1s` | Fast resends for testing. Hosted is 1 minute, and the resend countdown respects that. |
| `auth.rate_limit.email_sent` local `30` | Agents and tests exhaust a low limit in minutes. |
| `auth.email.smtp` local `enabled = false` | Local mail goes to Mailpit (http://localhost:54324). |
| `analytics`, `storage.vector`, `edge_runtime` off locally | Windows/Docker workarounds, and unused. Never push. |
| `db.pooler.*`, `auth.mfa.*`, `storage.image_transformation` | Hosted defaults, inert here. |

## Gotchas, learned the hard way

- **`supabase start` exits 0 even when it fails.** Read the last line. The first run
  on a fresh volume often times out during `initdb`; run it again.
- **Docker memory.** The stack is tight at about 4 GB. If health checks time out,
  raise Docker Desktop's memory before disabling anything.
- **A seeded account 500s at sign-in ("Database error querying schema")** when a
  hand-written `auth.users` insert leaves a token column NULL. `seed.sql`
  coalesces them; keep that pass if you add a user.
- **A new or recreated view or function gets every privilege by default.** Revoke
  from `anon, public` (and `authenticated` where clients must not write), then grant
  exactly what is needed. Three security holes came from leaving the defaults.
