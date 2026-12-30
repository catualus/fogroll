/**
 * The end scoreboard: pictures of it, saved by hotkey or seen by the watcher (watcher.rs), the
 * fates read from them (fates.svelte.ts), and the result they come to (offer.ts). That result is
 * only ever offered: the player enters it.
 */
import type { FateRow } from "@fogroll/scoreboard";
import type { MatchDetails } from "@fogroll/streak";
import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  onScoreboard,
  onWatch,
  openScoreboards,
  saveScoreboard,
  setWatching,
  watchedPicture,
  watchStatus,
  type SeenScoreboard,
  type WatchStatus,
} from "./bridge.ts";
import {
  boardTime,
  describeFates,
  Fates,
  type Answers,
  type Board,
  type ShownRow,
} from "./fates.svelte.ts";
import type { Helper } from "./helper.svelte.ts";
import { formatKeys } from "./keys.ts";
import {
  matchFor,
  missedOf,
  noteBoard,
  offerFor,
  offerWords,
  SAME_MATCH,
  type Implied,
  type Missed,
  type Offer,
  type SeenFor,
  type SeenMatch,
} from "./offer.ts";
import { DEFAULT_SETTINGS, type WatchSettings } from "./settings.ts";

/** How long the overlay says what the scoreboard watcher saw (ms). */
const SEEN_NOTICE = 10_000;
/** How a match is told from the others: by when its scoreboard was seen. */
export const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/**
 * A name for a scoreboard the watcher saw: never a file, but it carries the time as a saved
 * picture's name does, which says whether its result is still to enter (boardTime).
 */
function seenName(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `seen-${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}

type Uses = Pick<
  Helper,
  | "announcement"
  | "data"
  | "hotkeys"
  | "loaded"
  | "overlay"
  | "results"
  | "saveSettings"
  | "side"
  | "streak"
>;

export class Scoreboard {
  readonly #helper: Uses;
  /** The last few matches whose scoreboards were read, the last one played first. */
  #matches = $state.raw<readonly SeenMatch<Board>[]>([]);
  /** The time, to the minute: an offer runs out even when nothing else changes. */
  #clock = $state(Date.now());
  /** Each survivor's fate, read from saved scoreboards and learned from the player. */
  fates = new Fates((board) => {
    const { results, side, streak } = this.#helper;
    const { rules, loadout, mode } = streak;
    this.tick();
    const before = this.#matches[0];
    const at = boardTime(board.name) ?? this.#clock;
    this.#matches = noteBoard(this.#matches, board, { side, rules, loadout, mode }, at);
    // Another match is over: what's counted for the one before it stays its own.
    const now = this.#matches[0]!;
    if (before && before.hooks === null && now.at > before.at) {
      this.#change(before, { hooks: results.hooks });
      results.hooks = 0;
    }
  });

  constructor(helper: Uses) {
    this.#helper = helper;
  }

  /** Looks at the time again. */
  tick() {
    this.#clock = Date.now();
  }

  /** The last match whose scoreboard was seen, with its rows as they read now. */
  last = $derived.by(() => {
    const match = this.#matches[0];
    if (!match) return null;
    return { at: match.at, me: match.me, rows: this.fates.rowsOf(match.board) };
  });

  /** What the last match's scoreboard comes to (offer.ts); null when there's nothing to do. */
  offer = $derived.by(() => (this.last ? this.#offerWith(this.last.rows) : null));

  #offerWith(rows: readonly FateRow[]): Offer | null {
    const { side, streak } = this.#helper;
    return offerFor(this.#matches[0], rows, streak, side, this.#clock, this.#matches);
  }

  /** The matches before the last one whose results aren't in yet, oldest first. */
  missed = $derived.by((): readonly Missed<Board>[] => {
    const { side, streak } = this.#helper;
    const rowsOf = (board: Board) => this.fates.rowsOf(board);
    return missedOf(this.#matches, rowsOf, streak, side, this.#clock);
  });

  /** Puts `changes` in a match, wherever it is by now. */
  #change({ at }: SeenMatch, changes: Partial<Pick<SeenMatch, "declined" | "hooks" | "entry">>) {
    this.#matches = this.#matches.map((m) => (m.at === at ? { ...m, ...changes } : m));
  }

  /** Enters the result on offer. */
  enter() {
    if (this.offer?.kind === "enter") this.#enter(this.offer);
  }

  /** Enters a result read from the last scoreboard, for the loadout that match was played with. */
  #enter({ details, action, label }: Implied) {
    const by = { match: this.#matches[0]!, sure: true, fits: true };
    this.#helper.results.record(details, by.match.loadout, action ?? label, by);
  }

  /** Enters a missed match's result, before those entered since. */
  enterMissed({ match, result }: Missed) {
    if (result) this.#helper.results.recordMissed(result.details, match, CLOCK.format(match.at));
  }

  /** Which match a result entered by hand is for, if its scoreboard was seen (offer.ts). */
  matchFor(details: MatchDetails): SeenFor | null {
    return matchFor(details, this.#matches[0], this.offer, this.missed, Date.now());
  }

  /** The log's entry made at `at` is this match's result, with the hooks counted until now. */
  link({ match, sure }: Pick<SeenFor, "match" | "sure">, at: number) {
    const hooks = match.at === this.#matches[0]?.at ? this.#helper.results.hooks : 0;
    this.#change(match, { entry: { at, sure }, hooks: match.hooks ?? hooks });
  }

  /**
   * Another hook is counted, after `hooks`: those stay with the last match when it's been over for
   * long enough that this is the next one's. Hands back how many it kept, or null.
   */
  keepHooks(hooks: number): number | null {
    const last = this.#matches[0];
    if (!last || last.hooks !== null || Date.now() - last.at < SAME_MATCH) return null;
    this.#change(last, { hooks });
    return hooks;
  }

  /**
   * The entry made at `at`, with `hooks`, was taken back. True when they went back to its match, as
   * the count is another match's by now.
   */
  hooksBack(at: number, hooks: number): boolean {
    const match = this.#matches.find((m) => m.entry?.at === at);
    if (!match) return false;
    const begun = match !== this.#matches[0] || this.#helper.results.hooks > 0;
    this.#change(match, { hooks: begun ? hooks : null });
    return begun;
  }

  /** The last scoreboard's rows as they read once `said` is learned. */
  suppose(said: Answers): readonly ShownRow[] {
    const board = this.#matches[0]?.board;
    return board ? this.fates.suppose(board, said) : [];
  }

  /** The result the last scoreboard shows if its icons mean what's `said`, or null. */
  impliedBy(said: Answers): Implied | null {
    if (this.offer?.kind !== "unnamed") return null;
    const offer = this.#offerWith(this.suppose(said));
    return offer?.kind === "enter" ? offer : null;
  }

  /**
   * The player said what icons on the last scoreboard mean: enters the result that gives, unless
   * it's `entered` already, and learns the icons for next time.
   */
  async answer(said: Answers, entered: boolean) {
    const helper = this.#helper;
    const board = this.#matches[0]?.board;
    if (!board) return;
    const implied = this.impliedBy(said);
    if (implied && !entered) this.#enter(implied);
    const told = entered || !implied ? "" : `${helper.announcement} `;
    try {
      const learned = await this.fates.learn(board, said);
      if (!learned) {
        helper.announcement = `${told}Two of those icons look the same but were given different meanings, so the helper will ask again.`;
      } else if (!told) {
        helper.announcement = "Learned those icons. The helper reads them from now on.";
      }
    } catch (error) {
      helper.announcement = `${told}Couldn't save what those icons mean. ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  /** Stops offering a match's result: the last one's unless said. */
  decline(match: SeenMatch | undefined = this.#matches[0]) {
    if (match) this.#change(match, { declined: true });
  }

  /**
   * Why pictures of the game can't be taken for now, or null when they can: the maintainer can
   * pause them for every helper through the site (apps/web/helper-flags.json), should Behaviour
   * or an anti-cheat object. Offline, the last word the site gave stands.
   */
  paused = $derived.by(() => {
    const flags = this.#helper.data?.meta.flags;
    if (!flags || flags.capture) return null;
    const why = flags.note ? ` ${flags.note}` : "";
    return `Fogroll has paused saving pictures of the game for now.${why} Enter results by hand meanwhile.`;
  });

  /** True while a picture is being saved and read: a second press meanwhile is ignored. */
  #saving = false;

  /** Saves a picture of the game's window, the scoreboard showing, for the reader to learn from. */
  async save() {
    const helper = this.#helper;
    if (this.paused) {
      helper.announcement = this.paused;
      return;
    }
    if (this.#saving) return;
    this.#saving = true;
    try {
      const saved = await saveScoreboard();
      const board = await this.fates.read(saved.path.split(/[\\/]/).pop());
      const said = this.offer ? ` ${offerWords(this.offer).said}`.trimEnd() : "";
      const picture = `Saved a picture of the game (${saved.width} × ${saved.height}).`;
      helper.announcement = !board
        ? `${picture} ${this.fates.problem ?? "Another one was read since."}`
        : board.scoreboard
          ? `Saved the scoreboard. ${describeFates(board.rows)}${said}${this.#missedToo()}`
          : `${picture} It isn't the end scoreboard, so there are no fates to read.`;
    } catch (error) {
      helper.announcement = `Couldn't save the scoreboard. ${String(error)}`;
    } finally {
      this.#saving = false;
    }
  }

  openFolder() {
    void openScoreboards().catch((error: unknown) => {
      this.#helper.announcement = `Couldn't open the folder. ${String(error)}`;
    });
  }

  /** The watcher's settings: off until the player turns it on. */
  watch = $state.raw<WatchSettings>(DEFAULT_SETTINGS.watch);

  /**
   * Whether the watcher runs: the player turned it on and the site hasn't paused pictures.
   * Main.svelte tells the Rust side (syncWatcher).
   */
  watching = $derived.by(() => this.#helper.loaded && this.watch.on && !this.paused);

  /** What the watcher is doing, as it last said. */
  status = $state.raw<WatchStatus>({ state: "off" });

  setWatch(patch: Partial<WatchSettings>) {
    this.watch = { ...this.watch, ...patch };
    this.#helper.saveSettings();
  }

  /** Tells the watcher whether to run and keep pictures, to match the settings. */
  syncWatcher() {
    void setWatching(this.watching, this.watching && this.watch.keep);
  }

  /** Listens to the watcher; hands back what stops that. */
  async listen(): Promise<UnlistenFn[]> {
    const listening = [
      await onScoreboard((seen) => void this.#onSeen(seen)),
      await onWatch((status) => this.#onStatus(status)),
    ];
    // Changes only are sent: a window opened again asks how things stand.
    void watchStatus().then(
      (status) => this.#onStatus(status),
      () => {},
    );
    return listening;
  }

  #onStatus(status: WatchStatus) {
    this.status = status;
    // Without this, a watcher that can't work looks the same as a match nobody finished.
    if (status.state === "refused") {
      this.#helper.announcement = `The helper can't watch for the scoreboard right now, so enter results yourself. ${status.why}`;
    }
  }

  /** A scoreboard the watcher saw: read its fates and offer its result, never entering it. */
  async #onSeen(seen: SeenScoreboard) {
    if (!this.watching) return;
    const helper = this.#helper;
    try {
      const rgba = new Uint8Array(await watchedPicture(seen.id));
      const board = this.fates.readPixels(seenName(), seen, rgba);
      // Nothing left to do for this match: its result is in, or was turned down.
      if (!board?.scoreboard || !this.offer) return;
      const { said, notice } = offerWords(this.offer, this.#keysFor(this.offer));
      helper.announcement = `Scoreboard seen. ${describeFates(board.rows)} ${said}${this.#missedToo()}`;
      // Long enough to notice on the scoreboard, and saying what's left to do: it never counts.
      helper.overlay.flash(notice, SEEN_NOTICE);
    } catch {
      // Gone before it was asked for (a newer one came, or watching was turned off): nothing to say.
    }
  }

  /** What to add when a match before the last one still isn't entered. */
  #missedToo(): string {
    return this.missed.length > 0 ? " An earlier match isn't entered yet: see the Run page." : "";
  }

  /** The hotkey that enters `offer`'s result without leaving the game; null when none does. */
  #keysFor(offer: Offer): string | null {
    if (offer.kind !== "enter") return null;
    const key = this.#helper.hotkeys.find((h) => h.action === offer.action);
    return key?.keys && key.registered ? formatKeys(key.keys) : null;
  }
}
