# Fogroll

A Dead by Daylight loadout randomizer and streak overlay, for every PC store.

> Fogroll is an unofficial, fan-made project, not affiliated with or endorsed by Behaviour
> Interactive. Dead by Daylight and all related names and art are trademarks or copyrights of
> Behaviour Interactive Inc. See [NOTICE.md](NOTICE.md).

The design, research and roadmap are in [PLAN.md](PLAN.md). This repository currently holds
**phase 1, the data pipeline**, **phases 2 to 4, the randomizer**: a seeded roll engine and
the web page that uses it, with icons, items, add-ons, offerings and share links, and the first
part of **phase 6, the desktop helper** with its in-game streak overlay.

## Requirements

- Node.js 26 or later
- pnpm 11

## Getting started

```sh
pnpm install
pnpm sync      # download game data and build generated/snapshot.json
pnpm icons     # download icons and portraits (optional; the site works without them)
pnpm shrine    # this week's Shrine of Secrets (optional; the site leaves it out without it)
pnpm check     # type-check, test, and check formatting
pnpm --filter @fogroll/web dev    # run the randomizer at http://localhost:5173
```

## The randomizer

`packages/engine` rolls a loadout: a role, a character, four perks, an item (survivors) or the
killer's power, two add-ons that fit it, and an offering. It is pure and seeded, so the same seed
and settings always give the same loadout. It respects:

- **Owned characters.** Only characters you own are rolled, and with "Only perks you can equip"
  only their perks plus the general perks. On Steam, Settings → Chapters can tick every chapter
  you bought there in one go: open Steam's list of what you own (signed in to the Steam store),
  copy the page and paste it in. Only the app numbers in it are read, and nothing is kept or sent.
  Characters bought in the game with shards or Auric Cells aren't on Steam's list.
- **Banned perks.** A banned perk is never rolled, unless you lock it yourself.
- **Locks.** A locked slot keeps its value when you roll the rest. A lock that no longer fits your
  settings (another role, a character you unticked) is rolled again and reported. Locked add-ons
  hold their item type or killer in place.
- **Item and offering filters**, all on by default: only bloodweb items (no event items), survivors
  sometimes go in with no item, and retired offerings are skipped. Killer-specific offerings (the
  Splinters) are never rolled for the killer who can't burn them.
- **The killswitch.** Anything listed in the snapshot's `disabled` is never rolled.

Its tests include property tests over thousands of random settings and a chi-square check that
perks are picked uniformly.

**Share links.** The page's address always holds the current loadout as readable ids, for example
`?c=268435473&p=Play_With_Your_Food.Monstrous_Shrine.K31P02.K36P02&a=Addon_Kanobo_ChippedSaihai.Addon_Kanobo_WoodenOniMask&o=SmokingSplinter`
(survivor links add `i`, the item, or `i=none`). Opening a link rolls with every slot locked to it, so anything
the game has since removed is rolled fresh and the page says so. Links name ids, not a seed, so
they keep working when the game data changes. A loadout rolled under a challenge adds `x`, such as
`x=themed.tracking` or `x=fewer.2`, and leaves an empty perk slot empty (`p=A.B..`).

**Challenges.** Settings > Rolling has a challenge that changes how the perks are rolled: a
**themed build** (all four perks from one category, like Tracking), **Adept** (only the
character's own three perks, the fourth slot empty), **general perks only**, or **fewer perks**
(none to three). The theme or count is drawn with each roll and kept when you re-roll one slot.
The challenge syncs with the other settings, so the desktop helper's rolls follow it too, and it's
shown with the loadout: on the site, in the helper, on the in-game overlay, in the OBS sources and
on the phone page.

**Perks.** `/perks/` lists every survivor and killer perk with its effect. You can search by name,
owner or effect, and show only the perks you can equip, your banned ones, or one type. Ban a perk
there, or with **Ban** on a rolled perk, which also rolls another in its place. Bans sync with
everything else and apply in the desktop helper too.

**Shrine of Secrets.** This week's shrine perks, their price in shards and the time left are on the
home page, at the top of `/perks/` (where shrine perks are also marked) and on the helper's Run
page. The shrine API doesn't allow browsers to ask it directly, so the deploy fetches it and bakes it
into the site, and runs again every Tuesday after the shrine changes at 15:00 UTC. Once a week's
shrine has closed it's hidden until the new one arrives.

`apps/web` is the SvelteKit site, built as static files (`pnpm --filter @fogroll/web build`
writes `apps/web/build/`). It copies `generated/snapshot.json` into the build with a content hash
in its name, so it needs `pnpm sync` to have run first. Settings are kept in the browser's local
storage.

## The desktop helper

`apps/helper` is a small Windows app (Tauri) that keeps your win streak and shows it over the
game in a corner of the screen, with your current character and perks. With more than one
screen, the overlay goes on the one the game is on, and follows the game if you move it. It never
reads, injects into or changes Dead by Daylight: it checks the system's list of running programs
to see whether the game is open, the list of open windows (as Alt+Tab does) to see which screen
it's on, and reads the game's settings file to warn you if it's in exclusive fullscreen, where no
overlay can show. Switch the game to borderless (windowed fullscreen) to see it.

You enter each result yourself after the match, and the helper judges it against your win rules.

| Hotkey          | Does                                                           |
| --------------- | -------------------------------------------------------------- |
| Ctrl+Alt+0 to 4 | Kills as killer, or survivors who escaped as survivor          |
| Ctrl+Alt+W      | A win, or "I escaped" as survivor                              |
| Ctrl+Alt+L      | A loss, or "I died" as survivor                                |
| Ctrl+Alt+K      | Count a hook during the match (Shift+Ctrl+Alt+K takes one off) |
| Ctrl+Alt+H      | Mark (or unmark) the hatch on the last result, and judge again |
| Ctrl+Alt+G      | Mark (or unmark) the exit gates opened on the last result      |
| Ctrl+Alt+V      | Void a match that shouldn't count (a disconnect, a bugged map) |
| Ctrl+Alt+Z      | Undo the last result (or a streak end)                         |
| Ctrl+Alt+R      | Roll a new loadout                                             |
| Ctrl+Alt+O      | Show or hide the overlay                                       |
| Ctrl+Alt+S      | Save a picture of the scoreboard (stays on your PC)            |

Saving the scoreboard takes one picture of the game's window through Windows Graphics Capture,
the way OBS and the Snipping Tool do, and saves it as a PNG in the helper's data folder
(`scoreboards`). These pictures are how the helper will learn to read results; they're never
uploaded. Exclusive fullscreen can't be captured, so the game needs to be borderless.

These are the defaults. Each hotkey can be changed or turned off in the helper's window, and is
kept in `hotkeys.json`. A hotkey needs Ctrl or Alt, or a function key (F1 to F24), so it never
stops a plain key typing. On keyboards with an AltGr key, Windows treats Ctrl+Alt as AltGr, so
Ctrl+Alt with a letter, number or symbol can block a character such as `{` or `ł` while the
helper runs; Ctrl+Alt with a numpad key, or a function key, avoids that.

**Win rules.** Pick a preset (Community standard: 3K or more, or you escape; Hard mode: 4K, or you
escape; Team player: 3K or more, or 2 or more of the team escape) or set your own: the kills a
killer needs, whether a hatch escape counts as an escape or a kill, hooks needed as well (up to
all 12) and whether opening the exit gates loses the match, whether a survivor wins by
escaping, by enough of the team escaping or either, whether a match one short of the rule is a
draw or a loss, and lives (losses a streak survives, up to 3). Without rules, W and L are your
own call. Changing the rules ends the current streak, so each streak follows one set of rules.
With a hook rule, count hooks as they happen (the hotkey, the helper or your phone); the overlay
shows the count, and it's kept with the result. A match with the kills but too few hooks, or with
the gates opened, is a loss. Got the count wrong? Undo the result: the count comes back to fix.

Three streak modes: **Classic** keeps one loadout until you roll a new one; **Randomizer** rolls a
new character and build after every result; **Ironman** is for killers: win once with every
killer, in random order, and a loss (after any lives) starts the run over. If you've ticked the
characters you own on the website (and synced), Ironman goes through only the killers you own.
Changing mode ends the current streak; your best stays.

**On stream.** OBS's Game Capture can't see the overlay window, so the helper also serves the card
as a browser source, on this PC only. The Overlay page lists an address for the whole card and for
each piece on its own (streak, loadout, last results), with the size to give each source in OBS. The
addresses keep working across restarts; each holds a secret, and **Make new addresses** replaces it
if one is seen by others. The page's Custom CSS can restyle the parts (`.fogroll-panel`,
`.fogroll-streak`, `.fogroll-loadout`, `.fogroll-results`).

**Stats.** The History page opens with how your matches have gone:

- your win rate and best streak;
- how you do as killer and as survivor;
- a table of every character you've played;
- a filter by mode.

**Sync.** Keep your streak, owned characters, perk pool, banned perks, filters and roll history
the same on every PC and browser, without an account. Start syncing on the helper's Sync page, or in the
website's Settings → Sync. Then enter the 20-character code on your other devices, or open the
link it gives. Everything is encrypted with the code before it leaves your device, and the server
can't read it. If your streak changed on two PCs before they synced, the helper asks which to keep.

**From your phone.** Turn on phone control on the Phone page and scan its code: your phone opens
`fogroll.catualus.dev/remote/`, shows your streak and loadout, and has the same result buttons as
the helper. It also shows your recent results and stats. No app to install. Both sides encrypt everything with a key from the code, which stays
after the `#` in the link, so the website never sees it. The relay between them
([`apps/relay`](apps/relay)) only passes sealed messages along. **Unpair all phones** makes a new
code if the old one was seen. To try it locally, run `pnpm --filter @fogroll/relay dev` beside the
site's preview: the preview passes `/relay` to it.

The streak, settings and a copy of the game data are kept
in `%APPDATA%\dev.catualus.fogroll.helper`. The game data comes from the website
(`/helper/latest.json` names the current file), so the installer holds none of Behaviour's data
or art.

To build it you need Rust (stable, MSVC) and WebView2, which Windows 11 has:

```sh
pnpm --filter @fogroll/web build && pnpm --filter @fogroll/web preview   # local data at :4173
pnpm --filter @fogroll/helper dev     # the helper, reading the local site
pnpm --filter @fogroll/helper build   # a release build and installer, reading fogroll.catualus.dev
```

**Fogroll Setup** (`apps/setup`) is what most people run: a small window of our own with the night
scene behind it, which carries the helper's installer inside and runs it silently. Build it after
the helper, pointing it at the installer:

```powershell
$env:FOGROLL_INSTALLER = (Resolve-Path "apps/helper/src-tauri/target/release/bundle/nsis/Fogroll Helper_*_x64-setup.exe").Path
pnpm --filter @fogroll/setup build    # apps/helper/src-tauri/target/release/fogroll-setup.exe
pnpm --filter @fogroll/setup dev      # without the variable: the window only pretends to install
```

The icon is drawn by `node apps/helper/scripts/icon.ts`, a full drawing for large sizes and a
bolder mark for 32 pixels and under, into `apps/helper/src-tauri/icons/`.

### Installing and updates

Download `Fogroll-Setup_<version>.exe` from the
[latest release](https://github.com/catualus/fogroll/releases/latest) and run it. It installs for
your Windows user only, so it needs no administrator rights, and offers to start the helper when
it's done; run it again later to update or reinstall. If its window doesn't open, the plain
installer beside it, `Fogroll-Helper_<version>_x64-setup.exe`, installs the same helper. Neither is
code-signed yet, so Windows SmartScreen may say they're from an unknown publisher: choose **More
info**, then **Run anyway**. Each release lists their SHA-256 so you can check the download
(`Get-FileHash .\Fogroll-Setup_<version>.exe`).

The helper checks for a new release when it starts and offers it in its window. It never
installs while Dead by Daylight is running, and only installs a file signed with the project's
update key.

### Making a release

1. Set the same version in `apps/helper/package.json`, `apps/helper/src-tauri/Cargo.toml` and
   `apps/helper/src-tauri/tauri.conf.json`, and commit it to `main`.
2. Once Check has passed on that commit, tag it and push the tag:
   `git tag helper-v0.2.0 && git push origin helper-v0.2.0`.
3. [Helper release](.github/workflows/helper-release.yml) builds the installer, builds Fogroll
   Setup around it, signs the installer for the updater, writes `latest.json` and publishes the
   release. Installed helpers offer it on their
   next start. Keep this repository's releases for the helper only: the updater reads the latest
   one.

**The update key.** Updates are signed with a key made once:

```powershell
pnpm --filter @fogroll/helper exec tauri signer generate -w "$env:USERPROFILE\.tauri\fogroll-helper.key"
```

Its public half (`fogroll-helper.key.pub`) goes in `plugins.updater.pubkey` in `tauri.conf.json`.
The private half and its password go in the repository secrets `TAURI_SIGNING_PRIVATE_KEY` (the
file's contents) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Back both up somewhere safe: a lost key
means installed helpers can't be updated, and everyone would have to reinstall by hand.

**Code signing** through [SignPath Foundation](https://signpath.org/) (free for open-source
projects) is wired into the workflow but off. Once the project is approved, set the repository
variable `SIGNPATH_ORGANIZATION_ID` and secret `SIGNPATH_API_TOKEN`, and name the SignPath project
`fogroll` with a signing policy `release-signing`; the next release is then signed before the
update signature is made.

## The data sync

`pnpm sync` fetches game data from [dbd.tricky.lol](https://dbd.tricky.lol/api/), validates it,
turns it into Fogroll's own format and writes three files to `generated/`:

| File            | What it is                                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `snapshot.json` | Every character, perk, item, power, add-on, offering, map and DLC, in the format defined in [`packages/schema`](packages/schema/src/index.ts) |
| `manifest.json` | Game version, generation time and counts, for the app to show cheaply                                                                         |
| `report.md`     | What changed since the last snapshot, plus errors and warnings to look at                                                                     |

It is polite to the API: it asks only for the version list first and stops there if nothing
changed, sends one request at a time, and backs off when rate limited.

It **fails closed**. If upstream data looks broken (a missing field, a character without three
perks, a killer without a power, a collection that shrank by more than 5%), it writes the report
but keeps the previous snapshot.

| Command             | Use                                                              |
| ------------------- | ---------------------------------------------------------------- |
| `pnpm sync`         | Normal run; does nothing if upstream and overrides are unchanged |
| `pnpm sync --force` | Rebuild even if nothing changed                                  |
| `pnpm sync:offline` | Rebuild from the responses cached in `.cache/raw/` (no network)  |

`generated/` and `.cache/` hold Behaviour's game data and are never committed. What is committed
is **`data/lock.json`**, which `pnpm sync` also writes: the game version, counts, and a hash of
the snapshot's content. It names the data without containing any, so a change to it is what a
reviewer sees, and a deploy can check it shipped exactly that data.

## Automation

| Workflow                                | When                                                                  | What it does                                                                                                                                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Check](.github/workflows/check.yml)    | Every push and PR                                                     | `pnpm check`, with no game data                                                                                                                                                                                          |
| [Data sync](.github/workflows/sync.yml) | Daily, 05:23 UTC                                                      | `pnpm sync`; when the data changed, fetches icons and opens a PR updating `data/lock.json`, with the report as its description. Opens an issue after three failed runs in a row.                                         |
| [Deploy](.github/workflows/deploy.yml)  | Every push to `main`, and Tuesdays 15:20 and 18:30 UTC for the shrine | Rebuilds the data the lock names (and stops if it doesn't match) and fetches icons and the shrine, then runs `pnpm check` and builds side by side, and publishes to [fogroll.catualus.dev](https://fogroll.catualus.dev) |

The server setup, the secrets the deploy needs, and how to roll back are in
[deploy/README.md](deploy/README.md).

## When a new chapter ships

The daily sync opens a PR titled like "Data 10.4.0: +2 characters, +6 perks, 3 icons missing".
Its description is the sync report, with a checklist; the warnings say what needs a hand. To fix
something, check out the `sync/data` branch, change the overrides, run `pnpm sync`, and push the
new `data/lock.json`. Merging deploys. All fixes go in
[`packages/sync/overrides/`](packages/sync/overrides):

- **`licensing.json`**: add each new DLC to `licensedDlc` (third-party IP; see the note on
  licensed portraits below) or `originalDlc` (Behaviour's own). Until then its characters are
  treated as licensed.
- **`text.json`**: fill in perk numbers that upstream doesn't provide (shown as "?" until
  then). Check them in-game or on the wiki; never guess.
- **`images.json`**: run `pnpm icons` and read `generated/icons-report.md`. For each icon it
  couldn't match, find the file on the wiki and add its exact file name under its id, in the
  section for its kind (`perks`, `characters`, `items`, `addons`, `offerings`, `powers`). Missing
  perk icons and portraits fail the run; the others are only listed.

Editing `text.json` or `licensing.json` triggers a rebuild on the next `pnpm sync`.

## Icons

`pnpm icons` (after `pnpm sync`) fetches perk, item, add-on, offering and power icons and
character portraits from [deadbydaylight.wiki.gg](https://deadbydaylight.wiki.gg/) and converts
them to small WebP files in `generated/icons/`, named by content hash. The web build copies them
into the site.

The wiki's `robots.txt` disallows its API to scripts, so the job reads seven ordinary article
pages (Perks, Survivors, Killers, Items, Add-ons, Offerings, Powers) to learn the file names, then
downloads one image at a time and only files that are new or changed since the last run. Some
add-ons share a name across killers (Mirror Shards, Begrimed Chains); for those the match also
needs the power's name, so one killer never shows another's art. `pnpm icons:offline` rebuilds
from the cached originals in `.cache/icons/`.

Licensed characters (Michael Myers, Ghost Face, Leon, ...) get their portraits too, with a credit
to their owners in the footer. They belong to other companies, so Behaviour's fan-content
guidelines don't cover them; if a rights holder ever asks, set `SHOW_LICENSED_PORTRAITS` to
`false` in `apps/web/scripts/prepare-data.ts` and they go back to a generic silhouette.

## Layout

```
apps/
  web/      The randomizer site (SvelteKit, static)
  helper/   The desktop helper (Tauri): the streak overlay
  setup/    Fogroll Setup (Tauri): installs the helper
  relay/    The phone relay
packages/
  scene/    The night scene behind the site's hero, the helper and the setup (WebGL 2)
  schema/   The snapshot format (Zod schema + types) shared by every part of Fogroll
  sync/     The sync job: fetch, validate, normalize, check, write
    overrides/   Hand-kept fixes (licensing, perk text)
  engine/   The seeded roll engine (no DOM, no network)
  streak/   Streak keeping and stats, shared by the helper and the site
  remote/   The phone relay's messages and encryption
  theme/    The shared look: colours, fonts, tiles, the fog
```

## License

[MIT](LICENSE) for the code. Game data and art belong to Behaviour Interactive; see
[NOTICE.md](NOTICE.md).
