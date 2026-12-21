# Fogroll: a Dead by Daylight loadout randomizer and streak overlay
## Research & implementation plan

_Drafted 2026-12-19. Live game version at time of research: **10.3.2**._

## 1. Research findings

### Is there an official API?
No. Behaviour Interactive publishes no public API for game data (perks, characters, items, icons).
Everything available is community-run.

### Sources evaluated

| Source | What it gives | Fresh? | Verdict |
|---|---|---|---|
| **dbd.tricky.lol `/api/`** | JSON for characters, perks, items, add-ons, offerings, maps, DLC, shrine, killswitch, patch notes, and more (33 endpoints) | **Yes**: data at 10.3.2, updated within the last week | **Primary data source** |
| **deadbydaylight.wiki.gg** (MediaWiki API) | 256×256 PNG icons for perks, add-ons, items, offerings, portraits, maps, served from a CDN | Yes, actively edited | **Primary image source** |
| dbd.tricky.lol website (non-`/api/` paths) | Has images, but sits behind a Cloudflare bot challenge (403 to scripts) | n/a | Not usable from code |
| `dead-by-daylight` / `dbd-json` (npm) | Static JSON datasets | Last published 2022 | Stale |
| dearvoodoo/DBD-API, OutOfBears/DBD-API, Nexure/DBD-API, Random-Perks | Older APIs/scrapers | 2020–2022, one archived, one deleted | Dead |
| Game files (FModel / CUE4Parse on your own install) | Exact icons, 100% match to tricky.lol paths | Always current | Fallback only: the paks are encrypted and need an AES key every patch, which is a heavier maintenance burden |

### What the tricky.lol data looks like (verified by downloading it)
Endpoints are open (no key), JSON, behind Cloudflare with **no cache headers** (`cf-cache-status: BYPASS`)
and **rate limiting enabled** (limits not published). Contact: `tricky.au` on Discord.

| Endpoint | Records | Size | Notes |
|---|---|---|---|
| `/api/versions` | 12 datasets | 0.6 KB | Game version and last-update timestamp per dataset. **The change detector.** |
| `/api/characters` | 100 (55 survivors, 45 killers) | 488 KB | Each has exactly 3 perk ids, `item` (killer power), `dlc`, `image`. Most of the size is bio/story text. |
| `/api/perks` | 327 (179 surv, 148 killer) | 179 KB | `character` links to owner; `tunables` holds per-tier values; `categories`; `teachable`. |
| `/api/items` | 99 | 103 KB | `type` = item / power / none; `item_type` (toolbox, medkit…); `bloodweb` 0/1; `event`. |
| `/api/addons` | 966 | 494 KB | `parents` = the item/power it attaches to; `type` = itemaddon / poweraddon. |
| `/api/offerings` | 125 | 45 KB | `role` is survivor / killer / `null` (both). `retired` flag. |
| `/api/maps` | 59 | 38 KB | realm, name, image. |
| `/api/killswitch` | small list | <1 KB | Content Behaviour has currently disabled. A randomizer should exclude these. |
| `/api/shrine` | 4 perks | <1 KB | Weekly shrine; nice extra. |

**Gotchas found in the data:**
1. **Images are raw game asset paths**, not URLs (e.g. `/Game/UI/UMGAssets/Icons/Perks/iconPerks_adrenaline`). They must be mapped to a real image host.
2. **Perk descriptions are templates**: `{Tunable.K24P03.Cooldown}` and similar placeholders (811 Tunable, 154 Keyword, 36 Input). Values live in `tunables` as arrays per tier (`[8, 10, 12]`). 5 placeholders have no matching tunable and need a hand-written override.
3. **Descriptions contain HTML** (`<b>`, `<ul>`, `<li>`, `<br>`). It must be sanitized before rendering, never injected raw.
4. **Character ids are not small integers**: killer keys are offset by `0x10000000` (e.g. `268435479`). Treat every id as an opaque string key.
5. Some DLC entries have unlocalized names (`@#DLC_Omelet_SHORT_NAME`) or `null` names, so these need fallbacks.
6. `/api/randomperks` exists, but a randomizer that respects owned characters, filters and seeds has to do the rolling itself. Don't depend on it.

### Image mapping test (wiki.gg)
Every tricky.lol image path was mapped to a wiki.gg file name using a case-insensitive, prefix-stripped index of the wiki's file list:

| Category | Auto-resolved |
|---|---|
| Perks | 278 / 327 (85%) |
| Add-ons | 825 / 966 (85%) |
| Characters | 87 / 100 (87%) |
| Offerings | 105 / 125 (84%) |
| Items | 43 / 99 (43%) |
| Maps | 24 / 58 (41%) |

The misses come from the wiki renaming files (e.g. `BBQAndChili` vs. its wiki name, anniversary/event variants, map renames).
**Conclusion:** auto-mapping plus a small hand-maintained `image-overrides.json` gets to 100%. The sync script must report any
unresolved image so a new chapter never ships silently broken. Items and maps are the least important for a randomizer anyway.

**Update (phase 3, December 2026):** the wiki's `robots.txt` disallows `/api.php`, `/index.php` and `File:` pages to
automated clients, so the sync doesn't use the API file list. It reads three ordinary article pages instead
(`/wiki/Perks`, `/wiki/Survivors`, `/wiki/Killers`, allowed), which embed every perk icon and portrait file name, and
downloads from `/images/` (allowed, served from Cloudflare's cache). That resolves 325/327 perks and 53/56 unlicensed
characters automatically; the other 5 are in `packages/sync/overrides/images.json`.

### Rules for fan projects (Behaviour's fan-content guidelines, updated June 2025)
- Non-commercial use of public game assets (images, video) is allowed on websites and social media.
- **No monetization**: no selling, no donations or tip jars. Legally compliant ads are allowed.
- **No implying a partnership** or sponsorship with Behaviour.
- **Third-party content is excluded.** That most likely covers licensed characters (Freddy, Ghost Face, Pinhead, Resident Evil, Stranger Things, etc.). Fine for personal use; for a public site, consider showing licensed characters by name only, without portraits.
- Behaviour can ask for removal at any time.

---

## 2. Design goals

| Goal | How the design meets it |
|---|---|
| **Efficient** | Zero network calls to third parties at runtime. The app loads one pre-built, compressed snapshot (~60–80 KB gzipped once bios are stripped) and self-hosted WebP icons. All rolling happens on the client, instantly. |
| **Reliable** | If tricky.lol or wiki.gg go down, the app keeps working on the last good snapshot. The sync **fails closed**: bad or shrunken data never replaces good data. |
| **Easy to maintain** | One sync script, one override file, one scheduled job. New chapters arrive as a reviewable PR listing what changed and what's missing. Upstream's shape is isolated behind our own schema, so if tricky.lol changes format only the adapter changes. |

---

## 3. Architecture

```
┌──────────────── build time (scheduled) ────────────────┐      ┌──── runtime ────┐
│                                                         │      │                 │
│ tricky.lol /api ──► fetch ──► validate ──► normalize ─┐ │      │  Static app     │
│                                                       ├─┼─────►│  loads snapshot │
│ wiki.gg api.php ──► image index ──► download/resize ──┘ │      │  rolls locally  │
│                        ▲                                │      │  (seeded RNG)   │
│            overrides.json (images, text fixes)          │      └─────────────────┘
│                                                         │
│ Output: data/dbd.json + manifest.json + icons/*.webp    │
│ Change? → open PR with diff + coverage report           │
└─────────────────────────────────────────────────────────┘
```

### 3.1 Sync pipeline (`scripts/sync`)
1. **Check for changes.** `GET /api/versions` and compare against `manifest.json`. If nothing changed, exit. A daily run costs 1 request.
2. **Fetch** the 8 datasets sequentially with a descriptive User-Agent, 30 s timeout, retry with exponential backoff on 429/5xx, and a delay between calls.
3. **Validate** each response against a schema (e.g. Zod). Sanity checks: record counts must not drop by more than 5%, every character has 3 perks, every perk owner exists, every add-on parent exists. **Any failure stops the job and keeps the previous snapshot.**
4. **Normalize** into our own types (see 3.2). This adapter is the only code that knows tricky.lol's format.
5. **Render perk text.** Replace `{Tunable.*}` with tier values (`8/10/12`), resolve `{Keyword.*}`/`{Input.*}`, apply text overrides for the 5 known gaps, then sanitize HTML to an allow-list (`b, i, br, ul, li`).
6. **Images.** Build the normalized wiki.gg file index, apply `image-overrides.json`, download only new or changed files, convert to WebP at 128 px (and 256 px if needed), and store under `public/icons/`. Unresolved images get a placeholder and appear in the report.
7. **Write** `dbd.json` (content hashed for cache-busting) and `manifest.json` (game version, generated-at time, counts, source credits).
8. **Report.** Diff against the previous snapshot (new perks, characters, add-ons, killswitch changes) plus image coverage. This becomes the PR body.

### 3.2 Normalized data model (our contract, independent of upstream)
```ts
type Role = "survivor" | "killer";
interface Character { id: string; name: string; role: Role; portrait: string; perkIds: string[]; powerId?: string; dlcId?: string; licensed: boolean; }
interface Perk      { id: string; name: string; role: Role; ownerId: string | null; categories: string[]; descriptionHtml: string; icon: string; }
interface Item      { id: string; name: string; itemType: string; rarity: string; inBloodweb: boolean; isEvent: boolean; icon: string; }
interface Addon     { id: string; name: string; parentIds: string[]; kind: "item" | "power"; rarity: string; inBloodweb: boolean; icon: string; }
interface Offering  { id: string; name: string; role: Role | "both"; rarity: string; retired: boolean; icon: string; }
interface Snapshot  { gameVersion: string; generatedAt: string; disabled: string[]; characters; perks; items; addons; offerings; maps; dlc; }
```
`licensed` comes from a small hand-kept list of licensed DLC ids, so the UI can hide portraits for them if the site goes public.

### 3.3 Randomizer engine (pure, UI-free module)
- **Seeded PRNG** (e.g. `sfc32`/`mulberry32`), seed from `crypto.getRandomValues`. The same seed plus settings always gives the same loadout, which enables **shareable links** (`?s=<seed>&cfg=<base64 settings>`) and deterministic tests.
- **Unbiased sampling**: Fisher–Yates partial shuffle and rejection sampling. Never `Math.random() * n` with `% n` bias.
- **Rolls:**
  - Role → Character from the **owned pool**.
  - 4 unique perks for that role, from either all perks or **only perks you can actually use** (owned characters' perks + generic perks).
  - Survivor: item → up to 2 unique add-ons whose `parents` include that item's type.
  - Killer: the character's power → up to 2 unique power add-ons for it.
  - Offering filtered by role (`both` counts for either).
  - Optional map.
- **Always excluded:** anything in `killswitch`. Toggles: event/limited items, retired offerings, rarity caps.
- **Slot controls:** lock any slot and re-roll the rest; re-roll a single slot.
- **Challenges (built December 2026):** a synced setting, `challenge` in the roll preferences: "Themed build" (four perks from one category, drawn from those with enough perks, preferring one every locked perk shares), "Adept" (the character's own perks, the fourth slot empty; perk locks and bans don't apply), "General perks only", "Fewer perks" (0–3, drawn per roll; locked perks always stay). A loadout's perk slots may now be empty (`null`), and it records what the challenge came to (theme or count), which share links carry as `x=` and a single-slot re-roll keeps. Without a challenge every seed rolls exactly as before. The overlay, the OBS sources and the phone page show the challenge under the win rule; the OBS loadout piece grew from 280 × 112 to 280 × 144 for it (its perks were already clipped at 112).
- **Modes (later):** "Balanced" (category weighting, e.g. at most 2 info perks), "Chaos", "Teachables only", "Shrine build".
- Constraints are checked up front. If a filter leaves fewer than 4 perks, the user sees a clear message instead of a broken roll.

### 3.4 App
- Static site (no app server needed), hosted on the existing VPS behind Cloudflare at a `catualus.dev` subdomain (see §9.7).
- User settings and owned characters/DLC in `localStorage`, with JSON export/import. A "select by DLC" shortcut makes setup quick.
- Footer: data credit to dbd.tricky.lol and deadbydaylight.wiki.gg, game version and data date from `manifest.json`, and a "not affiliated with Behaviour Interactive" disclaimer.

### 3.5 Automation
- Scheduled GitHub Action (daily) runs the sync. If the snapshot changed, it **opens a PR** rather than pushing straight to main, so a human glances at the diff on chapter days.
- Merge → GitHub Actions builds the site, then deploys it to the VPS: rsync to a staging folder, atomic swap, using a deploy user that can only write that site's folder.
- If the sync fails 3 days in a row, open an issue (upstream likely changed format).

---

## 4. Testing strategy
| Layer | Tests |
|---|---|
| Adapter / normalizer | Run against **recorded fixtures** of real tricky.lol responses (checked in). Golden-file test on the normalized output. |
| Tunable renderer | Table tests including the 5 known-unresolved placeholders, HTML sanitization (strips `<script>`, attributes). |
| Validator | Fixtures with missing fields, shrunken counts, and broken references must fail. |
| Randomizer | Seed → exact expected loadout (golden vectors). Property tests: no duplicate perks, every pick obeys filters, killswitched content never appears. Distribution check over 100k rolls (chi-square) so no perk is favoured. |
| Image mapping | Coverage report; CI fails if a **perk or character** icon is unresolved. Items and maps only warn. |

---

## 5. Phased roadmap

| Phase | Deliverable | Done when |
|---|---|---|
| **0. Decide** | Platform, audience (personal vs. public), stack | Open questions below answered |
| **1. Data pipeline** | `sync` script, schemas, normalizer, tunable renderer, `dbd.json` + manifest, fixtures and tests | One command produces a valid snapshot of 10.3.2 |
| **2. Core randomizer** | Engine module + minimal UI: role, character, 4 perks, re-roll, lock | Rolls respect owned pool and killswitch; engine tests pass |
| **3. Icons** | wiki.gg index, overrides file, WebP pipeline, coverage report | 100% perk and character icons |
| **4. Loadout extras** | Item/power + add-ons, offering, filters (bloodweb items only, retired offerings skipped, sometimes no item), share links that encode the loadout's ids; icons for all of them. Map left out (December 2026): it isn't a choice the player makes | Full loadout from a shareable URL |
| **5. Automation** | Daily Action → PR with diff; deploy on merge; failure alerts. Built December 2026: game data is never committed, so the PR updates `data/lock.json` (versions, counts, content hash) and carries the report; the deploy rebuilds the locked data from cached responses and refuses a mismatch; it publishes to fogroll.catualus.dev with rsync and an atomic link swap (`deploy/`) | A new patch shows up as a PR with no manual work |
| **6. Desktop helper + in-game overlay** | Tauri app: always-on-top, click-through overlay over borderless DBD, global hotkeys, local streak state, streak modes, process detection, `FullscreenMode` check, signed installer + update feed (see §8). First slice built December 2026 (`apps/helper`, `packages/streak`): overlay, hotkeys (Ctrl+Alt+W/L/Z/R/O), Classic and Randomizer streaks, process and `FullscreenMode` checks, game data fetched from the site and kept for offline use. Then, same month: Ironman (win with every killer once, a loss ends the run), the core win-rule builder (presets, kills to win, hatch handling, team escapes, near miss as a draw, lives), count hotkeys Ctrl+Alt+0–4 plus hatch (H) and void (V). Rebindable hotkeys (each can be changed or turned off, kept in `hotkeys.json`, with a warning about AltGr keyboards); the overlay goes on the screen the game is on, found from the window list. Releases: a `helper-v*` tag builds the installer and publishes it on GitHub Releases with `latest.json`; the helper offers updates in its window, never while the game runs (decided December 2026: unsigned at first, SignPath step wired in but off until approved). Gate and hook rules (built December 2026): "hooks needed as well" (1–12) and "no gates opened", either one missed makes a match with enough kills a loss; hooks are counted live (Ctrl+Alt+K, Shift to take one off, or the phone) and shown on the overlay, the gates are marked on the last result (Ctrl+Alt+G) like the hatch. Ironman goes through only the killers you own when an owned list has synced from the website (December 2026). Released as 0.1.0 (December 2026, before the gate and hook rules), then 0.2.0 (December 2026: gate and hook rules, owned-only Ironman, the shrine card and challenges), then 0.2.1 (December 2026: Fogroll Setup, the night scene and the new icon), then 0.2.2 (December 2026: the scoreboard picture hotkey, and pages that use a wide window's width), then 0.2.3 (December 2026: an in-game card that sizes itself to what it holds, and tiles in the game's colours since patch 8.7.0). Fogroll Setup (built December 2026, `apps/setup`): the download most people run, a small Tauri window of our own that carries the NSIS installer inside and runs it silently (`/S`, plus `/UPDATE` over an existing install so shortcuts stay as they are), then offers to start the helper; the plain installer stays on each release as the fallback and the updater's file. The night scene (`packages/scene`, December 2026): woods grown as vector paths at the screen's own resolution, fog drifting on the GPU (WebGL 2), firelight and embers; behind the site's hero, the helper's pages (still while the game runs or the window is in the background) and the setup. The icon was redrawn at the same time (`apps/helper/scripts/icon.ts`). Still to come: SignPath approval, reading hooks from the HUD (§8.9) | Pressing a hotkey mid-match updates the overlay in under a second, with nothing injected into or read from the game |
| **7. Streamer extras** | Local OBS browser source served by the helper; optional cloud relay for phone control. OBS source built December 2026: a small server in the helper on `127.0.0.1` (random port, kept in `stream.json`, with a 128-bit token in the path and a **Make new addresses** reset), checking the Host header against DNS rebinding and pushing the overlay's state with Server-Sent Events. It serves the whole card and each piece on its own (streak, loadout, last results), drawn by the same components as the in-game card. Phone relay built the same month (decided: on the VPS, QR pairing, results plus a live view, end-to-end encrypted): `apps/relay` is one dependency-free Node file behind nginx at `/relay/`, passing sealed messages over Server-Sent Events and POSTs; `packages/remote` holds the shared crypto (HKDF from a 256-bit secret carried after the `#` of the QR link, giving the room name and an AES-GCM key bound to the message's direction, plus replay protection); the helper's Phone page pairs and unpairs, and `/remote/` on the site is the phone page | The OBS source mirrors the in-game overlay; a phone tap updates both |
| **8. Scoreboard assist** | Window capture + icon matching that *proposes* the result (see §8.8) | Correct proposal on a labelled test set of real scoreboards at 1080p and 1440p |
| **9. Nice-to-haves** | Shrine of Secrets panel (built December 2026: `pnpm shrine` fetches `/api/shrine` into `generated/shrine.json`, kept out of the lock; `prepare-data` puts it in the site's bundled meta and `/helper/latest.json`; shown on the home page, at the top of `/perks/` and on the helper's Run page, hidden once closed; the deploy also runs Tuesdays 15:20 and 18:30 UTC, after the 15:00 change, because the API sends no CORS header), challenge modes (built December 2026, see §3.3: themed build, Adept, general perks only, fewer perks), roll history (built December 2026: the last 20 rolls, kept in the browser), perk browser (built December 2026: `/perks/`, with search, filters and a ban list that every roll leaves out, synced with the roll settings) | — |

## 6. Maintenance runbook (new chapter day)
1. The daily job opens a PR: "Data 10.4.0: +1 killer, +1 survivor, +6 perks, 3 icons missing".
2. For each missing icon, find the wiki file name and add one line to `packages/sync/overrides/images.json`, then run `pnpm sync` on the PR's branch and push the new `data/lock.json`.
3. If the chapter is licensed, add its DLC id to the licensed list.
4. Merge. Deploy happens automatically.

## 7. Risks & mitigations
| Risk | Mitigation |
|---|---|
| tricky.lol goes offline or changes format | Snapshot keeps the app working; adapter isolates format; fixtures make a fix quick. Last resort: game-file extraction. |
| Rate limiting | ~9 requests per real update, 1 request per idle day. Optionally tell tricky (Discord `tricky.au`) about the project as a courtesy. |
| wiki.gg renames files | Self-hosted copies don't break; the next sync reports the miss. |
| Behaviour takedown / licensed IP | Non-commercial, disclaimer, credits; option to hide licensed portraits. |
| Data errors upstream | Validation fails closed; `overrides.json` can patch any field. |

## 8. Streak overlay

### 8.1 Anti-cheat: what is and isn't safe
DBD uses **Easy Anti-Cheat (EAC)**. What we found:
- Behaviour's game rules ban third-party software that gives an **unfair advantage**, unless Behaviour has whitelisted it.
- Behaviour support told the FogBuddy developer that tool was not against the game rules, but warned **EAC could still flag it** and Behaviour can't overturn an EAC ban.
- No official statement explicitly approves any third-party overlay. Established tools (DBD OverlayTools, Fog Companion, Hook Counter) all stay **outside the game process**. DBD OverlayTools states it never reads memory or injects into the game.

The rule that follows: **never touch the game process.** A streak counter gives no gameplay advantage, and if it never injects, hooks or reads the game, there is nothing for EAC to detect.

| Approach | Touches the game? | Anti-cheat risk | Verdict |
|---|---|---|---|
| **Separate always-on-top window** (Tauri, click-through, over a borderless-windowed game) | No: it's just another window on the desktop | Very low; same category as Discord's or Steam's own windows, a music player, or DBD OverlayTools. Doesn't show over exclusive fullscreen. | ✅ **Primary: the in-game overlay the player sees** |
| **OBS browser source** (a web page OBS composites onto the stream) | No: OBS captures the screen | **None** | ✅ Secondary, for streamers |
| **Overwolf app** | Overwolf injects, but it's a vetted, widely used platform | Low, but no guarantee ("not shown to result in bans") | ⚠️ Possible later; ties you to Overwolf's review and ad platform |
| Reading screen pixels (OCR of the end-game scoreboard) | No: reads pixels, like OBS does | Low | ⚠️ Optional assist only (see 8.3) |
| DirectX hooking, DLL injection, memory reading | **Yes** | **High: this is what EAC exists to catch** | ❌ Never |
| Decrypting the game's log files | No, but circumvents game protection | Against the spirit of the rules | ❌ Never |

### 8.2 What kinds of overlay we could build
**Decided: the primary overlay is one the player sees on their own screen while playing, with no OBS required.**

1. **In-game overlay (primary)**: a transparent, **always-on-top, click-through** window from the Tauri desktop helper, drawn over DBD. It's a separate desktop window; it never injects into, hooks or reads the game.
   - Shows the current and best streak, the current randomized loadout (character portrait + 4 perk icons) and recent results.
   - Layouts: compact badge, full loadout card, ticker. User-positionable (snap to a corner), with scale and opacity settings, and auto-hidden while DBD isn't running.
   - **Needs DBD in borderless windowed mode.** The helper reads `FullscreenMode` from `GameUserSettings.ini` (1 = borderless) and tells the user if they're in exclusive fullscreen, where no overlay window can show.
   - Input via **global hotkeys** (e.g. Ctrl+Alt+W = win, Ctrl+Alt+L = loss, Ctrl+Alt+Z = undo, Ctrl+Alt+R = re-roll). The overlay stays click-through so it never steals focus or clicks from the game. Settings live in the helper's normal window.
   - Optional scoreboard-detection assist (see 8.8) can pop up "Win (3K)? ✓ / ✗".
2. **Stream overlay (secondary, for streamers)**: OBS's *Game Capture* doesn't capture other windows, so streamers add a browser source instead. The helper serves it on `http://127.0.0.1:<port>/obs/<token>/card` (and each piece on its own), rendering the same state with the same components.
3. **Web randomizer and control panel**: the public site rolls loadouts for anyone without installing anything. Players without the helper can still keep a streak on the website, but they won't get the in-game overlay.

**Streak modes** (this is where the randomizer and overlay join up):
- **Classic streak**: count consecutive wins on one killer or survivor.
- **Randomizer streak**: every match rolls a new character and build; the streak continues while you keep winning.
- **Ironman / "every killer"**: win with each killer once, in random order; the overlay shows killers left.
- A configurable **win rule**, e.g. killer: 4K, or ≥3 kills; survivor: escape, or ≥2 team escapes.

### 8.3 How results get into the overlay
| Method | Reliability | Effort | Notes |
|---|---|---|---|
| **Manual buttons or hotkeys** | 100% | Low | **Recommended to start.** Works on every platform (Steam, Epic, console via capture card). Stream Deck support comes free via hotkeys or URLs. |
| Screen-reading assist (detect the scoreboard, *suggest* a result, user confirms) | Medium; breaks on UI updates, resolution, language, colourblind modes | High | The approach NightLight uses (see 8.8). Best route to automation on every PC store. Never auto-commits without confirmation. |
| Steam stats polling (counters change after each match) | Medium: delayed, cumulative counters only, needs a public profile and a Steam Web API key kept server-side | Medium | **Steam only**: no Epic or Microsoft Store. Optional enhancement at most, never the core path. tricky.lol's `playerstats` returned 404 for the documented example id. |
| Game log parsing | n/a | n/a | **Not viable**: the logs are encrypted by design (see 8.6). |
| Process detection ("is DBD running?") | High | Low | Passive: reading the OS process list, as Discord's "Now Playing" does. Can show *In game / Idle* on the overlay. It can't see match results. |

**Target: all major PC stores (Steam, Epic, Microsoft Store / Game Pass).** Manual input is the only method that works the same on all of them, so it's the core. Everything else is an optional, store-specific bonus.

### 8.4 Where streak state lives and how it syncs
With the in-game overlay as the primary product, **the desktop helper is the hub**. It keeps the state on the player's PC and renders it everywhere locally. **No server is needed for the core experience.**
- **State:** one small JSON document (`{mode, rules, current, best, history[], loadout}`) saved in the helper's app-data folder, with export/import.
- **In-game overlay:** the helper's own window, which reads the state directly.
- **OBS (streamers):** the helper serves `http://127.0.0.1:<port>/obs/<token>/<piece>` and pushes updates over Server-Sent Events (one-way is all it needs, with no extra dependency). OBS browser sources can load localhost pages, so nothing leaves the PC.
- **Hotkeys:** registered by the helper itself.

**Phone or second-device control (built, phase 7).** A phone can't reach the helper directly: HTTPS pages can't open plain `ws://` to a LAN address, and exposing the PC is a bad idea. So remote control needs a small **cloud relay**: the helper and the phone both connect out to it, joined by a secret id. That relay is the only server-side realtime piece in the whole project, and it's optional. §9.7 covers where it would run.

**Website-only users** (no helper): the streak lives in the browser's `localStorage` on the site. No in-game overlay, but the randomizer and counting still work.

### 8.5 Overlay-specific risks
| Risk | Mitigation |
|---|---|
| Player in exclusive fullscreen, so the overlay can't show | Helper reads `FullscreenMode` from `GameUserSettings.ini` and explains how to switch to borderless. |
| Overlay steals focus or a click mid-chase | Overlay window is always click-through and never takes focus; all input via global hotkeys. |
| Hotkey clashes with game binds | Configurable hotkeys (built); helper reads `Input.ini` (plaintext) read-only to warn about clashes. Whether that file holds DBD's binds is still to be verified. |
| Someone else's process talks to the local OBS endpoint | Bind to 127.0.0.1 only, random port, token in the browser-source URL. |
| Overlay unreadable on stream or in-game | Layout presets, scale and opacity settings, high-contrast mode; test at 720p and 4K. |
| Behaviour changes its stance on overlays | The overlay is a normal desktop window that never touches the game, the same category as Discord's or Steam's own windows. Monitor Behaviour's rules; the web randomizer keeps working regardless. |

### 8.6 Local game files: deep review (read-only, game not running)
Reviewed `%LOCALAPPDATA%\DeadByDaylight\Saved\` on the dev PC (Epic and newer installs, 12 log files from Feb–Dec 2026, 0.7–25 MB each). Only statistics and file metadata were read. Nothing was decrypted and the game was not touched.

| File(s) | Format | Usable? |
|---|---|---|
| `Logs\DeadByDaylight*.log` | **Encrypted.** Entropy 8.000 bits/byte (the theoretical maximum), every file size an exact multiple of 16 bytes (a 128-bit block cipher such as AES), zero repeated 16-byte blocks, no shared header between files (fresh IV/key per file), not zlib-compressed. The crash reporter copies it as `DeadByDaylight.log.encrypted`, confirming this is deliberate. | **No.** Behaviour almost certainly encrypted logs to stop lobby tools revealing the killer. Decrypting them would circumvent that protection, so we won't. |
| `Logs\` **file names and timestamps** | `DeadByDaylight-backup-YYYY.MM.DD-HH.MM.SS.log` is written on each launch rotation | Only for **session** times (when you played), not matches or results |
| `PersistentDownloadDir\RemoteContentCache\*.json` (catalog, dlcList, gameplayTunables…) | **Also encrypted**: a `Dbd…` header followed by base64 ciphertext | **No** |
| `Config\WindowsClient\GameUserSettings.ini` | **Plaintext** INI | **Yes, read-only.** `FullscreenMode` (0 = exclusive fullscreen, 1 = borderless, 2 = windowed) tells the desktop helper whether an always-on-top overlay will be visible, and can prompt the user to switch to borderless. `ResolutionSizeX/Y` and `Language` would feed a future screen-reading assist. |
| `Crashes\…\UEMinidump.dmp` | Process memory dump | **Never read**: it's a snapshot of game memory. |

### 8.7 What is publicly known about the logs
**What they're for (official).** Behaviour's support article ("How to collect your Dead by Daylight logs", updated May 2025) says support may ask for `DeadByDaylight.log` because it shows the moments **leading up to errors and crashes**. PC bug reports on the forums and BetaHub also ask for logs. So the content is diagnostic, but encrypted so that only Behaviour, which holds the key, can read it. The encryption keeps **players** out; it isn't there because the content is secret.

**History.**
| When | Change | Source |
|---|---|---|
| Before mid-2020 | Plain-text Unreal Engine log. Community tools read it live for **killer identity in the lobby**, killer offerings, map, server region, queue time and match duration. | LOOP / LobbySimulatorCompanion README, DBD-Plus README |
| Patch **4.0.0** (2020) | Behaviour stripped much of the data; DBD-Plus notes perks stopped being logged entirely | DBD-Plus README |
| Patch **4.1.0** (28 July 2020) | **Logs encrypted.** LOOP was discontinued the same week and DBD-Plus deprecated; both authors said the data couldn't be recovered | LOOP README, DBD-Plus README, Steam thread (28 July 2020) |
| 2021 | A community script for reading the killer from logs is marked "OUTDATED" | deadkex gist |
| Since | Behaviour keeps narrowing early killer reveal; the newer Match Details screen only names the killer after the first chase or health-state loss | BHVR Discord / forum announcement |

**Why this matters for us.** The encryption was a direct countermeasure to tools that gave survivors an advantage. Decrypting it, even only to read match results, would mean circumventing a deliberate anti-cheat-motivated protection. It would also likely fall under the game rules' ban on third-party tools that "gain any kind of unfair advantage", since the same decrypted stream contains the lobby data Behaviour hid. And it would break whenever the key or format changes. For a public community tool that's a reputational and ban risk for every user. **Not pursued.**

**What the logs *can* still give us, legitimately:**
| Signal | How | Value |
|---|---|---|
| Session start/end | Rotation file names (`DeadByDaylight-backup-YYYY.MM.DD-HH.MM.SS.log`) and modified times | "Played today from 14:24–15:24": session history, auto-arm the overlay |
| Activity bursts | Sample only the **file size** of the live `DeadByDaylight.log` once a second. It's append-only, so growth rate is visible without reading content. | **Unverified hypothesis:** write bursts might line up with match load and end screens, which could prompt "Match ended, Win or Loss?" on the control panel. Needs the experiment below. |
| Crash happened | A new `Saved\Crashes\UECC-*` folder appears | Overlay can pause the streak instead of counting a loss |

**Tested on the 12 existing log files (metadata and ciphertext statistics only):**
- **Session boundaries can be recovered exactly.** The `backup-…` name stamp is the session's **last write in UTC** (always exactly 1 h behind local mtime on this UTC+1 PC). The backup's **creation time** is when the *next* launch rotated it, i.e. the next session's start. Chained together they give every session's start, end and length. Example from this PC on 16–17 Dec: two 1–2 minute launches, then sessions of 36, 60, 72, 81, 134, 53 and 75 minutes. Write rate was 98–186 KB/min.
- **Nothing inside a session is recoverable.** Every structure test matched pure random data: no length-prefixed records (small 32-bit values at aligned offsets appear at exactly the random rate, e.g. 158 vs. ≈162 expected), no repeated 8-byte markers, no per-position byte bias. A finished log keeps no record of *when* each part was written, so match boundaries can't be found after the fact.
- So after-the-fact analysis yields **session history only**. Match-level timing would need live size sampling while playing, and the scoreboard approach in 8.8 makes that unnecessary.

### 8.8 How NightLight gets end-of-match stats (and what we can borrow)
Per NightLight's docs (Uploading Stats, NightLight Desktop, Auto-capture):
- **It never reads the game.** Stats come from an uncropped **screenshot of the end-game scoreboard**. NightLight's image recognition reads the icons for perks, killer, add-ons and offerings; the docs don't say whether this runs on their server or locally.
- **Three ways in:** manual upload; a ShareX hotkey with a NightLight API token; or **NightLight Desktop**, which checks the DBD window **at a regular interval** to see whether the scoreboard is showing and captures it automatically. It captures with the same standard method common screenshot tools use. If a match was unfinished, it recaptures after the game ends.
- **Platforms:** Steam, Epic and Windows Store/Xbox PC detected by default; GeForce NOW via a capture-source setting; console players upload screenshots by hand.
- **Anti-cheat:** the developer says it was built to make EAC issues "technically unlikely" but can't rule them out. That's the same honest position this plan takes for any screen-reading feature.
- **No public API** for reading NightLight stats was found.

**What this means for the streak overlay:** NightLight shows that the scoreboard screenshot is the community-proven, store-independent way to get match results without touching the game. Our version of 8.3's "screen-reading assist":
1. The desktop helper captures the DBD window every ~2 s, using Windows Graphics Capture (the API OBS and the Snipping Tool use), only while the DBD process is running.
2. It detects the scoreboard layout cheaply, e.g. a fixed UI region template at the user's resolution from `GameUserSettings.ini`.
3. It reads the outcome: survivor status icons (escaped / sacrificed / killed / disconnected) and the killer portrait. It matches perk and add-on icons against the **same wiki.gg icon set the data pipeline already downloads**, so no extra assets are needed. *The exact scoreboard layout for each role is still to be verified against real screenshots.*
4. It **proposes** "Win (3K)?" on the control panel; you confirm with one tap. Manual input stays the fallback.
5. Optionally, it uploads the same screenshot to NightLight for you (via their ShareX-style token), so the two tools work together instead of competing.

**Conclusion:** the game exposes no readable match data on PC. That confirms manual Win/Loss input as the core design, with process detection and the settings file as safe, read-only helpers.

**Training data and the icon matcher (December 2026).**
- **Where the data comes from.** No public set of scoreboard screenshots exists. The wiki has one or two, NightLight keeps its users' uploads, and dbdie_ml publishes none. Bulk-downloading other people's posts would break the sites' terms. So we don't train a model on screenshots. Instead we match against the icon set we already have, and practise on scoreboards drawn from it.
- **Real screenshots.** A handful of real scoreboards (yours, saved after matches) are needed for two things: to measure the layout at 1080p and 1440p, and to check the matcher. They stay on your machine under `.cache/` and are never committed.
- **The matcher (`packages/scoreboard`).**
  - It correlates edges rather than colours, so the tile's rarity colour, its glow and the game's brightness don't decide the answer.
  - For each candidate icon, it estimates the tile colour from the parts of the slot the icon leaves bare.
  - Each candidate is tried at a grid of positions around the slot (half size first, then the best few at full size), because a box even a sixth of a slot off makes every icon look alike.
- **Rarity.** Some icons share a drawing and differ only in rarity, such as Faint vs Murky Reagent and Toolbox vs Worn-Out Tools. Each match reports the tile's colour where that icon leaves it bare. Its hue (in OKLab, which holds steady as a tile darkens) says the rarity, and that settles candidates that tie on the drawing.
- **Results on practice scoreboards** (`node packages/scoreboard/scripts/synth.ts`). The practice icons:
  - are the helper's own 128 px icons, on a tile of their real rarity;
  - are 26–64 px across, blurred and JPEG-compressed;
  - have the slot box up to an eighth of a slot off (a sixth for perks).

  | Icon kind | Read correctly, rarity included | Time per slot |
  |---|---|---|
  | Perks | 100% | about 70 ms |
  | Add-ons (all 963) | 100% | about 120 ms |
  | Add-ons (one killer's or item's) | 100% | about 45 ms |
  | Offerings | 100% | about 40 ms |
  | Items | 100% | about 35 ms |

  With the box exactly placed, perks score 100%. When it's a sixth of a slot off and only that one spot is tried, perks drop to 57%.
- **Narrowing the candidates.** In a real scoreboard, killer and survivor rows each take only their own perks, and add-ons narrow to the killer's power or the item. That makes each slot's bank far smaller.
- **Capture (built December 2026).** A rebindable hotkey, Ctrl+Alt+S, saves one picture of the game's window as a PNG in the helper's data folder (`scoreboards/`). It uses Windows Graphics Capture: borderless on Windows 11, with a brief yellow border on Windows 10. Nothing is sent to the game and its process is never opened. Exclusive fullscreen comes out black, and the helper says so. These pictures are the real scoreboards the layout gets measured from. Automatic detection waits until the layout is known.
- **First real screenshots (December 2026).** Four killer screenshots at 1440p, taken mid-match with Steam's F12 (JPEG), so they show the HUD rather than the scoreboard. `scripts/try.ts` runs the matcher on boxes measured by hand. The HUD's four perks were named right in all four shots, 16 of 16, with the winner at 0.70–0.85 against 0.52 at most for the runner-up, about 55 ms each against the 148 killer perks. The claw marks over each diamond's corner didn't get in the way. A perk's tile is much brighter when the perk is active (purple from 64,12,85 to 186,45,212), but it still reads as the same colour. At 1440p each diamond is about 120 px across, centred near (2345, 1155), (2265, 1235), (2427, 1235) and (2345, 1315). The end scoreboard itself is still to come.
- **More screenshots (December 2026).** 35 in all, still mid-match on two maps: 27 JPEGs from Steam's F12 and 8 PNGs from the helper's Ctrl+Alt+S. The capture works in game: borderless, no yellow border, never black. The HUD perks were named right in 34 of 35. The one that wasn't is a cutscene with no HUD, where the matcher still named whatever came closest, one of them at 0.71 with a 0.16 lead, as far ahead as the weakest real hits. So the score can't tell an empty slot from a real one, but the tile can. Every real perk's tile read purple or red; every empty slot read grey (chroma under 0.025). The rule to keep is that a grey tile means the slot is empty. A perk mid-flash, its tile half washed out, dropped to 0.47 but was still named right.
- **The first real end scoreboard (December 2026).** A killer match at 1440p (Steam JPEG), the player as the Slasher against four bots. The player runs a custom icon pack, which keeps each icon's line art but redraws the tiles (starry purple and red perks, teal add-ons, a brown-red offering). Bots' rows show only empty outlines.
  - **Layout at 1440p.** Rows are 136.6 px apart. The killer's row is the fifth, centred at y ≈ 1010; the survivors' rows are centred at y ≈ 464, 600, 737 and 873. Along a row:
    - four perk diamonds, about 58 px across, centred at x ≈ 291, 357, 424 and 491;
    - the offering, a hexagon centred at x ≈ 573;
    - the power, or the survivor's item, a 57 px square at x 623–680;
    - two add-ons, 54 px squares at x 711–764 and 771–824.

    Each player's fate icon sits left of the name, at x ≈ 290, and the score at x ≈ 960. The Tab "Match details" screen during a match shows the same icons in another layout.
  - **Read.** All seven filled slots were named right among every candidate: the four perks, the offering (Annotated Blueprint) and both add-ons (Sleeping Bag and Coroner's Coffee, both the Slasher's, picked out of all 963 add-ons). They scored 0.65–0.84 and led the next guess by 0.20–0.39.
  - **Empty slots.** They scored 0.31–0.46 and led by 0.02–0.10, so on the scoreboard a slot counts only at a score of 0.55 or more and a lead of 0.15 or more. The grey-tile rule from the HUD doesn't carry over: the scoreboard's empty slots sit on a slate-blue panel (about 46,64,80) that reads as a colour.
  - **Tile colours and icon packs.** The pack's tiles aren't the game's colours (its uncommon add-ons are teal, its common offering brown-red), so `TILE_COLOURS` can't be calibrated from these screenshots. More importantly, rarity read from the tile only works with the game's own icons. It must stay a tie-break that's skipped when the tile doesn't read clearly, and screenshots with the default icons are needed to calibrate it.
  - **Rarity colours, with the default icons (December 2026).** The same Slasher loadout, shot again without the icon pack: every slot was still named right, and higher (0.77–0.90, against 0.65–0.84 with the pack). Patch 8.7.0 recoloured the rarities: common brown, uncommon green (was yellow), rare blue (was green), very rare purple, visceral pink (the wiki's Rarity page). Measured tiles: common (82,46,36), uncommon (43,114,42), and perks at tier III purple (105–128, 38–50, 127–149). Those now set `TILE_COLOURS`; rare and visceral stay estimates until a screenshot shows them. Each measured tile reads as its rarity at 0.94–1.00, and the pack's tiles happen to read as theirs too (teal as uncommon, brown-red as common). The scoreboard's empty-slot panel reads as rare, so emptiness has to come from the match, not the colour. The practice scoreboards hold: add-ons 99.8% (one miss between two very rare Singularity add-ons, the same with the old colours), offerings and items 100%. The site's and the helper's own tiles (`packages/theme/theme.css`) still use the colours from before patch 8.7.0.
  - **Empty slots, in the matcher (built December 2026).** `filled()` (src/slot.ts) counts a slot as holding an icon when the best scores at least 0.55 and leads the best *differently drawn* candidate by at least 0.15, so icons that share a picture don't count against each other. All 15 slots checked on the real scoreboard come out right: 7 filled, 8 empty. The HUD needs its own thresholds: perks mid-flash there scored as low as 0.47 with a 0.14 lead.
  - **Fates.** Each player's fate is a white icon about 40 px across, left of the name (centred at x ≈ 290, on the name's line, about 68 px above the row's icons). The scoreboard showed three kinds:
    - a running figure in a doorway: escaped;
    - a screaming skull with a spike: sacrificed;
    - a plain skull: killed (mori or bled out). The wiki notes that a killed survivor shows a different skull from a sacrificed one.

    The killer's row has the killer's emblem there instead. A fate is steady once the screen settles: two frames six seconds apart match. The wiki's articles don't show these icons (only one possible file, `IconHelp_BleedOutDeath.png`, and that unconfirmed), so a fate reader can't ship reference art the way the perk matcher does.
  - **Fate reader (built December 2026).** `readFate` (src/fate.ts) learns each fate from the player's own scoreboards: they name a fate once, and the helper keeps that sample (576 numbers, no picture) on their PC. A sample keeps only how white each pixel is (its darkest channel), on a 24 × 24 grid scaled to zero mean and unit length, so the row's colour (slate blue, the killer's red, the fog) drops out; samples compare by correlation, searched up to 12% of the box either way. A fate counts at a score of 0.78 or more and a lead of 0.15 on any other fate; anything else comes back unread, which is when to ask. The score has to clear how alike two different fates are, not just no icon at all. Until a fate is learned, nothing else stops it being read as a learned one that looks like it: at first, with 0.6, the plain skull was read as sacrificed before "killed" had been named. The two skulls match each other at up to 0.72; a fate matched its own samples at 0.82 or more, even 6 px off and at 1080p. Tried with `scripts/fates.ts`, learning from one match and reading the other, in both directions: 36 of 36 right. Real fates scored 0.92–1.00 and led by 0.25 or more; the killer's emblem and patches with no icon scored 0.50 at most and led by 0.09 at most. It still reads right with the box 6 px off, and at 1080p from samples learned at 1440p. The player confirmed which skull is which: the screaming skull with a spike is sacrificed on the hook, and the plain skull is a mori or bleeding out. The disconnect icon hasn't been seen yet, and reading it needs a scoreboard that shows one.
  - **Is it the scoreboard? (built December 2026).** `isEndScoreboard` (src/board.ts) checks two things. The red "SCOREBOARD" title must be there: 42% red on the scoreboards, under 1% mid-match. At least one survivor row must have a white mark the size of a fate: 12–24% white on the real ones. The match-details page before the scoreboard has the title but no fates. Of all 129 screenshots, it picks out exactly the 4 end scoreboards. The layout is scaled by the picture's height from 1440p.
  - **Naming in the helper (built December 2026).** The helper reads each picture Ctrl+Alt+S saves. If it's the scoreboard, it says the fates aloud ("1 escaped, 1 sacrificed and 2 killed.") or how many are left to name. The Scoreboard page shows each survivor's icon from the last picture, with the fate read or four buttons to name it. A wrong read can be corrected ("Not right?"), and a fate can be forgotten. Samples are kept in `fates.json`, at most 6 per fate; three fates take about 13 KB. The page reads only pictures the helper saved: the Rust side hands over a picture only by a file name it gave out itself. Checked in the helper's window with Tauri's commands stood in for. Naming three fates on the first match read the second with nothing left to ask, and a mid-match picture was said not to be the scoreboard.
- **Still to do:**
  - the layout at 1080p and other aspect ratios (1440p is measured), and a survivor's own filled row;
  - measure rare (blue) and visceral (pink) tiles, the two still estimated;
  - check the empty-slot rule on more scoreboards;
  - see a disconnect's icon; try the naming in the real helper; and the killer portrait;
  - recognise the scoreboard and propose the result.

### 8.9 Reading hooks from the HUD (decided December 2026, not built)
The end-of-match scoreboard shows each survivor's fate but no hook count and nothing about the
gates, so a hook rule can only be read live, from the in-match HUD. The open-source
dbd-hook-counter does this with OpenCV, watching each survivor's portrait on the HUD for the hooked
state. Behaviour's forum is split on whether that is fair play, so the reader is built to give no
help in the match:
- **Off by default**, and only for a streak whose rules need hooks. It captures only the game's own
  window, with Windows Graphics Capture, only while the game runs; never the game's memory, files
  or input. Frames stay in memory and are never saved or sent anywhere.
- **Hidden until the match ends.** The overlay shows no read count during a match (the manual
  counter stays as it is: you counting yourself). The read count fills in the result and can be
  corrected before it's kept.
- **Detection:** the four survivor portraits sit at fixed places for a given resolution and HUD
  scale (`GameUserSettings.ini`). Each portrait is matched against the hooked-state icons (hooked,
  sacrificed) a few times a second; a new hooked state counts one hook. Colourblind modes and HUD
  scales each need their own templates.
- **Needs before building:** real screenshots of the HUD with survivors hooked, at 1080p and
  1440p and at the default HUD scale, to build the templates and a labelled test set. The target
  is the same as Phase 8's: every hook counted on a set of recorded matches, with none counted
  twice.
- The gates are left manual: the exit gates opening has no reliable HUD sign of its own.

## 9. Technology choices (researched 2026-12-19)
Versions were checked against npm, crates.io and the Node.js release index on the day; key ones spot-checked twice.
Principle: **use maintained, widely used libraries**, keep dependencies few, and pin pre-1.0 ones.

### 9.1 Hosting option A: Cloudflare serverless (free tier)
*Compare with option B, your existing VPS, in §9.7.* With the in-game overlay running locally (§8.4) and no Discord bot, the server-side needs shrink to **a static site, an update feed for the helper, and an optional relay**.
The pieces all fit on one Cloudflare account, one repo and one deploy, at **$0**, with a **$5/month** upgrade path if the project grows:
| Need | Cloudflare product | Free-tier fit |
|---|---|---|
| Website + ~1,600 icons | **Workers static assets** | Asset requests free and unlimited; 20,000 files / 25 MiB per file |
| Overlay ↔ control-panel realtime | **Durable Objects** (SQLite-backed, WebSocket Hibernation), one per overlay | Available on Free; 100k requests/day; hibernating sockets cost no duration; outgoing messages free |
| Discord bot (slash commands) | **Worker** receiving HTTP interactions | 100k requests/day, 10 ms CPU each. Discord maintains an official Workers sample. |
| Accounts / streak history (later) | **D1** (SQLite) | 5M reads / 100k writes per day, 5 GB |
| Not used | KV | Only 1k writes/day, too low for counters |

**Alternatives rejected:**
| Option | Why rejected |
|---|---|
| Supabase | 200 realtime connections; pauses after 7 days idle |
| Firebase | Realtime Database limited to 100 connections on the free plan |
| Ably, Pusher, Liveblocks | 100–500 connections free |
| InstantDB | Shutting down its cloud in 2027 |
| Deno Deploy | Sunset in April 2027, per its own pricing page |
| Netlify | Daily deploys alone would exceed the free credits |
| Vercel Hobby | Non-commercial-only terms, cold starts against Discord's 3 s deadline |
| A *new* VPS | OS patching and TLS to run, ≈€5.50+/month. **Your existing VPS is a different case: see §9.7.** |

GitHub stays the home for code, the daily sync Action and desktop releases. **GitHub Pages** is a zero-config fallback host for the static site.

### 9.2 Web app (randomizer, overlay, control panel)
| Concern | Choice | Version | Why |
|---|---|---|---|
| Language | **TypeScript** | 7.1 (native Go compiler) | One language for sync script, engine, web, bot and realtime server |
| Framework | **SvelteKit 3 + Svelte 5**, `adapter-static` / Cloudflare adapter | kit 3.5.3, svelte 5.62 | Smallest runtime per route, which keeps the OBS overlay tiny. First-class prerendering. Single-file components suit contributors. *Fallback:* Vite + React 19 if contributors know React better. |
| Styling | **Tailwind v4** + a few **Bits UI** primitives (dialog, combobox) for accessibility | 4.3 / 2.24 | Works in OBS's embedded Chromium. The overlay itself uses plain scoped CSS so streamers can add custom CSS. |
| OBS compatibility floor | **Chrome 127** | — | OBS 31/32 ship Chromium 127; OBS 33 ships 150 |
| Realtime client/server | **partysocket** / **partyserver** (Cloudflare's PartyKit) | 1.3.0 / 0.5.10 | Reconnecting WebSocket client and Durable Object helpers. Pre-1.0, so pin the versions. |
| Seeded RNG | **pure-rand** (xoroshiro128+, unbiased `uniformInt`) | 8.4 | `seedrandom` hasn't been published since 2019 |
| i18n | **Paraglide JS** | 3.5 | Compiled and tree-shakable, with official SvelteKit setup. The DBD community is global. |
| Local settings | **localStorage** with versioned JSON | — | Data is a few KB; IndexedDB would be overkill |
| IDs / secrets | **nanoid** (overlay id) + 32-byte `crypto.getRandomValues` secret in the URL fragment; only its hash is stored | 6.0 | Fragments never reach servers or logs. No UUIDv7, because it embeds a timestamp. |

### 9.3 Data sync pipeline (GitHub Actions, daily)
| Concern | Choice | Version |
|---|---|---|
| Runtime | **Node 26 LTS** (runs TS directly, native `fetch`) | 26.15 |
| Schema validation | **Zod 4** (`zod/mini` if anything is validated client-side) | 4.6 |
| HTTP retry | native `fetch` + `AbortSignal.timeout` + **p-retry** | 9.0 |
| HTML sanitizing | **sanitize-html** (allow-list, no DOM needed); the client renders only the same allow-list | 2.19 |
| Images | **sharp** (PNG → WebP), cached by source hash | 0.35 |
| Diff report | Small in-house script (IDs added/removed/changed) | — |

### 9.4 Quality and tooling
| Tool | Purpose |
|---|---|
| **pnpm** 12 | Packages. Waits a day before installing newly published versions, a supply-chain safeguard. |
| **Vitest** 5 + **fast-check** 5 | Unit tests and property tests (no duplicate perks, filters respected, seed determinism) |
| **Playwright** 1.66 | Screenshot tests of overlay layouts in Chromium |
| **ESLint 10** flat config + eslint-plugin-svelte + **Prettier** 3 | Linting and formatting. Biome's and oxlint's Svelte support is still incomplete. |
| **Renovate** | Grouped dependency updates with a minimum release age. Dependabot's cooldown has a known gap with grouped updates. |

### 9.5 Discord bot (**not in the roadmap**, kept for reference)
| Concern | Choice | Why |
|---|---|---|
| Architecture | **HTTP interactions only**, no gateway | Slash commands, autocomplete, buttons and modals all work over HTTP. A gateway is only needed for reading messages, presence or voice, which the bot doesn't need. |
| Install type | **Guild install + user install** | User-installable apps let `/roll` work in DMs and any server without an admin adding the bot |
| Libraries | **discord-interactions** (official; signature check) + **discord-api-types** + small router | Minimal dependencies; the TS engine imports directly. *Alternative:* `slash-create` (has a Workers adapter) if a framework is wanted. |
| Output | **Components V2** Media Gallery: character, perks, item, add-ons and offering icons, with no image rendering | Server-side image compositing (Satori/resvg) would blow the free 10 ms CPU limit. "Share as image" happens in the browser with canvas instead. |
| Later | **Discord Activity**: the web randomizer embedded inside Discord | Possible via the Embedded App SDK 2.5. Unverified apps may be limited to small servers, so it's a phase-2 idea. |
| Not chosen | discord.js 14 (gateway-oriented; v15 still in development), Python/.NET/Rust libraries (would duplicate the engine) | — |

### 9.6 Desktop helper (Windows; **core**: hosts the in-game overlay)
*Note:* you've already shipped an Electron app (Fogline, see §9.7) with `electron-updater`, so Electron is a known path for you. Tauri is still recommended here: the helper runs in the background beside the game the whole session, so its ~100 MB+ RAM and 113 MB installer would be a real cost, and its Rust core also gives the capture and icon-matching code. The update feed works the same way (`latest.json` instead of `latest.yml`).
| Concern | Choice | Version | Why |
|---|---|---|---|
| App framework | **Tauri v2** (Rust core, web UI reusing the Svelte components) | 2.13.1 | Installer of a few MB, low RAM, built-in signed auto-updater via GitHub Releases. Electron 45 would be 80–100 MB and 150 MB+ RAM for a background tool. |
| Window capture | **windows-capture** crate (Windows Graphics Capture, the API OBS uses) | 2.0.1 | Per-window capture, works with borderless games, one frame every ~2 s. *Alt:* `xcap` 0.10. |
| Icon recognition | **imageproc** (normalized cross-correlation template matching) + **image_hasher** (perceptual-hash shortlist) | 0.27 / 4.0.1 | Pure Rust with no OpenCV DLLs, and **compiles to WebAssembly**. The same matcher can read manually uploaded scoreboard screenshots in the web app. ONNX (`ort`) only if template matching proves insufficient. |
| Process detection | Win32 **Toolhelp32 snapshot + EnumWindows**, which never opens a handle to the game | — | `sysinfo` may open processes with memory-read rights. Avoid it under the never-touch-the-game rule. |
| Global hotkeys | `tauri-plugin-global-shortcut` | 2.x | Official plugin |
| Local OBS integration | **obs-websocket v5** (built into OBS 28+) | — | The helper can trigger scene changes or overlay events locally. Not used for phone control: HTTPS pages can't reach OBS's plain `ws://`, and the phone would need OBS's full-control password. |
| Code signing | **SignPath Foundation** (free for open-source; builds signed from CI) | — | Unsigned installers trip SmartScreen, Smart App Control and antivirus heuristics, which matters for a screen-capturing app. Azure Artifact Signing ($9.99/month) only accepts individuals in the US and Canada. |
| Distribution | GitHub Releases + Tauri updater, then **winget** | — | Back up the updater signing key; losing it strands existing installs |

**Game executables to detect:**
| Store | Executable | Status |
|---|---|---|
| Steam | `DeadByDaylight-Win64-Shipping.exe` | Confirmed on this PC |
| Epic | `DeadByDaylight-EGS-Shipping.exe` | From public reports |
| Microsoft Store | `DeadByDaylight-WinGDK-Shipping.exe` | Single report, **to verify** |

**Overwolf:** rejected. Per a single, undated forum post, it offers no real-time DBD game events. Its overlay injects into the game, and it takes a 20–30% revenue share.

### 9.7 Hosting option B: your existing VPS (reviewed read-only, 2026-12-19)
**What's there now:**
| Area | Finding |
|---|---|
| Machine | Hetzner, Ubuntu 24.04, kernel 7.0, **62 GiB RAM (≈42 GiB available)**, 906 GB disk (34% used), load ≈0.2. Huge headroom. |
| Web stack | **nginx** with HTTP/2. Let's Encrypt certificates via **certbot** (webroot in `/var/www/certbot`). Sites under `/var/www/<site>`, shared through a `webdev` group. |
| Edge | Domains are proxied by **Cloudflare**, with `cloudflare-realip` configs. Sites are proxied A records to the VPS; port 443 is an nginx SNI router (`stream.d/fogline-443.conf`) that hands them to vhosts on `127.0.0.1:8443`. The `cloudflared` tunnel that runs serves only relay.meowynetwork.com. |
| Hardening | fail2ban, unattended-upgrades, healthcheck timer, DB backup and restore-test timers, per-site security headers and log formats |
| Sites | catualus.dev, meowybot.com, meowynetwork.com, telemetry.catualus.dev, the Pelican panel, and **fogline.catualus.dev** |
| Other | Pelican with Wings running 11 game/bot servers; MariaDB 11.8 (host) + MariaDB 11.4 (`mariadb-games` stack); libvirt; Docker |

**Fogline is already the template for this project.** `fogline.catualus.dev`, taken offline on 15 Dec, is a DBD voice-chat app with the same shape this project needs:
- a static SPA with content-hashed `/assets/` cached for a year and a no-cache `index.html`;
- a Node API on `127.0.0.1:3001` behind nginx, including a long-lived event stream;
- a WebSocket endpoint with 12-hour timeouts (`/rtc`);
- an installer at `/download/` and an **auto-update feed at `/updates/`**.

The nginx comments record lessons already paid for: Cloudflare caching 404s on `immutable` assets, `.exe` caching, and proxy timeouts killing long-lived streams. This project can copy that config almost line for line.

**VPS vs Cloudflare for this project:**
| | **A: Cloudflare serverless** | **B: Existing VPS** |
|---|---|---|
| Extra cost | $0 (≤ $5/month if it grows) | $0, already paid for |
| Ops work | None | Small and familiar: one more vhost in an existing, hardened setup |
| Availability | Global edge; independent of the VPS | Shares fate with the box and its 11 game servers; Cloudflare's cache softens static outages |
| Optional relay | Durable Objects (new tech, pre-1.0 helper libraries) | A small Node service on localhost behind nginx, exactly like Fogline's API |
| Update feed | Static file on Workers | `/updates/` location, already proven with Fogline |
| Deploy from GitHub Actions | `wrangler deploy` with an API token | rsync over SSH with a deploy key restricted to `/var/www/<site>` |
| Lock-in | Moderate (Durable Objects) | None |
| Fit with your other projects | New account and platform to watch | Same place as everything else you run |

**Recommendation: host on the existing VPS (option B)**, e.g. at `dbd.catualus.dev` or a dedicated domain:
- **Static site and icons:** nginx, with Cloudflare proxying and caching them at the edge, copying Fogline's asset and cache rules.
- **Helper update feed:** a `/updates/` location serving `latest.json` and the installers (signed builds).
- **Optional relay (phase 7):** a small Node 26 service on `127.0.0.1`, managed by systemd, proxied at `/relay` with long timeouts.
- **Deploys:** GitHub Actions builds, then rsyncs to a staging folder and swaps it in atomically, using a dedicated deploy user in `webdev` who can write only that site's folder.

Option A remains the fallback if the project outgrows the box or you want it independent of the game servers.

**Infrastructure notes have drifted.** The `meowy-ops` notes are out of date:
- Pelican now lists 11 servers: new "Compile Pal | Telemetry" and "Custom MC | Sister's", and "ATM 10 | Mine" is gone.
- The kernel is 7.0.
- `claude-ops` is no longer in the `docker` group but is in `webdev`.
- nginx, cloudflared and the website stack aren't in the notes.

### 9.8 Still unverified (to test during the build)
- Whether an unpackaged Tauri app can hide Windows 11's yellow capture border without a prompt.
- Whether Tauri's click-through, always-on-top window stays above DBD in borderless mode on every GPU vendor, including with HDR and multiple monitors.
- Whether global hotkeys register while DBD has focus and whether the game also receives them.
- Whether Durable Object WebSocket auto-response pings count as requests on the free plan (only relevant to option A).
- Whether colourblind modes change the scoreboard outcome icons.
- The Microsoft Store executable name.
- Whether OBS browser sources and custom docks share storage.

## 10. Decisions and open questions

### Decided (2026-12-19)
| Topic | Decision |
|---|---|
| Components | **Web randomizer + desktop helper with in-game overlay** (primary) + OBS source for streamers (secondary). **No Discord bot.** |
| Overlay | Seen by the player **on their own screen while playing**, with no OBS needed. A separate always-on-top, click-through window that never touches the game. |
| Audience | **Public community project**: credits, "not affiliated with Behaviour" disclaimer, no monetization except ads; licensed characters shown **with their portraits and a credit to their owners** (decided December 2026; one build switch hides them). |
| Platforms | All major PC stores (Steam, Epic, Microsoft Store); manual input is the core tracking path |
| Web framework | **SvelteKit 3 + Svelte 5, TypeScript** |
| Desktop framework | Tauri v2 (recommended; see §9.6 for the Electron comparison) |
| Hosting | **Existing VPS** (§9.7): nginx vhost behind Cloudflare, copying Fogline's setup; deploys from GitHub Actions via rsync |
| Name | **Fogroll**, a sibling of Fogline. It was free on GitHub, npm and crates.io on 2026-12-19. It deliberately avoids "Dead by Daylight" and "DBD", which are Behaviour's registered trademarks. |
| Domain | **`fogroll.catualus.dev`** |
| Source | **Open source, MIT license**, built in CI, with free SignPath Foundation code signing for the helper |
| Win rules | **Fully configurable** (see below) |

### Win rules: configurable rule builder
Every streak has its own rule set, chosen from presets or built by hand, and stored with the streak so history stays meaningful.
| Part | Options |
|---|---|
| **Killer win** | kills ≥ N (1–4); optionally count hatch escapes as losses; optionally "no gates opened"; optionally a minimum number of hooks (all built; missing a gate or hook rule is a loss, never a draw) |
| **Survivor win** | I escaped / team escapes ≥ N / I escaped *or* team ≥ N; optionally count a hatch escape |
| **Match exclusions** | Ignore matches with a disconnect, a bot replacement, or a crash (the helper sees `Saved\Crashes`); "void" button for anything else |
| **Streak behaviour** | Loss resets, or a lives system (N losses allowed); draws (e.g. 2K) count as neutral or as a loss |
| **Presets** | "Community standard" (3K+ / I escaped), "Hard mode" (4K / I escaped), "Team player" (3K+ / team ≥2), "Ironman" (every killer once, 4K) |

How it plays out:
- **Manual input** asks only what the rule needs: a 4K rule gets *Win / Loss*, while a kills-threshold rule gets a 0–4 kills picker.
- **Scoreboard assist** (§8.8) fills in the counts and the rule decides.
- On first launch the user picks a preset. Nothing is hard-coded as the default.

### Licensing layout
The MIT license covers **only the project's own code**. Everything else is kept apart and listed in a `NOTICE` file:
| Content | Owner / terms | Where it lives |
|---|---|---|
| Fogroll source code | MIT, © Fogroll contributors | Repository |
| Dependencies | MIT / Apache-2.0 (all planned npm packages and Rust crates were checked). `sharp`'s bundled libvips is LGPL but used only at build time, not shipped. | Package managers; Tauri bundles its third-party license list into the helper |
| Game data (names, descriptions, numbers) | © Behaviour Interactive; fetched from dbd.tricky.lol | Generated snapshot, **not committed under MIT**; built by the sync job |
| Icons and portraits | © Behaviour Interactive, used under its fan-content guidelines; files hosted by deadbydaylight.wiki.gg | Generated and deployed, never committed to the repo |
| Any wiki text reused, e.g. in overrides | CC BY-NC-SA 3.0 (wiki.gg site license); keep to a minimum, attribute, non-commercial | `overrides.json`, with attribution |
| Licensed characters (Freddy, Ghost Face, etc.) | Third-party IP, outside Behaviour's guidelines | Portraits shown with a credit in the footer (decided December 2026); `SHOW_LICENSED_PORTRAITS` hides them |
| Perk, power and add-on icons from licensed chapters | Behaviour-drawn UI art | Shown like any other icon (decided December 2026 for perks; powers and add-ons follow the same rule) |

Required in the footer, README and helper's About screen: *"Fogroll is an unofficial, fan-made project, not affiliated with or endorsed by Behaviour Interactive. Dead by Daylight and all related names and art are trademarks or copyrights of Behaviour Interactive Inc."* Plus credits to dbd.tricky.lol and deadbydaylight.wiki.gg.

### Still open
1. **Microsoft Store executable name**: verify `DeadByDaylight-WinGDK-Shipping.exe`. The helper ships detecting it anyway (decided December 2026), marked unconfirmed in `apps/helper/src-tauri/src/game.rs`.

## 11. Accounts and Steam sign-in (researched 2026-12-20, not built)

The question: would an optional Steam sign-in make things easier, with synced history and stats, and the owned DLC used to pre-filter the roller?

**What Steam sign-in can give.** A verified SteamID, and nothing more. Steam offers third-party sites only the old OpenID 2.0 flow (`https://steamcommunity.com/openid/`), not OAuth or OpenID Connect. The site sends the player to Steam and Steam sends them back with signed parameters. A server then has to confirm those with Steam (`check_authentication`) before it trusts the SteamID in the claimed ID. That server would be a new endpoint beside the relay. A static page can't do it.

**Owned DLC: not possible.** This corrects an earlier assumption.

- `IPlayerService/GetOwnedGames` lists the games on an account, not DLC.
- `ISteamUser/CheckAppOwnership` does answer for DLC, but only with the publisher's key for that app, which is Behaviour's. Called with an ordinary Web API key it returns 403, and Steam rate-limits the address afterwards.
- Even a perfect answer would be incomplete. Most original characters are bought in the game with Iridescent Shards or Auric Cells, and Steam knows nothing of those.
- The only reliable signal is partial. An "Adept" achievement for a character (`GetPlayerAchievements`, which needs a server-side Web API key and game details set to public) proves that character is owned. Having no Adept achievement proves nothing.

**How SteamDB knows.** SteamDB's sign-in uses the same Web API and sees base games only. Its full list, DLC included, comes from its browser extension. The extension reads the Steam store's owned-apps list (`store.steampowered.com/dynamicstore/userdata/`, undocumented) inside the player's own signed-in Steam session, with their cookies, and passes it on. Fogroll could do the same without an extension or a server. The player opens that address while signed in to the Steam store, copies the page and pastes it into Fogroll. Fogroll reads the DLC app IDs from the paste, ticks the matching chapters, and keeps nothing else. Two limits remain:

- characters bought in the game with shards or cells still aren't on that list;
- the address is undocumented, so Valve can change it without notice.

That makes it a faster start for Steam players, not a replacement for ticking.

So the roster screen stays as it is: tick what you own, with "select by DLC" as the shortcut, and the Steam paste as a second shortcut. *The paste is built (December 2026, `apps/web/src/lib/steam.ts`), in Settings → Chapters.* It reads `rgOwnedApps` from the pasted page and matches it against each chapter's `steamAppId` from the game data (48 of the 50 chapters with characters have one). Applying it owns the base game and the chapters on the account, unticks the other Steam chapters, and leaves chapters with no Steam id as they were. It warns when the list is empty (not signed in) or doesn't include Dead by Daylight itself.

**Other stores.** Epic and Microsoft Store players would get nothing from Steam sign-in. Epic's own sign-in needs a registered Epic product and brings the same server work. That splits the community, against the scope in §1.

**What accounts would cost.** Today Fogroll keeps nothing about anyone: the site is static, the relay forwards sealed messages and forgets them, and the nginx comment promises no logs. Synced history would mean:

- a database of per-player data, with backups;
- account deletion and data export (the VPS is in the EU, so the GDPR applies);
- a privacy policy;
- care with a Steam Web API key, which is tied to a personal Steam account;
- abuse handling.

That is a standing service to run, for a benefit most players get from one PC.

**Options, cheapest first.**

1. **Stats from the local log.** *Built December 2026* (`packages/streak/src/stats.ts`), at the top of the helper's History page:
   - totals, the win rate (draws and voids left out) and the best streak;
   - each side, with average kills or how often you escaped;
   - a table of every character played;
   - a filter by mode. Matches record their mode from this version on; older ones count under All modes only.

   The website keeps no results of its own, so its stats are on the phone page.
2. **History on the phone page.** *Built December 2026.* The helper's state message now carries the last 10 results and the same stats, across all modes, still end to end encrypted and stored nowhere. The character table is capped at 40 and shortened further if the sealed message would near the relay's 16 KiB limit.
3. **End-to-end encrypted sync, no account.** *Built December 2026* (`packages/remote/src/sync.ts`, storage in `apps/relay`). How it works:
   - A 20-character sync code (100 random bits, Crockford base32) derives a slot name and an AES-GCM key.
   - The relay keeps one sealed, compressed copy per slot, with a revision number. A save over an older revision is refused, so two devices never overwrite each other unseen.
   - A copy is deleted 180 days after any device last read or wrote it.
   - The copy has three sections: the helper's streak, the website's roll preferences (owned characters, perk pool, filters; not the side to roll), and the website's roll history. Each device carries along the sections it doesn't use.
   - What changed on one side only is taken or sent. A streak changed on both sides is left for the person to choose. Preferences keep the browser in front of you (or the synced copy when joining), and roll histories are combined.

   The helper has a Sync page; the website has a Sync tab in Settings and takes `/roll/#sync=<code>` links. The helper now rolls from the synced preferences.
4. **Steam sign-in.** Only worth it for something that needs a public, verified identity, such as public leaderboards or shareable profiles. If it comes, it comes on top of 3: the sign-in names the slot instead of a code, and the stored data stays encrypted.

**Recommendation:** 1 to 3 are built; 4 only if public leaderboards become a goal.

Sources: Steamworks docs for [OpenID sign-in](https://partner.steamgames.com/doc/features/auth), [ISteamUser (CheckAppOwnership)](https://partner.steamgames.com/doc/webapi/ISteamUser), [IPlayerService (GetOwnedGames)](https://partner.steamgames.com/doc/webapi/iplayerservice) and [DLC](https://partner.steamgames.com/doc/store/application/dlc).
