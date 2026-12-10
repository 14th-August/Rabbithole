# `src/components`

Shared UI. A component earns a place here on its **second** use, not its first.

## What belongs

Presentational pieces reused across more than one screen, and full-screen states
that are not routes — `BootScreen` is the latter: the app shows it while
`SessionProvider` resolves, and it has no URL.

Everything here declares its own styles in a file-scoped `StyleSheet.create`
block and takes its content through props. A component that imports from
`src/lib/queries/` is a screen wearing the wrong hat; move the fetch up to the
route and pass the data down.

Fifteen live here. `Button`, `Field` and `FieldError` are shared by all three auth
screens; `Chips`, `Select` and `PhotoPicker` are the Create form's inputs;
`FilterSheet` is Discover's; `ListingCard`, `FeedSkeleton` and `SaveButton` build the
grid that Discover and Saved both render; `ScreenHeader` is the pinned top header
every tab screen wears; `MessageBox` is one conversation row in Messages; and
`BootScreen` and `WelcomeOverlay` are full-screen states with no URL. `WelcomeOverlay` is the one exception to the no-lib rule — it reads
`consumeWelcome` itself, because whether a greeting is owed is its own question
to answer rather than a prop three callers would have to thread.

## What does not

- **Anything used once.** It lives in the screen that uses it until a second
  caller appears. Premature extraction is how a components folder fills with
  wrappers nobody can name.
- **Routes.** Those are files in `src/app/`, and only files in `src/app/`.
- **A shared style module.** Styles are file-scoped on purpose — a repeated
  colour literal is the convention here, not a duplicate to extract.
- **Domain types.** They belong in `src/types` and are imported from the barrel.

## Current contents

| Component | Purpose |
| --- | --- |
| `BootScreen` | Branded launch placeholder, colour-matched to the native splash so the handover is invisible. |
| `Button` | The pill button, in `primary` (filled brand) and `ghost` (text-only) variants. Owns the disabled and in-flight treatments. |
| `Field` | The pill text input. Owns the geometry, the error colouring, and placing the message beneath. Takes an optional `trailing` accessory. |
| `FieldError` | One line of danger-coloured text with an alert icon, announced to screen readers. Used both against a field and, on its own, for form-level failures. |
| `Chips` | Two row-of-pills controls: `ChipPicker` chooses one, `ChipToggles` chooses any. Share a pill and nothing else. |
| `Select` | The pill that opens a bottom sheet of options. Owns its loading, empty and disabled states, because a spot list cannot populate until a campus is chosen. Pass `icon` for a 44pt icon trigger instead of the labelled pill. |
| `FilterSheet` | Discover's funnel button and the two-level sheet behind it: an overview of four rows with their current values, drilling into campus, category, price and recency. Owns the campus list and the sort options; takes the categories as data. |
| `ListingCard` | One listing in a two-column grid: photo under a condition chip and a save heart, then the title with campus and price beneath, outlined in the selected blue. Takes a resolved image URL and a save handler — it never reaches for the client. |
| `ListingDetailSheet` | The centred popup a card opens, per the card wireframe: close button and title, swipeable photos, the seller's avatar, name and price, then the details scrolling between two rules, and a static footer — Message Seller, or the owner's Edit / Renew / Remove stacked on Uploads. Takes resolved photo and avatar URLs. |
| `FeedSkeleton` | The grid's loading state, four cards in two rows. Pass `inset={false}` when a list already supplies the grid padding. |
| `SaveButton` | The heart over a listing photo. A 28pt circle with a `hitSlop` to the 44pt floor, so it clears the tap-target minimum without breaking its height parity with the condition chip. |
| `PhotoPicker` | The photo well. Camera or library, a cap passed in as a prop, cover badge on the first. Holds nothing — the screen owns the array. |
| `ScreenHeader` | The pinned top header every tab screen wears — the title row, clearing the bell and profile glyphs `(tabs)/_layout.tsx` floats over every screen. Takes an optional `children` for controls beneath the title, the way Discover's filter and search sit under it. |
| `MessageBox` | One conversation row in the Messages inbox — full width, edge to edge, not a bordered card. Avatar, username and last message on the left; the listing title and date on the right. UI only so far — `onPress` is accepted but unused until a thread screen exists. |
| `ActionSheet` | Every options menu: a slide-up sheet with the options in one rounded card and Cancel in its own card beneath (Wireframes 2). Takes the options as data, plus an optional note and error; a second step swaps the options rather than stacking a second Modal. |
| `ProfileView` | A profile's body (Wireframes 2): avatar with presence dot, username, campus pill, three stats (available items, member since, rating), the bio box, and a sideways row of `ListingCard`s. Presentational; `ProfileSkeleton` is its loading state. |
| `ProfileSettingsSheet` | The gear's `ActionSheet`: Change password (opens `/change-password`), Sign out, Delete account (with a confirming step). Uses `useAccountActions`. |
| `NotificationBell` / `ProfileGlyph` | The top-right pair, shared by the tab layout and `HeaderGlyphs`: the brand-blue bell with its live red unread count, and the signed-in user's own avatar (the person glyph when there is no photo). |
| `HeaderGlyphs` | Floats `NotificationBell` and `ProfileGlyph` on screens pushed above the tabs. |
| `RatingSheet` / `RatingCard` | Rating the other side of a completed sale, 1-5 stars, final once sent: the slide-up sheet, and the thread's "Rate X" pill that becomes "You rated X ★N". |
| `ConversationMenu` | A thread's ⋮ options, on `ActionSheet` — see details, see profile, mute, mark sold/received, report — and the report-reason step it swaps to (Cancel there is Back). Presentational; the screen owns every action. |
| `MediaViewer` | A chat photo or video full screen. Mounts its one video player only while a video is open, so a thread never holds more than one native decoder. |
| `MessageActionSheet` | The `ActionSheet` a long-press on your own message opens: Edit (text only), Remove, Cancel; past 15 minutes, only a note and Cancel. Presentational. |
| `HandoffBanner` | The thread's "Have you sold / received this item?" strip, and `HandoffStatus`, the notice at the top of the chat. Presentational; the stage comes from `handoffStage` in `lib/utils`. |

## Closed gap

`Field` and `Button` landed together and the three auth screens were migrated
onto them, retiring the `fieldStyle` object literal that had been defined once
per screen and the tap-target button block that appeared four times between them.

Two things that fell out of the extraction and are worth keeping:

- **The pill's border is always present, never added on error.** It sits at
  `colors.surfaceSunken`, matching the fill, so it is invisible at rest. An error
  recolours it rather than introducing it — adding a border would grow the field
  by a pixel and nudge everything below it.
- **`ghost` recolours where `primary` dims.** Halving the opacity of small text
  fails contrast, so a disabled text-only button moves to `colors.text.tertiary`
  instead of inheriting the filled pill's `opacity: 0.5`.

## A deliberate exception to the second-use rule

`Chips`, `Select` and `PhotoPicker` landed with **one** screen using them, which the rule at the top of this
file says should have kept it inside `create.tsx`. That was a decision, not an
oversight, and the reason is worth keeping:

Create needs five selection controls and a photo well, and this repo had none. Built inline, the
screen is back over 700 lines — the exact shape that was deleted on 2026-10-18
for being too large to follow. Splitting the controls out is what keeps the
screen readable, so the cost the rule exists to prevent is smaller here than the
cost of obeying it.

The rule still holds everywhere else. If a second caller never appears for one of
them, folding it back into the screen is a small, honest change — not a
migration. `Select` was the least likely to need that, and on 2026-10-30 it got
its second caller exactly where this predicted: the Discover campus filter. That
is what the `icon` prop is for — a labelled pill beside a search field would eat
the row, and the sheet below it is unchanged.

`FilterSheet` is the same exception for the same reason, taken on 2026-11-02. It
has one caller and will likely only ever have one, but `(tabs)/index.tsx` was
already past 600 lines and the sheet is another 400 — inline, Discover lands in
the same over-700 shape Create was split to avoid. It is **not** a `drillDown`
mode on `Select`, on the `ChipPicker`/`ChipToggles` precedent below: its value is
three fields with three setters against `Select`'s `T | null` and one
`onChange`, its overview rows are buttons rather than radios, and choosing
returns to a parent panel instead of closing. It copies `Select`'s sheet chrome
rather than sharing it, which is what the no-shared-styles rule asks for.

**`ListingCard` and `FeedSkeleton` moved here on 2026-11-03**, when the Saved tab
became the second grid — which is exactly the trigger the paragraph below
predicted. `SaveButton` came out of `ListingCard` in the same change, because the
heart stopped being decoration and started writing. The prediction, kept because
it was right:

> `ListingCard` and `FeedSkeleton` are local to `(tabs)/index.tsx` for now, per
> the rule at the top. `ListingCard` earns a place here the moment Saved or
> Uploads renders a grid, which is the next feature — expect the move, do not
> pre-empt it.

Two things that fell out of building them:

- **`ChipPicker` and `ChipToggles` are separate components, not one with a
  `mode` prop.** Their value is `T | null` versus `readonly T[]`, their callback
  signature differs, and their screen-reader role is `radio` versus `checkbox`.
  A shared component would have been three conditionals wearing a trench coat.
- **A chosen chip shows a checkmark, not just a blue fill.** `design-rules.md`
  forbids encoding meaning in colour alone, and the glyph reads the colour back
  from the label's style entry so the two cannot drift apart.

`MessageBox` is the same exception again, taken on 2026-11-09. It has one
caller (`messages.tsx`, against mock props) and the rule at the top would
have kept it inline until a second screen needed it — but Messages is where
the real inbox is being built out feature by feature, and this is the first
piece of it. It's in the same position `Chips` and `Select` started from:
expect a second caller once a conversation can actually be opened from a
listing detail screen, not before.

## `ScreenHeader` landed on 2026-11-09

The pinned header — `paddingTop: insets.top + 8`, a `titleRow` reserving
`paddingRight: 88` to clear the bell and profile glyphs — was a literal
copied into `index.tsx`, `saved.tsx` and `create.tsx`, each with its own
`header`/`titleRow`/`title` StyleSheet entries saying the same thing. Giving
Messages and Uploads real screens made it five copies of the identical block,
past the second-use bar this file already applies to everything else, so it
moved here rather than becoming a sixth and seventh copy.

This is **not** the same call as the "no shared style module" rule in
`design-rules.md` — that rule is about a repeated *colour literal*, which
stays cheap to duplicate because it is one line. This was a repeated
*structural* block (geometry, an inset calculation, and the JSX nesting it
sits in), where a dimension change — bigger glyphs, a different gutter —
meant finding and editing five files identically and trusting none were
missed. `ScreenHeader` is still a component each screen imports and renders,
not a theme or a context; it does not change what the no-shared-style-module
rule forbids.

## `lineHeight` belongs to multiline inputs only

`Field` applied `lineHeight` to every `TextInput` through its type scale, and
every field in the app sat a few points low once it had been typed into and
blurred. It read as a `Field` bug and it was a React Native one:

- A **focused** input is laid out by the platform's text editor, a **blurred**
  one by React Native. They disagree about where glyphs sit inside a line box
  taller than the glyphs need — so the shift only appears after you finish
  typing, which is what makes it hard to attribute.
- On a **single line** `lineHeight` buys nothing. There is no second line for
  leading to separate, so the taller box is pure offset.
- On **multiline** it is required: without it, wrapped lines touch.

So `TEXT_SIZES` carries size and weight, `LINE_HEIGHTS` carries leading, and
only `multiline` fields get the second one. Two rules fall out, and both have
bitten already:

- **Anything placed in the pill beside the input — a `leading` currency symbol,
  a `trailing` glyph — must not set `lineHeight` either.** Matching the input
  means matching its *absence*.
- **`includeFontPadding: false` goes on both halves or neither.** Android
  reserves font padding on a `Text` and a `TextInput` alike; switching it off on
  one of the two makes the misalignment symmetrical rather than removing it.
