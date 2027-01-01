# Maintaining Fogroll

How the game data is kept current, how the site deploys, and how the helper is built and
released. The server itself is covered in [deploy/README.md](../deploy/README.md).

## The game data

`pnpm sync` fetches game data from [dbd.tricky.lol](https://dbd.tricky.lol/api/), validates it,
turns it into Fogroll's own format and writes these files to `generated/`:

| File               | What it is                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `snapshot.json`    | Every character, perk, item, power, add-on, offering, map and DLC, in the format defined in [`packages/schema`](../packages/schema/src/index.ts) |
| `languages/*.json` | The names and perk texts in the game's other languages (below)                                                                                   |
| `manifest.json`    | Game version, generation time and counts, for the app to show cheaply                                                                            |
| `report.md`        | What changed since the last snapshot, plus errors and warnings to look at                                                                        |

It is polite to the API: it asks for the version list and what the game has switched off first, and
asks for the rest only if one of those changed. Otherwise it uses the answers it saved last time in
`.cache/raw/`. It sends one request at a time and backs off when rate limited.

It **fails closed**. If upstream data looks broken (a missing field, a character without three
perks, a killer without a power, a collection that shrank by more than 5% since the committed lock),
it writes the report but keeps the previous snapshot. An add-on, item or offering with a rarity, role
or killer it doesn't know yet is only left out, with a warning, so that it doesn't hold up the rest.
If the game really has lost that many entries, set their counts in `data/lock.json` to the new ones
by hand, then run `pnpm sync`.

| Command             | Use                                                                    |
| ------------------- | ---------------------------------------------------------------------- |
| `pnpm sync`         | Normal run; leaves the files alone if the data comes out the same      |
| `pnpm sync --force` | Download everything and write the files again, even if nothing changed |
| `pnpm sync:offline` | Rebuild from the answers saved in `.cache/raw/` (no network)           |

`generated/` and `.cache/` hold Behaviour's game data and are never committed. What is committed
is `data/lock.json`, which `pnpm sync` also writes: the game version, counts, a hash of the
snapshot's content, and which translations there are. It names the data without containing any, so
a change to it is what a reviewer sees, and a deploy can check it shipped exactly that data. A
change to the overrides or to `packages/sync` can change the data too: run `pnpm sync` afterwards
and commit the new lock with it, or the deploy stops.

The website copies the snapshot and the translations into its build with a content hash in their
names, and writes `helper/latest.json`, which tells installed helpers which files are current.

### Other languages

The names of characters, chapters, perks, items, powers, add-ons and offerings, and the perk texts,
also come in nine of the game's other languages, from the same upstream lists. Fogroll's own words
are in English only. The website starts in the browser's language and the helper in the game's; both
have a list to pick another.

- **They never stop a sync.** A list that can't be had keeps its last copy, and what's missing shows
  in English. The report's Translations table says what that is. In the lock a language with lists
  from before the last update is `behind`; once a later sync has them all, it opens a PR.
- **The game has more than upstream.** Italian, Thai, Turkish, Simplified Chinese and Latin American
  Spanish come back in English, which the sync notices and refuses. When upstream has one, add it to
  `LANGUAGES` in [`packages/schema/src/languages.ts`](../packages/schema/src/languages.ts), and its
  words to `words.json` (below). A new script also needs its fonts in `packages/theme/theme.css` and
  its letters' widths in `packages/theme/names.ts`, which long names are fitted by.

## Icons

`pnpm icons` (after `pnpm sync`) fetches perk, item, add-on, offering and power icons and
character portraits from [deadbydaylight.wiki.gg](https://deadbydaylight.wiki.gg/) and converts
them to small WebP files in `generated/icons/`, named by content hash.

The wiki's `robots.txt` disallows its API to scripts, so the job reads seven ordinary article
pages (Perks, Survivors, Killers, Items, Add-ons, Offerings, Powers) to learn the file names, then
downloads a few images at a time, and only files that are new or changed since the last run. Some
add-ons share a name across killers (Mirror Shards, Begrimed Chains); for those the match also
needs the power's name, so one killer never shows another's art. `pnpm icons:offline` rebuilds
from the cached originals in `.cache/icons/`, and a normal run uses them too for anything the wiki
doesn't answer for, so the site deploys while the wiki is down.

When a page doesn't have all of its icons, the job also reads the pages it was split into: its
subpages ("Add-ons/Bear Trap") and other pages' sections of its name ("Toolboxes#Add-ons"). That's
where the wiki has kept the add-ons since 23 December 2026. If it moves icons somewhere else again,
the site keeps the copies from earlier runs and the deploy warns: find the page that lists them now
and add it to `LIST_PAGES` in `packages/sync/src/icons-cli.ts`. A few icons with no copy either are
left out, with a warning. With many of a kind missing (more than ten, and more than a tenth), the
deploy fails and the site stays as it was.

The game cuts every portrait off at the same frame, some through an arm or a head of hair. The job
fades those cuts out ([`portraits.ts`](../packages/sync/src/portraits.ts)), so they're soft wherever
a portrait is shown: on the site, in the helper and its overlay, and in shared pictures. A portrait
that isn't in this frame is left as it is; if new ones show straight edges, the frame has changed,
and its measures are at the top of that file. Change `SOFTENING` there with anything that changes how
portraits look, or the copies converted before stay in use.

Each portrait has a second, larger file, `<hash>-large.webp`, with all of the game's 512 pixels.
Only the places that show one large ask for it: the roller, the phone page, shared pictures and the
helper's window. Everywhere else the usual file's 320 pixels are plenty, at half the download. The
data names only the usual one;
[`packages/schema/src/portraits.ts`](../packages/schema/src/portraits.ts) has both sizes and gets
the larger file's name from it. The hash covers both files, so when either changes, both names do.

Licensed characters (Michael Myers, Ghost Face, Leon, ...) get their portraits too, with a credit
to their owners in the footer. They belong to other companies, so Behaviour's fan-content
guidelines don't cover them. If a rights holder ever asks, set `SHOW_LICENSED_PORTRAITS` to
`false` in `apps/web/scripts/prepare-data.ts` and they go back to a generic silhouette.

## When a new chapter ships

The daily sync opens a PR titled like "Data 10.4.0: +2 characters, +6 perks, 3 icons missing".
Its description is the sync report, with a checklist; the warnings say what needs a hand. To fix
something, check out the `sync/data` branch, change the overrides, run `pnpm sync`, and push the
new `data/lock.json`. From then on the sync leaves the branch alone and comments when the data
changes again. Merging deploys; closing the PR instead means that data isn't proposed again. If
upstream takes the change back first, the sync closes the PR itself. All fixes go in
[`packages/sync/overrides/`](../packages/sync/overrides):

- **`licensing.json`**: add each new DLC to `licensedDlc` (third-party IP) or `originalDlc`
  (Behaviour's own). Until then its characters are treated as licensed.
- **`text.json`**: fill in perk numbers that upstream doesn't provide (shown as "?" until then).
  Check them in-game or on the wiki; never guess.
- **`perks.json`**: give each new perk a category under `categories`, as upstream has none for the
  newer ones: themed builds and the perk list's filter go by them. Pick from those in use, by what
  the perk does. And when a licensed chapter leaves the stores, add its perks' new names under
  `generalNames`: everyone without the character has them as general perks from then on. Take the
  names from the wiki; never guess.
- **`words.json`**: for a new status effect or key prompt, add the game's word in each language
  (English until then). Take it from the game's own texts in that language, such as an add-on's
  that names the effect; never translate it yourself.
- **`offerings.json`**: list offerings the game has retired under `retired`, as upstream doesn't mark
  them, and a new event's under `event`. Check their page on the wiki; never guess.
- **`characters.json`**: when upstream has no name for a character, the sync refuses the data; add
  the game's English name under `names`. It's used only until upstream has one again. The other
  languages keep the name they had.
- **`images.json`**: run `pnpm icons` and read `generated/icons-report.md`. For each icon it
  couldn't match, find the file on the wiki and add its exact file name under its id, in the
  section for its kind (`perks`, `characters`, `items`, `addons`, `offerings`, `powers`). Until
  then the site shows them without an icon.

Editing any of these but `images.json` triggers a rebuild on the next `pnpm sync`.

## Automation

| Workflow                                                  | When                                                                 | What it does                                                                                                                                                                                                                                    |
| --------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Check](../.github/workflows/check.yml)                   | Every push and PR                                                    | `pnpm check`, with no game data                                                                                                                                                                                                                 |
| [Helper (Rust)](../.github/workflows/helper-rust.yml)     | Pushes and PRs that change the helper's Rust code, and every release | Clippy and the Rust tests, on Windows                                                                                                                                                                                                           |
| [Data sync](../.github/workflows/sync.yml)                | Daily, 05:23 UTC                                                     | `pnpm sync`; when the data changed, fetches icons and opens a PR updating `data/lock.json`, with the report as its description. Opens an issue when it refuses the data, and after three failed runs in a row, and closes it once a run passes. |
| [Deploy](../.github/workflows/deploy.yml)                 | Every push to `main`, and when the shrine has changed                | Rebuilds the data the lock names (and stops if it doesn't match), fetches icons and the shrine, runs `pnpm check`, builds, and publishes to [fogroll.catualus.dev](https://fogroll.catualus.dev)                                                |
| [Shrine of Secrets](../.github/workflows/shrine.yml)      | Hourly on Tuesdays                                                   | Starts a deploy once the week's new shrine is out, and nothing once it's on the site                                                                                                                                                            |
| [Helper release](../.github/workflows/helper-release.yml) | A `helper-v*` tag, or by hand as a rehearsal                         | Builds the helper's installers as a draft release (below)                                                                                                                                                                                       |

The shrine API doesn't allow browsers to ask it directly, so the deploy fetches the Shrine of
Secrets and bakes it into the site, and runs again each Tuesday after the shrine changes at
15:00 UTC. GitHub often starts scheduled runs five to nine hours late, so the checks for it are planned
from the morning on, and one of them should land soon after. To have the shrine at once, run Deploy by
hand after 15:00 UTC.

## Share links and pictures

The roller's address always holds the current loadout as readable ids, for example
`?c=268435473&p=Play_With_Your_Food.Monstrous_Shrine.K31P02.K36P02&a=Addon_Kanobo_ChippedSaihai.Addon_Kanobo_WoodenOniMask&o=SmokingSplinter`.
Survivor links add `i`, the item, or `i=none`. A challenge adds `x`, such as `x=themed.tracking` or
`x=fewer.2`, and an empty perk slot stays empty (`p=A.B..`). Opening a link rolls with every slot
locked to it, so anything the game has since removed is rolled fresh and the page says so. Links
name ids, not a seed, so they keep working when the game data changes.

The roller's **Share** button can also make a picture of the build. `apps/web/src/lib/picture.ts`
draws it in the visitor's browser from the icons the page already has: nothing is sent anywhere, and
no game art gets into the repo. It has the theme's colours and fog written into it, as a canvas
can't use a stylesheet, and a test compares them with `theme.css`. Chats show pictures smaller than
they are, so look at a change to it at half its size too, and with the longest names in every
language (`lines.ts` breaks them into lines).

## Building the helper

The helper (`apps/helper`) is a Tauri app. Its settings and streak are kept in
`%APPDATA%\dev.catualus.fogroll.helper`, and scoreboard pictures in
`%LOCALAPPDATA%\dev.catualus.fogroll.helper\scoreboards`.

```sh
pnpm --filter @fogroll/web build && pnpm --filter @fogroll/web preview   # local data at :4173
pnpm --filter @fogroll/helper dev     # the helper, reading the local site
pnpm --filter @fogroll/helper build   # a release build and installer, reading fogroll.catualus.dev
```

**Fogroll Setup** (`apps/setup`) is what most people run: a small window with the night scene
behind it, which carries the helper's installer inside and runs it silently. Build it after the
helper, pointing it at the installer:

```powershell
$env:FOGROLL_INSTALLER = (Resolve-Path "apps/helper/src-tauri/target/release/bundle/nsis/Fogroll Helper_*_x64-setup.exe").Path
pnpm --filter @fogroll/setup build    # apps/helper/src-tauri/target/release/fogroll-setup.exe
pnpm --filter @fogroll/setup dev      # without the variable: the window only pretends to install
```

The icon is drawn by `node apps/helper/scripts/icon.ts`, a full drawing for large sizes and a
bolder mark for 32 pixels and under, into `apps/helper/src-tauri/icons/`.

To try phone control locally, run `pnpm --filter @fogroll/relay dev` beside the site's preview,
which passes `/relay` to it.

## Measuring the scoreboard reader

`pnpm --filter @fogroll/scoreboard eval` runs the scoreboard detector and the fate reader over
labelled screenshots kept on the maintainer's PC, in `.cache/scoreboard-eval/labels.json` (never
committed; the script's header describes the format). It prints how many end scoreboards were
found, what else was taken for one, and how often the game's menu size, the player's own row and
the fates were read right, learning fates only from other matches. `-- --variants` also tries
each picture at other resolutions, with black bars, darker, brighter, more compressed and with a
shorter title, as in another game language.
`-- --write` saves the numbers alone to `packages/scoreboard/eval/metrics.json`: commit it with
any change to the reader, so the diff shows what the change did.

The helper's watcher checks for the scoreboard in Rust (`apps/helper/src-tauri/src/scoreboard.rs`),
step for step as `packages/scoreboard/src/board.ts` does. Both are held to the same answers on
boards drawn by `packages/scoreboard/test/boards.ts`: `pnpm --filter @fogroll/scoreboard fixtures`
writes them as PNGs with `expected.json` to `packages/scoreboard/fixtures/`. After changing either
check or the drawings, run it, then `cargo test` in `apps/helper/src-tauri`, and commit the
fixtures; the package's tests fail while they're out of date. The watcher's desktop test draws a
fixture in a hidden window and captures it: `cargo test -- --ignored captures`.

## Pausing scoreboard pictures

Should Behaviour or an anti-cheat ever object to the helper taking pictures of the game, every
helper can be stopped without a release: in `apps/web/helper-flags.json`, set `"capture": false`
and `"note"` to a short reason for players (or `null`), then deploy the site. The flags ride in
`/helper/latest.json`, which running helpers fetch at start and every 3 hours; a helper offline
keeps the last word it had. The hotkey then shows the note instead of saving a picture, the
scoreboard watcher stops, and entering results by hand works as ever. Set it back to `true` to
undo.

## Chat votes on Twitch

In the helper, a streamer's Twitch chat can vote on which perk is rolled again. The streamer signs
in with a code they confirm on Twitch's own page; the Rust side does that and keeps what Twitch
gives for it, sealed by Windows (`apps/helper/src-tauri/src/twitch.rs`). While a vote is on, the
window reads the chat through Twitch's
[EventSub](https://dev.twitch.tv/docs/eventsub/handling-websocket-events/)
(`apps/helper/src/lib/chat.ts`) and counts (`ballot.ts`). Nothing of it goes through our server.

Signing out has Twitch end the access, but Twitch goes on listing Fogroll under Connections in the
streamer's settings until they remove it there.

Fogroll has had its ID at Twitch since 29 December 2026: `CLIENT` in `twitch.rs`. With an empty one,
the window shows nothing of all this. Should it ever need another:

1. Sign in to Twitch's [developer console](https://dev.twitch.tv/console) with an account that has a
   confirmed email address and two-factor authentication, and choose **Register Your Application**
   under Applications.
2. Give it a name and a category, `http://localhost:3000` as the redirect URL (the form asks for
   one, though this way of signing in never uses it), and the client type **Public**, as a program
   on people's PCs can't keep a secret.
3. Put its client ID in `CLIENT`. The ID is public and can be committed. It needs no client secret,
   so don't make one.
4. Try it with a real chat, and see that the sign-in can be renewed: Twitch refuses that without a
   secret unless the client type is Public, and only once the first sign-in has run out after four
   hours.

Twitch's [developer agreement](https://legal.twitch.com/en/legal/developer-agreement/) asks for a
public notice of what an app reads and how long it keeps it. That's the site's
[privacy page](../apps/web/src/routes/privacy/+page.svelte), which has to change along with
whatever it describes.

## Making a release

1. Set the same version in `apps/helper/package.json`, `apps/helper/src-tauri/Cargo.toml` (and its
   `Cargo.lock`) and `apps/helper/src-tauri/tauri.conf.json`. In
   [`apps/helper/CHANGELOG.md`](../apps/helper/CHANGELOG.md) turn "Next" into that version, and see
   that it has every change players will notice: the helper and the release page show it as it is.
   Commit it all to `main`.
2. Once Check has passed on that commit, tag it and push the tag:
   `git tag helper-v0.2.0 && git push origin helper-v0.2.0`.
3. The Helper release workflow builds the installer, and Fogroll Setup around it. The Rust checks
   and tests run beside that, on a runner of their own.
4. When both are through, it waits for your approval, if the `release` environment asks for one
   (below). Approve it on the run's page: a last job signs the installer for the updater, writes
   `latest.json` and makes a **draft** release. Nobody sees a draft: the updater and the site's
   download button read the latest published release.
5. Download the draft's `Fogroll-Setup`, install it over your own helper and try it: the tray,
   Start with Windows, the window's place, a result, and an update from the version before.
   Then publish it: `gh release edit helper-v0.2.0 --draft=false --latest`. Installed helpers
   offer it within six hours. Keep this repository's releases for the helper only: the updater
   reads the latest one.

**A rehearsal**, after a change to the release workflow or to how the helper is built:
`gh workflow run helper-release.yml --ref main` checks and builds everything as a release does,
leaves both installers on the run's page for two weeks, and stops before the signing. It needs no
tag and makes no release.

**The update key.** Updates are signed with a key made once:

```powershell
pnpm --filter @fogroll/helper exec tauri signer generate -w "$env:USERPROFILE\.tauri\fogroll-helper.key"
```

Its public half (`fogroll-helper.key.pub`) goes in `plugins.updater.pubkey` in `tauri.conf.json`.
The private half and its password are the secrets `TAURI_SIGNING_PRIVATE_KEY` (the file's contents)
and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Back both up somewhere safe: a lost key means installed
helpers can't be updated, and everyone would have to reinstall by hand.

Whoever has that key can run anything on every PC with the helper, so guard it on GitHub, under
the repository's Settings:

- **Environments, New environment, `release`**: tick Required reviewers and add yourself, and under
  Deployment branches and tags allow only the tag pattern `helper-v*`. Add both secrets there, then
  delete them from Secrets and variables, Actions: a repository secret can be read by any workflow
  on any branch.
- **Rules, Rulesets**: one for the branch `main` that blocks force pushes and deletion, and one for
  the tags `helper-v*` that blocks updates and deletion, so a released version can't be replaced.

**Code signing** through [SignPath Foundation](https://signpath.org/) (free for open-source
projects) is wired into the workflow but off. Once the project is approved, set the repository
variable `SIGNPATH_ORGANIZATION_ID` and secret `SIGNPATH_API_TOKEN`, and name the SignPath project
`fogroll` with a signing policy `release-signing`; the next release is then signed before the
update signature is made.
