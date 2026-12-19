# Fogroll

A Dead by Daylight loadout randomizer and streak overlay, for every PC store.

> Fogroll is an unofficial, fan-made project, not affiliated with or endorsed by Behaviour
> Interactive. Dead by Daylight and all related names and art are trademarks or copyrights of
> Behaviour Interactive Inc. See [NOTICE.md](NOTICE.md).

The design, research and roadmap are in [PLAN.md](PLAN.md). This repository currently holds
**phase 1, the data pipeline**, and **phase 2, the randomizer**: a seeded roll engine and the web
page that uses it.

## Requirements

- Node.js 26 or later
- pnpm 11

## Getting started

```sh
pnpm install
pnpm sync      # download game data and build generated/snapshot.json
pnpm icons     # download perk icons and portraits (optional; the site works without them)
pnpm check     # type-check, test, and check formatting
pnpm --filter @fogroll/web dev    # run the randomizer at http://localhost:5173
```

## The randomizer

`packages/engine` rolls a loadout: a role, a character and four perks. It is pure and seeded, so
the same seed and settings always give the same loadout. It respects:

- **Owned characters.** Only characters you own are rolled, and with "Only perks you can equip"
  only their perks plus the general perks.
- **Locks.** A locked slot keeps its value when you roll the rest. A lock that no longer fits your
  settings (another role, a character you unticked) is rolled again and reported.
- **The killswitch.** Anything listed in the snapshot's `disabled` is never rolled.

Its tests include property tests over thousands of random settings and a chi-square check that
perks are picked uniformly.

`apps/web` is the SvelteKit site, built as static files (`pnpm --filter @fogroll/web build`
writes `apps/web/build/`). It copies `generated/snapshot.json` into the build with a content hash
in its name, so it needs `pnpm sync` to have run first. Settings are kept in the browser's local
storage.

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

`generated/` and `.cache/` hold Behaviour's game data and are never committed.

## When a new chapter ships

Run `pnpm sync` and read `generated/report.md`. The warnings say what needs a hand. All fixes
go in [`packages/sync/overrides/`](packages/sync/overrides):

- **`licensing.json`**: add each new DLC to `licensedDlc` (third-party IP, shown by name with a
  generic portrait) or `originalDlc` (Behaviour's own). Until then its characters are treated as
  licensed.
- **`text.json`**: fill in perk numbers that upstream doesn't provide (shown as "?" until
  then). Check them in-game or on the wiki; never guess.
- **`images.json`**: run `pnpm icons` and read `generated/icons-report.md`. For each icon it
  couldn't match, find the file on the wiki and add its exact file name under the perk or
  character id.

Editing `text.json` or `licensing.json` triggers a rebuild on the next `pnpm sync`.

## Icons

`pnpm icons` (after `pnpm sync`) fetches perk icons and character portraits from
[deadbydaylight.wiki.gg](https://deadbydaylight.wiki.gg/) and converts them to small WebP files
in `generated/icons/`, named by content hash. The web build copies them into the site.

The wiki's `robots.txt` disallows its API to scripts, so the job reads three ordinary article
pages (Perks, Survivors, Killers) to learn the file names, then downloads one image at a time and
only files that are new or changed since the last run. Licensed characters get no portrait.
`pnpm icons:offline` rebuilds from the cached originals in `.cache/icons/`.

## Layout

```
apps/
  web/      The randomizer site (SvelteKit, static)
packages/
  schema/   The snapshot format (Zod schema + types) shared by every part of Fogroll
  sync/     The sync job: fetch, validate, normalize, check, write
    overrides/   Hand-kept fixes (licensing, perk text)
  engine/   The seeded roll engine (no DOM, no network)
```

## License

[MIT](LICENSE) for the code. Game data and art belong to Behaviour Interactive; see
[NOTICE.md](NOTICE.md).
