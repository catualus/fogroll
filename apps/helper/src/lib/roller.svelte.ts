/**
 * Rolling: the next loadout, or one slot of the one on show, from the synced preferences, without
 * what's banned, skipped for now or was on show a moment ago.
 */
import {
  decodeLoadout,
  describeRollError,
  encodeLoadout,
  newSeed,
  NO_ITEM,
  recentIds,
  REPEAT_WINDOW,
  rerollSlot,
  roll,
  rollSettingsFrom,
  type Loadout,
  type Locks,
  type RoleChoice,
  type RollError,
  type RollPrefs,
  type RollSettings,
  type Slot,
} from "@fogroll/engine";
import { ironmanLeft, setLoadout, type Mode } from "@fogroll/streak";
import type { Helper } from "./helper.svelte.ts";
import { loadoutWords, nameIn } from "./loadout.ts";

type Uses = Pick<
  Helper,
  | "announcement"
  | "data"
  | "ironman"
  | "ironmanOf"
  | "killers"
  | "prefs"
  | "setPrefs"
  | "setStreak"
  | "shown"
  | "steam"
  | "streak"
>;

/** How something is kept out of rolls: for good, or until the helper closes. */
type How = "ban" | "skip";

export class Roller {
  readonly #helper: Uses;
  /** The last roll, if it failed: why, and what was asked for. */
  #failed = $state.raw<{
    why: string;
    prefs: RollPrefs;
    role: RoleChoice;
    mode: Mode;
  } | null>(null);
  /** Ids skipped for now: left out while there's anything else, until the helper closes. */
  avoided = $state.raw<ReadonlySet<string>>(new Set());
  /**
   * What was just banned or skipped from a slot, to offer an undo. `was`: how it was kept out
   * before. `from` and `to`: the loadout it was in, and the one that came of dropping it.
   */
  lastDrop = $state.raw<{
    id: string;
    name: string;
    how: How;
    was: How | null;
    from: string | null;
    to: string | null;
  } | null>(null);
  /** The loadouts rolled before this one this session, newest first, for "no repeats". */
  #recent: string[] = [];
  /** What this one was before its single re-rolls, newest first: left out too, but less strictly. */
  #tuned: string[] = [];

  constructor(helper: Uses) {
    this.#helper = helper;
  }

  /**
   * Why the last roll failed, if it did. No longer once something else would be rolled from: a
   * killer unbanned, here or on the website, or the other side chosen.
   */
  get problem(): string | null {
    const { prefs, streak } = this.#helper;
    const failed = this.#failed;
    if (failed?.prefs !== prefs || failed.role !== streak.role || failed.mode !== streak.mode) {
      return null;
    }
    return failed.why;
  }

  #fail(error: RollError) {
    const { prefs, streak } = this.#helper;
    const { role, mode } = streak;
    this.#failed = { why: describeRollError(error), prefs, role, mode };
  }

  /** Rolls a new character and build (in Ironman, the next killer), and says what came of it. */
  reroll() {
    this.#helper.announcement = this.next();
  }

  /** As reroll, but hands back what to say: the new loadout, or why there isn't one. */
  next(): string {
    const helper = this.#helper;
    this.lastDrop = null;
    if (!helper.data) return "The game data isn't loaded yet, so there's nothing to roll from.";
    const { ironman } = helper;
    if (ironman?.complete) {
      return `Ironman is complete: you won with ${helper.ironmanOf}. End the streak to start again.`;
    }
    const rolled = ironman ? this.#rollIronman() : this.#roll(helper.streak.role);
    const { shown } = helper;
    return rolled && shown ? loadoutWords(shown) : (this.problem ?? "Couldn't roll a loadout.");
  }

  /**
   * Rolls when nothing is on show. Nobody asked for this one, so when it can't be done the page
   * says why (`problem`), but it isn't announced: this runs again with each look for new data.
   */
  first() {
    if (this.#helper.shown) return;
    const said = this.next();
    if (this.#helper.shown) this.#helper.announcement = said;
  }

  /**
   * Whether a slot can be re-rolled or banned from here: Ironman picks the killer itself, and
   * Adept's perks come with the character.
   */
  canChange(slot: Slot): boolean {
    const { shown, streak } = this.#helper;
    if (slot === "character") return streak.mode !== "ironman";
    return !(typeof slot === "number" && shown?.adept);
  }

  /** Rolls one slot again and keeps the rest. */
  rerollSlot(slot: Slot) {
    const helper = this.#helper;
    const current = this.#current();
    if (!helper.data || !current || !this.canChange(slot)) return;
    // The loadout keeps its challenge: one chosen on the website since then waits for the next.
    const settings = this.#settingsFor(current.role, current.challenge?.kind ?? "none");
    const result = rerollSlot(helper.data.index, settings, current, slot, newSeed());
    if (!result.ok) {
      this.#fail(result.error);
      return;
    }
    const before = nameIn(helper.shown, slot);
    this.#show(result.loadout, true);
    this.lastDrop = null;
    const now = nameIn(helper.shown, slot);
    helper.announcement =
      now === before
        ? `Nothing else can be rolled there, so it's still ${now}.`
        : `Rolled ${now} instead of ${before}.`;
  }

  /**
   * Bans what's in a slot (never rolled again, here or synced to the website), or skips it until
   * the helper closes, and rolls something else in its place.
   */
  dropFrom(slot: Slot, id: string, name: string, how: How) {
    if (!this.canChange(slot) || id === NO_ITEM) return;
    const { streak } = this.#helper;
    const was = this.#howOut(id);
    // It can be on show and banned already, as in a loadout from before the ban: it stays banned.
    const now = was === "ban" ? was : how;
    this.#keepOut(id, now);
    this.rerollSlot(slot);
    // The Bans panel says so, with an undo. Kept out so already, it was only rolled again.
    const to = this.#helper.streak.loadout;
    this.lastDrop = now === was ? null : { id, name, how, was, from: streak.loadout, to };
  }

  /** Takes back the last ban or skip, and brings its loadout back if nothing changed that since. */
  undoDrop() {
    const helper = this.#helper;
    if (!this.lastDrop) return;
    const { id, name, how, was, from, to } = this.lastDrop;
    this.lastDrop = null;
    this.#keepOut(id, was);
    const back = from !== to && helper.streak.loadout === to;
    if (back) {
      // As if it had never been re-rolled, for "no repeats" too.
      this.#tuned = this.#tuned.slice(1);
      helper.setStreak(setLoadout(helper.streak, from));
    }
    helper.announcement = `Took back the ${how}${back ? `, and ${name} is in your loadout again` : ""}.`;
  }

  /** Lifts a ban or skip from the list. */
  unban(id: string) {
    this.#keepOut(id, null);
    if (this.lastDrop?.id === id) this.lastDrop = null;
  }

  #howOut(id: string): How | null {
    if (this.#helper.prefs.banned.includes(id)) return "ban";
    return this.avoided.has(id) ? "skip" : null;
  }

  /** Bans `id`, skips it, or neither: never both, as a ban goes further. */
  #keepOut(id: string, how: How | null) {
    const helper = this.#helper;
    const { prefs } = helper;
    if (prefs.banned.includes(id) !== (how === "ban")) {
      const others = prefs.banned.filter((b) => b !== id);
      helper.setPrefs({ ...prefs, banned: how === "ban" ? [...others, id] : others });
    }
    if (this.avoided.has(id) !== (how === "skip")) {
      const next = new Set(this.avoided);
      if (how === "skip") next.add(id);
      else next.delete(id);
      this.avoided = next;
    }
  }

  /**
   * The roll settings for a side and challenge: the synced preferences, plus what's skipped, who
   * has no Adept to earn and what's recent. When too little else is left those give way, from the
   * last.
   */
  #settingsFor(role: RoleChoice, challenge = this.#helper.prefs.challenge): RollSettings {
    const { prefs, steam, streak } = this.#helper;
    const idsOf = (codes: (string | null)[]) =>
      prefs.noRepeats ? recentIds(codes.map((c) => (c ? decodeLoadout(c) : null))) : [];
    return rollSettingsFrom({ ...prefs, challenge }, role, [
      this.avoided,
      ...(challenge === "adept" ? steam.skipped : []),
      ...idsOf([streak.loadout, ...this.#recent]),
      ...idsOf(this.#tuned),
    ]);
  }

  #roll(role: RoleChoice, locks: Locks = {}): boolean {
    const { data } = this.#helper;
    if (!data) return false;
    const result = roll(data.index, this.#settingsFor(role), newSeed(), locks);
    if (!result.ok) {
      this.#fail(result.error);
      return false;
    }
    this.#show(result.loadout);
    return true;
  }

  /**
   * Ironman: a killer not yet won with in this streak; while there's a choice, not the one on
   * show, nor one skipped for now.
   */
  #rollIronman(): boolean {
    const { killers, shown, streak } = this.#helper;
    const left = ironmanLeft(streak, killers);
    if (left.length === 0) {
      this.#fail({ code: "no-characters", role: "killer" });
      return false;
    }
    const current = shown?.character.id;
    const others = left.length > 1 ? left.filter((id) => id !== current) : left;
    const wanted = others.filter((id) => !this.avoided.has(id));
    const pool = wanted.length > 0 ? wanted : others;
    return this.#roll("killer", { characterId: pool[newSeed() % pool.length] });
  }

  /**
   * Shows a new loadout, remembering the one it replaces for "no repeats". One `tuned` with a single
   * re-roll is still the same roll, so it doesn't push out the ones before.
   */
  #show(loadout: Loadout, tuned = false) {
    const { streak } = this.#helper;
    const after = (codes: string[]) =>
      streak.loadout ? [streak.loadout, ...codes].slice(0, REPEAT_WINDOW) : codes;
    if (tuned) this.#tuned = after(this.#tuned);
    else {
      this.#recent = after(this.#recent);
      this.#tuned = [];
    }
    this.#failed = null;
    this.#helper.setStreak(setLoadout(streak, encodeLoadout(loadout)));
  }

  /** The loadout on show, as the engine has it: every slot locked to what's there. */
  #current(): Loadout | null {
    const { data, prefs, streak } = this.#helper;
    const locks = streak.loadout ? decodeLoadout(streak.loadout) : null;
    if (!data || !locks) return null;
    const result = roll(data.index, rollSettingsFrom(prefs, "any"), 0, locks);
    return result.ok ? result.loadout : null;
  }
}
