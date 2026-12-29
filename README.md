# Fogroll

**A loadout randomizer and streak tracker for Dead by Daylight.**
Roll a character and build, play it, and keep count of how far the streak goes.

[**fogroll.catualus.dev**](https://fogroll.catualus.dev) ·
[Download the desktop helper](https://github.com/catualus/fogroll/releases/latest)

> Fogroll is an unofficial, fan-made project, not affiliated with or endorsed by Behaviour
> Interactive. Dead by Daylight and all related names and art are trademarks or copyrights of
> Behaviour Interactive Inc. See [NOTICE.md](NOTICE.md).

Fogroll has three parts, all free:

- **The website** rolls a survivor or killer with four perks, an item or the killer's power,
  add-ons and an offering. Nothing to install.
- **The desktop helper** is a small Windows app for playing streaks. It rolls your loadout, judges
  each result against your win rules, and shows the streak over the game.
- **Phone control** lets you enter results from your phone's browser, with the helper running on
  your PC.

## The website

- **Only what you own.** Mark the characters you have, or tick whole Steam chapters at once, and
  rolls stay inside your collection, perks included if you like.
- **Keep what you like.** Lock any slot and roll the rest, re-roll a single slot, or choose the
  character yourself. On a keyboard, R rolls and 1 to 4 re-roll a perk.
- **Ban perks** you never want, from the roller or the [perk list](https://fogroll.catualus.dev/perks/),
  which has every perk's effect and is searchable by name, owner or effect.
- **Challenges**: a themed build (all four perks from one category), Adept, general perks only,
  or fewer perks.
- **Share the build** as a link, or as a picture to paste into a chat or send from a phone. Recent
  rolls are kept in History.
- **Shrine of Secrets**: this week's shrine perks and the time left.
- **Names as your game has them.** Characters, perks, their effects, items and offerings in English,
  German, Spanish, French, Polish, Brazilian Portuguese, Russian, Japanese, Korean or Traditional
  Chinese. The site's own words are in English.

Settings stay in your browser. Sync (below) carries them to your other devices. Safari, and nearly
every browser on an iPhone or iPad, can delete them after about a month without a visit: a sync
code brings them back, and Fogroll added to the home screen or the Dock isn't affected.

## The desktop helper

Get it from the [helper page](https://fogroll.catualus.dev/helper/) or the
[latest release](https://github.com/catualus/fogroll/releases/latest): run `Fogroll-Setup`. It
installs for your Windows user only, with no administrator rights needed. It isn't code-signed
yet, so Windows may warn about an unknown publisher: choose **More info**, then **Run anyway**.
Each release lists its files' SHA-256. The helper offers new versions itself, and never installs
one while the game is running.

- **The streak over the game.** A small card in a corner of the game's screen shows the streak,
  your best, the loadout and your last results. It shows only while the game is in front, and on
  whichever monitor the game is on.
- **Hotkeys.** Enter results without leaving the game. The card confirms what each key did.
- **Win rules.** Choose a preset or set your own: kills needed, whether the hatch counts, hooks,
  exit gates, escapes needed as survivor, near misses as draws, and lives.
- **Three modes.** **Classic** keeps one build until you roll again. **Randomizer** rolls a new
  one after every result. **Ironman** means winning once with every killer, or every one you own if you've marked them.
- **Scoreboard reading.** Press a key on the end-of-match scoreboard and the helper reads each
  survivor's fate, and which of them was you, from a picture it keeps on your PC. Or let it watch
  for the scoreboard on its own (off unless you turn it on, Windows 11). It offers the result it
  reads, your own escape included, and you enter it.
- **On stream.** OBS browser sources for the whole card, or for the streak, loadout and results
  on their own, styled with your own CSS.
- **Twitch chat votes.** Sign in with Twitch and let your chat vote on which perk is rolled again.
  Viewers type a number, and the card counts along. Start a vote from the helper, your phone, or
  with a hotkey you choose. What it reads is on the
  [privacy page](https://fogroll.catualus.dev/privacy/).
- **Stats.** Win rate, best streak, and results by side and by character.
- **Names as your game has them**, on the card and your phone too. They follow the language the game
  is set to, or the one you pick at the bottom of the window.

| Default hotkey  | Does                                                  |
| --------------- | ----------------------------------------------------- |
| Ctrl+Alt+W      | A win, or "I escaped" as survivor                     |
| Ctrl+Alt+L      | A loss, or "I died" as survivor                       |
| Ctrl+Alt+0 to 4 | Kills as killer, or survivors who escaped as survivor |
| Ctrl+Alt+K      | Count a hook (Shift+Ctrl+Alt+K takes one off)         |
| Ctrl+Alt+H      | Mark the hatch on the last result                     |
| Ctrl+Alt+G      | Mark the exit gates opened on the last result         |
| Ctrl+Alt+V      | Void a match that shouldn't count                     |
| Ctrl+Alt+Z      | Undo the last result                                  |
| Ctrl+Alt+R      | Roll a new loadout                                    |
| Ctrl+Alt+O      | Show or hide the overlay                              |
| Ctrl+Alt+S      | Read the scoreboard, and offer the result it shows    |

Every hotkey can be changed or turned off on the Hotkeys page.

### It leaves the game alone

The helper never reads the game's memory, injects into it, sends it input or changes its files.
It looks at the list of running programs and open windows, the way Task Manager and Alt+Tab do,
to know when Dead by Daylight is running and in front. It reads two things from the game's settings
file: the language, for the names it shows, and the window mode, to warn about exclusive
fullscreen, where no overlay can show. Play in borderless windowed mode to see the card.
Scoreboard pictures are taken through Windows Graphics Capture, the way OBS does, and never leave
your PC. Only the end scoreboard is ever read from them, never anything that could help during a
match. Watching for the scoreboard reads a small part of each frame, about once a second at low
priority, and saves nothing unless you ask it to keep pictures, which it saves with every player's
name blacked out. Should Behaviour ever object, the site can pause all of it in every helper.

## Sync and phone control

**Sync** keeps your streak, owned characters, perk pool, bans, filters and roll history the same
on every PC and browser, with no account: one 20-character code links your devices.

**Phone control**: turn it on in the helper and scan the code it shows. Your phone opens a page
with the streak, the loadout and the result buttons, and can keep its screen on while you play. No
app needed.

Both are end-to-end encrypted. Everything is sealed with a key from your code before it leaves
the device, and the server passing it along can't read it.

## Development

You need Node.js 26 or later and pnpm 11. The desktop helper also needs Rust (stable, MSVC) and
WebView2, which Windows 11 already has.

```sh
pnpm install
pnpm sync                            # download the game data into generated/
pnpm icons                           # icons and portraits (optional)
pnpm check                           # type-check, test and check formatting
pnpm --filter @fogroll/web dev       # the website, at http://localhost:5173
```

To run the helper against a local copy of the site:

```sh
pnpm --filter @fogroll/web build && pnpm --filter @fogroll/web preview
pnpm --filter @fogroll/helper dev
```

Game data comes from [dbd.tricky.lol](https://dbd.tricky.lol/), and icons from
[deadbydaylight.wiki.gg](https://deadbydaylight.wiki.gg/). Neither is committed. The repository
keeps only `data/lock.json`, which names the data version a deploy must build from. The installer
carries no game data or art: the helper downloads it from the website.

```
apps/
  web/        The website (SvelteKit, static)
  helper/     The desktop helper (Tauri) and its overlay
  setup/      Fogroll Setup, the installer window
  relay/      Passes sealed messages for sync and phone control
packages/
  engine/     The seeded roll engine
  streak/     Streak keeping, win rules and stats
  scoreboard/ Reads fates from a scoreboard picture
  remote/     Sync and phone messages, and their encryption
  schema/     The game-data format shared by every part
  sync/       Fetches, checks and normalizes the game data
  overlay/    The card over the game, which the website shows too
  scene/      The night scene behind the pages (WebGL 2)
  theme/      Colours, fonts and shared styles
```

Releases, the data sync, new chapters and icons are covered in
[docs/maintaining.md](docs/maintaining.md), and the server in [deploy/README.md](deploy/README.md).

## License

The code is [MIT](LICENSE). Game data and art belong to Behaviour Interactive and the other rights
holders; see [NOTICE.md](NOTICE.md).
