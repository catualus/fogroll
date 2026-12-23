/**
 * The helper's state and actions, run by the main window. The overlay only draws what this
 * sends it, so there's one source of truth, saved to disk after every change.
 */
import {
  addonSlot,
  challengeLabel,
  DEFAULT_PREFS,
  decodeLoadout,
  describeRollError,
  encodeLoadout,
  newSeed,
  NO_ITEM,
  parsePrefs,
  recentIds,
  REPEAT_WINDOW,
  rerollSlot,
  roll,
  rollSettingsFrom,
  serializePrefs,
  type Loadout,
  type Locks,
  type RoleChoice,
  type RollPrefs,
  type RollSettings,
  type Slot,
} from "@fogroll/engine";
import type { Character, Perk, Rarity, Role } from "@fogroll/schema";
import {
  characterOf,
  correctMatch,
  initialState,
  ironmanLeft,
  judge,
  MAX_HOOKS,
  parseState,
  readsState,
  record,
  recentMatches,
  removeMatch,
  reset,
  serializeState,
  setLoadout,
  setMode,
  setRole,
  setRules,
  summarize,
  toggleGates,
  toggleHatch,
  undo,
  voidMatch,
  type Entry,
  type MatchDetails,
  type MatchEntry,
  type Mode,
  type Result,
  type Rules,
  type StreakState,
} from "@fogroll/streak";
import {
  droppedEntries,
  olderThan,
  parseHistory,
  serializeHistory,
  withHistory,
} from "@fogroll/streak/history";
import {
  earlyPresses,
  gameStatus,
  hotkeyStatus,
  pauseHotkeys,
  resetHotkeys,
  resumeHotkeys,
  setHotkey,
  loadText,
  onGame,
  onHotkey,
  onScoreboard,
  onWatch,
  openScoreboards,
  placeOverlay,
  saveScoreboard,
  saveText,
  setOverlayVisible,
  setWatching,
  steamAchievements,
  streakCopies,
  watchedPicture,
  watchStatus,
  type Corner,
  type GameStatus,
  type HotkeyAction,
  type HotkeyStatus,
  type SeenScoreboard,
  type WatchStatus,
} from "./bridge.ts";
import { isSecret, type RemotePad } from "@fogroll/remote";
import { dayName, readChecked, versioned, withRetries } from "./recover.ts";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { asTicked, boardTime, describeFates, Fates } from "./fates.svelte.ts";
import {
  noteBoard,
  offerFor,
  offerWords,
  type Implied,
  type Offer,
  type SeenMatch,
} from "./offer.ts";
import { Phone } from "./phone.svelte.ts";
import { HelperSync } from "./sync.svelte.ts";
import { iconUrl, loadCachedData, loadGameData, type GameData } from "./data.ts";
import { formatKeys } from "./keys.ts";
import { askFor, missedBy, ruleLabel } from "./labels.ts";
import { parseAchievements, readSteamStats, type SteamAchievements } from "./steam-profile.ts";
import type { OverlayView } from "./view.ts";

export interface OverlaySettings {
  enabled: boolean;
  /** Show only while the game is running. */
  autoHide: boolean;
  corner: Corner;
  scale: number;
  opacity: number;
}

/** Phone control: whether it's on, and the pairing secret phones were given (see phone.svelte.ts). */
export interface PhoneSettings {
  enabled: boolean;
  secret: string | null;
}

interface SettingsV1 {
  version: 1;
  overlay: OverlaySettings;
  /** Added with phone control; missing in older files. */
  phone?: PhoneSettings;
  /** Added with sync: the roll preferences last synced from the website (serializePrefs). */
  prefs?: string;
  /** Added with the first-run guide: true once it's been put away. */
  welcomed?: boolean;
  /** Added with Steam achievements; missing until a profile is read. */
  steam?: SteamSaved;
  /** Added with the scoreboard watcher; missing (off) until it's turned on. */
  watch?: WatchSettings;
}

/** The scoreboard watcher (watcher.rs): off unless the player turns it on. */
export interface WatchSettings {
  /** Looks for the end scoreboard by itself, and offers the result it shows. */
  on: boolean;
  /** Keeps a picture of each scoreboard seen, names hidden: the newest 10. */
  keep: boolean;
}

const WATCH_OFF: WatchSettings = { on: false, keep: false };

function parseWatch(raw: string | null): WatchSettings {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<SettingsV1> | null;
    const w = v?.version === 1 ? v.watch : undefined;
    return { on: w?.on === true, keep: w?.keep === true };
  } catch {
    return WATCH_OFF;
  }
}

/** The Steam profile whose achievements were read (steam-profile.ts), and what they said. */
export interface SteamSaved {
  /** As the player typed it: a profile link, SteamID64 or custom name. */
  profile: string;
  achievements: SteamAchievements;
  /** When it was read, in ms. */
  checkedAt: number;
  /** In the Adept challenge, leave out characters whose Adept is earned while others remain. */
  skipAdepts: boolean;
}

function parseSteam(raw: string | null): SteamSaved | null {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<SettingsV1> | null;
    const s = v?.version === 1 ? (v.steam as Partial<SteamSaved> | undefined) : undefined;
    const achievements = parseAchievements(s?.achievements);
    if (typeof s?.profile !== "string" || !achievements || typeof s.checkedAt !== "number") {
      return null;
    }
    return {
      profile: s.profile,
      achievements,
      checkedAt: s.checkedAt,
      skipAdepts: s.skipAdepts !== false,
    };
  } catch {
    return null;
  }
}

/**
 * A name for a scoreboard the watcher saw: never a file, but it carries the time as a saved
 * picture's name does, which says whether its result is still to enter (boardTime).
 */
function seenName(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `seen-${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}

/** How long the overlay says what the scoreboard watcher saw (ms). */
const SEEN_NOTICE = 10_000;

/** How old a Steam read may get before starting the helper reads it again. */
const STEAM_STALE = 6 * 60 * 60 * 1000;
/** How often a running helper looks for new data and flags on the site (ms). */
const DATA_RECHECK = 3 * 60 * 60 * 1000;

function parseWelcomed(raw: string | null): boolean {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<SettingsV1> | null;
    return v?.version === 1 && v.welcomed === true;
  } catch {
    return false;
  }
}

function parseSavedPrefs(raw: string | null): RollPrefs {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<SettingsV1> | null;
    return parsePrefs(v?.version === 1 && typeof v.prefs === "string" ? v.prefs : null);
  } catch {
    return parsePrefs(null);
  }
}

function parsePhoneSettings(raw: string | null): PhoneSettings {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<SettingsV1> | null;
    const p = v?.version === 1 ? v.phone : undefined;
    return {
      enabled: p?.enabled === true,
      secret: isSecret(p?.secret) ? p.secret : null,
    };
  } catch {
    return { enabled: false, secret: null };
  }
}

const DEFAULT_OVERLAY: OverlaySettings = {
  enabled: true,
  autoHide: true,
  corner: "top-right",
  scale: 1,
  opacity: 0.92,
};

const CORNERS: readonly Corner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

function parseSettings(raw: string | null): OverlaySettings {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<SettingsV1> | null;
    const o = (v?.version === 1 ? v.overlay : undefined) ?? DEFAULT_OVERLAY;
    const num = (x: unknown, lo: number, hi: number, fallback: number) =>
      typeof x === "number" && x >= lo && x <= hi ? x : fallback;
    return {
      enabled: typeof o.enabled === "boolean" ? o.enabled : DEFAULT_OVERLAY.enabled,
      autoHide: typeof o.autoHide === "boolean" ? o.autoHide : DEFAULT_OVERLAY.autoHide,
      corner: CORNERS.includes(o.corner) ? o.corner : DEFAULT_OVERLAY.corner,
      scale: num(o.scale, 0.75, 1.5, DEFAULT_OVERLAY.scale),
      opacity: num(o.opacity, 0.4, 1, DEFAULT_OVERLAY.opacity),
    };
  } catch {
    return DEFAULT_OVERLAY;
  }
}

/** The loadout a link code names, looked up in the data; parts the data lacks are left out. */
export interface ShownLoadout {
  character: Character;
  perks: Perk[];
  /** Each shown perk's slot in the loadout (a challenge can leave slots empty). */
  perkSlots: number[];
  /** What the challenge came to, e.g. "Themed: Tracking"; null without one. */
  challenge: string | null;
  /** Whether the label adds anything to a spoken loadout: a perk count doesn't. */
  sayChallenge: boolean;
  /** Item or power, add-ons and offering, as name, icon and bloodweb rarity. */
  extras: {
    label: string;
    name: string;
    icon: string | null;
    rarity: Rarity;
    /** Null for what can't be re-rolled or banned on its own: a killer's power. */
    slot: Slot | null;
    /** What's in the slot; null for the power or no item. */
    id: string | null;
  }[];
}

export { askFor, detailLabel, missedBy, ruleLabel, type Ask } from "./labels.ts";

const RESULT_WORD: Record<Result, string> = {
  win: "Win",
  loss: "Loss",
  draw: "Draw",
  void: "Void",
};

export class Helper {
  streak = $state.raw<StreakState>(initialState());
  overlay = $state.raw<OverlaySettings>(DEFAULT_OVERLAY);
  /** How much of its screen's width the overlay takes, for the preview; null while unknown. */
  overlayShare = $state<number | null>(null);
  phoneSettings = $state.raw<PhoneSettings>({ enabled: false, secret: null });
  /** The scoreboard watcher's settings: off until the player turns it on. */
  watch = $state.raw<WatchSettings>(WATCH_OFF);
  /** The connection to paired phones, through the relay. */
  phone = new Phone(this);
  /**
   * Owned characters, perk pool and filters. Set on the website and synced here (the helper has
   * no roster of its own to edit); the defaults roll from everything.
   */
  prefs = $state.raw<RollPrefs>(DEFAULT_PREFS);
  /** Ids skipped for now: left out while there's anything else, until the helper closes. */
  avoided = $state.raw<ReadonlySet<string>>(new Set());
  /** Achievements from the player's public Steam profile; null until they give one. */
  steam = $state.raw<SteamSaved | null>(null);
  /** True while Steam is being asked. */
  steamBusy = $state(false);
  /** What was just banned or skipped from a slot, to offer an undo. */
  lastDrop = $state<{ id: string; name: string; how: "ban" | "skip" } | null>(null);
  /** The loadouts shown before this one this session, newest first, for "no repeats". */
  #recent: string[] = [];
  /** Sync with the website and other PCs (see sync.svelte.ts). */
  sync = new HelperSync(this);
  /** Each survivor's fate, read from saved scoreboards and learned from the player. */
  fates = new Fates((board) => {
    const { rules, loadout } = this.streak;
    this.#clock = Date.now();
    const at = boardTime(board.name) ?? this.#clock;
    this.#matches = noteBoard(this.#matches, board, { side: this.side, rules, loadout }, at);
  });
  data = $state.raw<GameData | null>(null);
  dataError = $state<string | null>(null);
  game = $state.raw<GameStatus>({
    running: false,
    store: null,
    fullscreenMode: null,
    inFront: false,
  });
  hotkeys = $state.raw<HotkeyStatus[]>([]);
  /** Why the last roll failed, if it did. */
  problem = $state<string | null>(null);
  #announcement = $state("");
  /** Goes up with every announcement, so saying the same thing twice still reads out twice. */
  announced = $state(0);
  /** Read out by screen readers after each action, and shown under the result buttons. */
  get announcement() {
    return this.#announcement;
  }
  set announcement(text: string) {
    this.#announcement = text;
    this.announced++;
  }
  #lastResult = $state.raw<OverlayView["last"]>(null);
  #resultCount = 0;
  /**
   * Hooks counted in the match being played, by hotkey or phone. Kept with a killer result
   * and set back to 0 after any result; not saved, as it only lasts one match.
   */
  hooks = $state(0);

  /** Every match the streak's log has let go of on this PC, oldest first. */
  #history = $state.raw<readonly Entry[]>([]);
  /** The saved history was read, so saving over it loses nothing. */
  #historyRead = false;
  /** Those from before what the log holds now: for the counts and the match list. */
  older = $derived(olderThan(this.streak, this.#history));

  summary = $derived(summarize(this.streak, this.older));
  recent = $derived(recentMatches(this.streak, 10));

  shown = $derived.by((): ShownLoadout | null => this.#lookUp(this.streak.loadout));

  /** The side being played: the loadout's, or the chosen role. */
  side = $derived.by((): Role | null => {
    const role = this.shown?.character.role ?? this.streak.role;
    return role === "any" ? null : role;
  });

  ask = $derived(askFor(this.streak.rules, this.side));

  /** The last few matches whose scoreboards were read, the one on the Scoreboard page first. */
  #matches = $state.raw<readonly SeenMatch[]>([]);
  /** The time, to the minute: an offer runs out even when nothing else changes. */
  #clock = $state(Date.now());

  /** What the last scoreboard read comes to (offer.ts); null when there's nothing to do. */
  offer = $derived.by((): Offer | null => {
    const board = this.fates.board;
    if (!board?.scoreboard) return null;
    return offerFor(this.#matches[0], board.rows, this.streak, this.side, this.#clock);
  });

  /** When the last scoreboard was first seen (ms). */
  seenAt = $derived(this.#matches[0]?.at ?? null);

  /** Enters the result the scoreboard shows. */
  enterImplied() {
    if (this.offer?.kind === "enter") this.#enterSeen(this.offer);
  }

  /** Enters a result read from the last scoreboard, for the loadout that match was played with. */
  #enterSeen({ details, action, label }: Implied) {
    this.#record(details, this.#matches[0]?.loadout ?? null, action ?? label);
  }

  /** The result the last scoreboard shows if these survivors (row numbers) escaped, or null. */
  impliedBy(escaped: readonly number[]): Implied | null {
    if (this.offer?.kind !== "unnamed") return null;
    const rows = asTicked(this.fates.board?.rows ?? [], escaped);
    const offer = offerFor(this.#matches[0], rows, this.streak, this.side, this.#clock);
    return offer?.kind === "enter" ? offer : null;
  }

  /**
   * The player said which survivors (row numbers) escaped on the last scoreboard: enters the
   * result that gives, unless it's `entered` already, and learns the icons for next time.
   */
  async answerFates(escaped: readonly number[], entered: boolean) {
    const implied = this.impliedBy(escaped);
    if (implied && !entered) this.#enterSeen(implied);
    const said = entered || !implied ? "" : `${this.announcement} `;
    try {
      const learned = await this.fates.learnEscapes(escaped);
      if (!learned) {
        this.announcement = `${said}Two of those icons look the same but were ticked differently, so the helper will ask again.`;
      } else if (!said) {
        this.announcement = "Learned those icons. The helper reads them from now on.";
      }
    } catch (error) {
      this.announcement = `${said}Couldn't save what those icons mean. ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  /** Stops offering the last scoreboard's result. */
  declineImplied() {
    this.#matches = this.#matches.map((m, i) => (i === 0 ? { ...m, declined: true } : m));
  }

  /** Every killer the randomizer can roll. */
  #allKillers = $derived(this.data?.index.characters.killer.map((c) => c.id) ?? []);

  /**
   * The killers you own (ticked on the website and synced here), or every killer when you haven't
   * said which you own, or own none the randomizer can roll.
   */
  #ownedKillers = $derived.by(() => {
    const owned = this.prefs.owned;
    if (owned === null) return this.#allKillers;
    const mine = new Set(owned);
    const yours = this.#allKillers.filter((id) => mine.has(id));
    return yours.length > 0 ? yours : this.#allKillers;
  });

  /** The killers Ironman goes through: the ones you own, without those you banned. */
  killers = $derived(this.#ownedKillers.filter((id) => !this.prefs.banned.includes(id)));

  /** Which killers those are, to say after "win with": "every killer you own". */
  ironmanOf = $derived.by(() => {
    const owned = this.#ownedKillers.length < this.#allKillers.length;
    const banned = this.killers.length < this.#ownedKillers.length;
    if (owned) return `every killer you own${banned ? " and haven't banned" : ""}`;
    return `every killer${banned ? " you haven't banned" : ""}`;
  });

  ironman = $derived.by(() => {
    if (this.streak.mode !== "ironman") return null;
    const total = this.killers.length;
    const left = ironmanLeft(this.streak, this.killers).length;
    return { beaten: total - left, total, complete: total > 0 && left === 0 };
  });

  view = $derived.by((): OverlayView => {
    const shown = this.shown;
    const icons = this.data?.icons;
    const lives = this.streak.rules?.lives ?? 0;
    return {
      current: this.summary.current,
      best: this.summary.best,
      mode: this.streak.mode,
      rule: ruleLabel(this.streak.rules, this.side),
      lives: lives > 0 ? { left: this.summary.livesLeft, max: lives } : null,
      hooks: this.hooksNeeded ? { count: this.hooks, need: this.hooksNeeded } : null,
      ironman: this.ironman ? { beaten: this.ironman.beaten, total: this.ironman.total } : null,
      character: shown
        ? {
            name: shown.character.name,
            role: shown.character.role,
            portrait: iconUrl(icons?.characters[shown.character.id]),
          }
        : null,
      perks: (shown?.perks ?? []).map((perk) => ({
        name: perk.name,
        icon: iconUrl(icons?.perks[perk.id]),
      })),
      challenge: shown?.challenge ?? null,
      recent: recentMatches(this.streak, 6).map((m) => m.result),
      last: this.#lastResult,
      notice: this.notice,
      opacity: this.overlay.opacity,
      scale: this.overlay.scale,
      corner: this.overlay.corner,
    };
  });

  /** Whether the hatch can change a result under these rules. */
  hatchMatters = $derived.by(() => {
    const rules = this.streak.rules;
    const side = this.side;
    return (
      !!rules &&
      ((side === "killer" && rules.killer.hatch === "kill") ||
        (side === "survivor" && rules.survivor.need !== "team" && !rules.survivor.hatchCounts))
    );
  });

  /** Hooks the rules need on top of the kills, when playing killer; 0 when they need none. */
  hooksNeeded = $derived(this.side === "killer" ? (this.streak.rules?.killer.minHooks ?? 0) : 0);

  /** Whether the exit gates being opened can change a result under these rules. */
  gatesMatter = $derived(this.side === "killer" && !!this.streak.rules?.killer.noGates);

  /** The result buttons, as a phone draws them. */
  pad = $derived.by((): RemotePad => {
    const rules = this.streak.rules;
    const side = this.side;
    const counts: Result[] = [0, 1, 2, 3, 4].map((n) => {
      const details: MatchDetails | null =
        side === "killer"
          ? { side, kills: n, hooks: this.hooks }
          : side === "survivor"
            ? { side, escapes: n }
            : null;
      return (details && judge(rules, details)) ?? "loss";
    });
    return {
      ask: this.ask,
      counts,
      hatch: this.hatchMatters,
      overlay: this.overlay.enabled,
      hooks: this.hooksNeeded ? { count: this.hooks, need: this.hooksNeeded } : null,
      gates: this.gatesMatter,
    };
  });

  /** True for a few seconds after "Show it for 10 seconds", to check the card on screen. */
  peeking = $state(false);
  #peekTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Whether the overlay window should be showing now. With "Only over the game", that's while
   * the game's window is the one in front: switching to Discord or a browser hides it.
   */
  overlayShowing = $derived(
    this.peeking ||
      (this.overlay.enabled &&
        (!this.overlay.autoHide || (this.game.running && this.game.inFront))),
  );

  /** Shows the card on screen for ten seconds, game or not, to check its size and place. */
  peek() {
    clearTimeout(this.#peekTimer);
    this.peeking = true;
    this.#peekTimer = setTimeout(() => (this.peeking = false), 10_000);
  }

  /** A short line the overlay shows in place of the results after a hotkey; null otherwise. */
  notice = $state.raw<{ text: string; id: number } | null>(null);
  #noticeTimer: ReturnType<typeof setTimeout> | undefined;
  #notices = 0;

  /**
   * Shows `text` on the overlay for a few seconds (`ms`): what a hotkey did, read without
   * alt-tab.
   */
  #flash(text: string, ms = 3000) {
    if (!text) return;
    clearTimeout(this.#noticeTimer);
    const id = ++this.#notices;
    this.notice = { text, id };
    this.#noticeTimer = setTimeout(() => {
      if (this.notice?.id === id) this.notice = null;
    }, ms);
  }

  async start() {
    // The game is listened for first, so it starting while the rest loads isn't missed (the
    // Rust side only says when it changes). Hotkeys wait for the streak, which they change.
    let heard = false;
    this.#listeners.push(
      await onGame((status) => {
        heard = true;
        this.game = status;
      }),
    );
    // A file that can't be read at all (not damaged: the disk or a lock said no) is tried a few
    // times, then starting stops with nothing saved: a save would write over the real streak.
    const history = this.#readHistory();
    const [streak, savedSettings, game, hotkeys] = await Promise.all([
      withRetries(() => loadText("streak.json")),
      withRetries(() => loadText("settings.json")),
      gameStatus(),
      // Not just the status: this also undoes a pause a reloaded window left behind.
      resumeHotkeys(),
    ]);
    const checkedSettings = await readChecked("settings.json", savedSettings, {
      valid: versioned(1),
      what: "settings",
      otherwise: "so the overlay, phone control and roll settings are back to their defaults",
    });
    this.tell(checkedSettings.note);
    const settings = checkedSettings.text;
    const overlay = parseSettings(settings);
    // Placed before the settings are in, as they decide whether the card shows: it never
    // shows for a moment in the wrong corner.
    await this.#placeOverlay(overlay);
    this.streak = await this.#readStreak(streak);
    await history;
    // From here on, what's in memory came from the saved files, so saving it is safe.
    this.loaded = true;
    this.overlay = overlay;
    this.phoneSettings = parsePhoneSettings(settings);
    this.prefs = parseSavedPrefs(settings);
    this.steam = parseSteam(settings);
    this.watch = parseWatch(settings);
    // Someone updating with results already entered knows their way around.
    this.welcomed = parseWelcomed(settings) || this.streak.log.length > 0;
    if (!this.#stopped) void this.sync.start();
    if (!heard) this.game = game;
    this.hotkeys = hotkeys;
    void this.fates.load().then((note) => this.tell(note));
    // Hotkeys are acted on once the loadout is there, as its side says what a count means.
    let ready = false;
    const meanwhile: { action: HotkeyAction; at: number }[] = [];
    this.#listeners.push(
      await onHotkey((action) => {
        if (ready) this.#onHotkey(action);
        else meanwhile.push({ action, at: performance.now() });
      }),
    );
    this.#listeners.push(await onScoreboard((seen) => void this.#onSeen(seen)));
    this.#listeners.push(await onWatch((status) => this.#onWatch(status)));
    // Changes only are sent: a window opened again asks how things stand.
    void watchStatus().then(
      (status) => this.#onWatch(status),
      () => {},
    );
    if (this.#stopped) this.stop();
    await this.#useSavedData();
    const live = this.reloadData();
    // Only the very first start has no saved data; nobody waits long for the site's.
    if (!this.data) await Promise.race([live, new Promise((done) => setTimeout(done, 3000))]);
    if (!this.#stopped) {
      // First what was pressed while starting, then any press since that was asked for.
      const early = await earlyPresses().catch(() => []);
      for (const { action, ago } of early) this.#onHotkey(action, ago);
      for (const { action, at } of meanwhile) this.#onHotkey(action, performance.now() - at);
      ready = true;
      if (this.phoneSettings.enabled) void this.phone.connect();
    }
    await live;
    if (!this.#stopped) {
      const ticking = setInterval(() => (this.#clock = Date.now()), 60_000);
      this.#listeners.push(() => clearInterval(ticking));
    }
    // A helper left running for days still hears of new data and of a pause the site asks for.
    // Cheap: only the small pointer file is fetched unless the data changed.
    if (!this.#stopped) {
      const looking = setInterval(() => void this.reloadData(), DATA_RECHECK);
      this.#listeners.push(() => clearInterval(looking));
    }
    // New Adepts since last time; quietly, keeping the last read if Steam doesn't answer.
    if (this.steam && Date.now() - this.steam.checkedAt > STEAM_STALE && !this.#stopped) {
      void this.readSteam(this.steam.profile);
    }
    this.#started = true;
    if (this.#startNotes.length) this.announcement = this.#startNotes.join(" ");
    this.#startNotes = [];
  }

  /**
   * The saved streak. A file that can't be read (a crash or power cut mid-save, or a bad edit) is
   * never saved over: it's renamed aside, and the copy from before the last save is used if
   * that one reads.
   */
  async #readStreak(text: string | null): Promise<StreakState> {
    const checked = await readChecked("streak.json", text, {
      valid: readsState,
      what: "streak",
      otherwise: "so it starts again",
      older: streakCopies,
    });
    // With neither the file nor its backup readable, sync mustn't send the empty or older streak
    // over the good copy other devices hold: it treats this one as new, and asks.
    if (checked.older || (checked.note && checked.text === null)) this.streakLost = true;
    this.tell(checked.note);
    return parseState(checked.text);
  }

  /**
   * The matches the streak's log no longer holds (packages/streak/src/history.ts). Only stats and
   * the match list use them, so a file that can't be read holds nothing up; it's just not saved.
   */
  async #readHistory() {
    try {
      const checked = await readChecked(
        "history.json",
        await withRetries(() => loadText("history.json")),
        {
          valid: versioned(1),
          what: "list of older matches",
          otherwise: "so the stats count from the matches the streak still holds",
        },
      );
      this.tell(checked.note);
      this.#history = parseHistory(checked.text);
      this.#historyRead = true;
    } catch (error) {
      this.tell(`Your older matches couldn't be read (${String(error)}), so the stats miss them.`);
    }
  }

  /**
   * True once the saved streak and settings are read. Until then nothing is saved: a result
   * entered before (or after a start that failed to read them) would write over the real files.
   */
  loaded = $state(false);

  /** True when the saved streak and its backup were both unreadable this start. */
  streakLost = false;

  /**
   * Tells the player about a problem with their saved files. During start, it's said once
   * starting is done, after the first roll's own announcement.
   */
  tell(note: string | null) {
    if (!note) return;
    if (this.#started) this.announcement = note;
    else this.#startNotes.push(note);
  }

  #startNotes: string[] = [];
  #started = false;

  /** Lets go of the hotkeys while the window listens for new keys. */
  async pauseHotkeys() {
    await pauseHotkeys();
  }

  async resumeHotkeys() {
    this.hotkeys = await resumeHotkeys();
  }

  /** Sets an action's keys (null turns it off); returns why not, if they can't be used. */
  async setHotkey(action: HotkeyAction, keys: string | null): Promise<string | null> {
    try {
      this.hotkeys = await setHotkey(action, keys);
      return null;
    } catch (error) {
      this.hotkeys = await hotkeyStatus();
      return String(error);
    }
  }

  async resetHotkeys(): Promise<string | null> {
    try {
      this.hotkeys = await resetHotkeys();
      return null;
    } catch (error) {
      this.hotkeys = await hotkeyStatus();
      return String(error);
    }
  }

  #listeners: UnlistenFn[] = [];
  #stopped = false;

  /**
   * Stops listening for hotkeys and game changes. Without this, remounting the window (as hot
   * reload does) would leave the old helper answering hotkeys too, each saving over the other.
   */
  stop() {
    this.#stopped = true;
    for (const unlisten of this.#listeners.splice(0)) unlisten();
    this.phone.close();
    this.sync.stop();
  }

  /** When the Run page's shrine card last looked for a new week's shrine (ms). */
  shrineCheckedAt = 0;

  /**
   * Loads the game data. At start the saved copy is used straight away, so a slow or missing
   * connection never holds up the loadout; the site's copy replaces it when it arrives.
   */
  async reloadData() {
    this.dataError = null;
    await this.#useSavedData();
    try {
      this.data = await loadGameData(this.data);
      this.#rollFirst();
    } catch (error) {
      // With a saved copy showing, being offline is fine; it's only said without one.
      if (!this.data) this.dataError = error instanceof Error ? error.message : String(error);
    }
  }

  /** Uses the saved copy of the game data, when there's one and nothing loaded yet. */
  async #useSavedData() {
    if (this.data) return;
    const saved = await loadCachedData().catch(() => null);
    if (!saved || this.data) return;
    this.data = saved;
    this.#rollFirst();
  }

  /**
   * Rolls when nothing is on show. Nobody asked for this one, so when it can't be done the page
   * says why (`problem`), but it isn't announced: this runs again with each look for new data.
   */
  #rollFirst() {
    if (this.shown) return;
    const said = this.#rollNext();
    if (this.shown) this.announcement = said;
  }

  #lookUp(code: string | null): ShownLoadout | null {
    const data = this.data;
    const locks = code ? decodeLoadout(code) : null;
    if (!data || !locks?.characterId) return null;
    const { snapshot } = data.index;
    const character = snapshot.characters[locks.characterId];
    if (!character) return null;
    const perks: Perk[] = [];
    const perkSlots: number[] = [];
    (locks.perkIds ?? []).forEach((id, slot) => {
      const perk = id ? snapshot.perks[id] : undefined;
      if (perk) {
        perks.push(perk);
        perkSlots.push(slot);
      }
    });
    const extras: ShownLoadout["extras"] = [];
    if (character.role === "killer") {
      const power = character.powerId ? snapshot.powers[character.powerId] : undefined;
      if (power) {
        extras.push({
          label: "Power",
          name: power.name,
          icon: iconUrl(data.icons.powers[power.id]),
          rarity: "none",
          slot: null,
          id: null,
        });
      }
    } else {
      const item = locks.itemId ? snapshot.items[locks.itemId] : undefined;
      extras.push(
        item
          ? {
              label: "Item",
              name: item.name,
              icon: iconUrl(data.icons.items[item.id]),
              rarity: item.rarity,
              slot: "item",
              id: item.id,
            }
          : { label: "Item", name: "No item", icon: null, rarity: "none", slot: "item", id: null },
      );
    }
    (locks.addonIds ?? []).forEach((id, i) => {
      const addon = id ? snapshot.addons[id] : undefined;
      if (addon) {
        extras.push({
          label: "Add-on",
          name: addon.name,
          icon: iconUrl(data.icons.addons[addon.id]),
          rarity: addon.rarity,
          slot: addonSlot(i),
          id: addon.id,
        });
      }
    });
    const offering = locks.offeringId ? snapshot.offerings[locks.offeringId] : undefined;
    if (offering) {
      extras.push({
        label: "Offering",
        name: offering.name,
        icon: iconUrl(data.icons.offerings[offering.id]),
        rarity: offering.rarity,
        slot: "offering",
        id: offering.id,
      });
    }
    const challenge = locks.challenge ? challengeLabel(locks.challenge) : null;
    const sayChallenge = !!locks.challenge && locks.challenge.kind !== "fewer";
    return { character, perks, perkSlots, challenge, sayChallenge, extras };
  }

  /** The character a loadout code was rolled with, for the results list. */
  characterName(code: string | null): string {
    const id = code ? decodeLoadout(code)?.characterId : null;
    return (id && this.data?.index.snapshot.characters[id]?.name) || "";
  }

  #setStreak(next: StreakState) {
    if (next === this.streak) return;
    this.#keepOlder(droppedEntries(this.streak, next));
    this.streak = next;
    // Any other change makes an earlier fix's "before" out of date.
    this.fixedFrom = null;
    // A result also rolls the next loadout, a second change: both go to disk as one write.
    if (!this.#streakDue) {
      this.#streakDue = true;
      queueMicrotask(() => {
        this.#streakDue = false;
        this.#saveStreak(this.streak, true);
      });
    }
    this.sync.soon();
  }

  #streakDue = false;

  /** Saves the matches the streak's log let go of; each save holds all of them, so none is retried. */
  #keepOlder(entries: readonly Entry[]) {
    if (entries.length === 0 || !this.loaded) return;
    this.#history = withHistory(this.#history, entries);
    if (!this.#historyRead) return;
    saveText("history.json", serializeHistory(this.#history)).catch((error: unknown) => {
      this.announcement = `Couldn't save your older matches (${String(error)}). The next result saves them again.`;
    });
  }

  /** Saves the streak; a failed save is said, and tried once more a few seconds later. */
  #saveStreak(state: StreakState, retry: boolean) {
    if (!this.loaded) return;
    saveText("streak.json", serializeState(state)).catch((error: unknown) => {
      // A newer streak has its own save coming.
      if (this.streak !== state) return;
      if (retry) {
        setTimeout(() => {
          if (this.streak === state) this.#saveStreak(state, false);
        }, 5000);
        return;
      }
      this.announcement = `Couldn't save the streak (${String(error)}). It's still here, and the next result saves it again.`;
    });
  }

  /** Puts a synced streak in place of this PC's. */
  replaceStreak(next: StreakState) {
    this.#setStreak(next);
    this.announcement = "Your streak was updated from another device.";
  }

  /** Puts synced roll preferences in place. */
  setPrefs(next: RollPrefs) {
    this.prefs = next;
    this.#saveSettings();
  }

  /** The last settings write; each waits for the one before, so a slider's writes land in order. */
  #settingsSaved: Promise<unknown> = Promise.resolve();

  #setOverlay(next: OverlaySettings) {
    this.overlay = next;
    this.#saveSettings();
  }

  /** Saves phone control's settings; phone.svelte.ts connects or disconnects to match. */
  setPhoneSettings(next: PhoneSettings) {
    this.phoneSettings = next;
    this.#saveSettings();
  }

  /** False until the first-run guide is put away; true until the settings are read. */
  welcomed = $state(true);

  /** Puts the first-run guide away for good. */
  dismissWelcome() {
    this.welcomed = true;
    this.#saveSettings();
  }

  #saveSettings() {
    if (!this.loaded) return;
    const text = JSON.stringify({
      version: 1,
      overlay: this.overlay,
      phone: this.phoneSettings,
      prefs: serializePrefs(this.prefs),
      ...(this.welcomed ? { welcomed: true } : {}),
      ...(this.steam ? { steam: this.steam } : {}),
      ...(this.watch.on || this.watch.keep ? { watch: this.watch } : {}),
    } satisfies SettingsV1);
    this.#settingsSaved = this.#settingsSaved
      .catch(() => {})
      .then(() => saveText("settings.json", text));
  }

  /**
   * Reads a Steam profile's achievements (steam-profile.ts) and keeps them. Says what went wrong,
   * or null when it worked; a failed read keeps the last one.
   */
  async readSteam(profile: string): Promise<string | null> {
    const characters = this.data ? Object.values(this.data.index.snapshot.characters) : null;
    if (!characters) return "The game data isn't loaded yet. Try again in a moment.";
    this.steamBusy = true;
    try {
      const read = readSteamStats(await steamAchievements(profile), characters);
      if (!read.ok) return read.message;
      this.steam = {
        profile: profile.trim(),
        achievements: read.achievements,
        checkedAt: Date.now(),
        skipAdepts: this.steam?.skipAdepts ?? true,
      };
      this.#saveSettings();
      return null;
    } catch (e) {
      return typeof e === "string" ? e : "Couldn't reach Steam. Try again later.";
    } finally {
      this.steamBusy = false;
    }
  }

  setSkipAdepts(on: boolean) {
    if (!this.steam) return;
    this.steam = { ...this.steam, skipAdepts: on };
    this.#saveSettings();
  }

  /** Forgets the Steam profile and what it said. */
  forgetSteam() {
    this.steam = null;
    this.#saveSettings();
  }

  /** The roll settings for a side: the synced preferences, plus what's skipped or recent. */
  #settingsFor(role: RoleChoice): RollSettings {
    const recent = this.prefs.noRepeats
      ? recentIds([this.streak.loadout, ...this.#recent].map((c) => (c ? decodeLoadout(c) : null)))
      : new Set<string>();
    // Earned Adepts give way like anything avoided: when everyone's is earned, anyone rolls.
    const adepts =
      this.prefs.challenge === "adept" && this.steam?.skipAdepts
        ? this.steam.achievements.adepts
        : [];
    return rollSettingsFrom(this.prefs, role, new Set([...this.avoided, ...recent, ...adepts]));
  }

  /** Shows a new loadout, remembering the one it replaces for "no repeats". */
  #show(loadout: Loadout) {
    if (this.streak.loadout) {
      this.#recent = [this.streak.loadout, ...this.#recent].slice(0, REPEAT_WINDOW);
    }
    this.problem = null;
    this.#setStreak(setLoadout(this.streak, encodeLoadout(loadout)));
  }

  #roll(role: RoleChoice, locks: Locks = {}): boolean {
    const data = this.data;
    if (!data) return false;
    const result = roll(data.index, this.#settingsFor(role), newSeed(), locks);
    if (!result.ok) {
      this.problem = describeRollError(result.error);
      return false;
    }
    this.#show(result.loadout);
    return true;
  }

  /** The loadout on show, as the engine has it: every slot locked to what's there. */
  #current(): Loadout | null {
    const data = this.data;
    const locks = this.streak.loadout ? decodeLoadout(this.streak.loadout) : null;
    if (!data || !locks) return null;
    const result = roll(data.index, rollSettingsFrom(this.prefs, "any"), 0, locks);
    return result.ok ? result.loadout : null;
  }

  /** Whether a slot can be re-rolled or banned from here: Ironman picks the killer itself. */
  canChange(slot: Slot): boolean {
    return !(slot === "character" && this.streak.mode === "ironman");
  }

  /** Rolls one slot again and keeps the rest. */
  rerollSlot(slot: Slot) {
    const data = this.data;
    const current = this.#current();
    if (!data || !current || !this.canChange(slot)) return;
    const result = rerollSlot(
      data.index,
      this.#settingsFor(current.role),
      current,
      slot,
      newSeed(),
    );
    if (!result.ok) {
      this.problem = describeRollError(result.error);
      return;
    }
    const before = this.#nameIn(slot);
    this.#show(result.loadout);
    this.lastDrop = null;
    const now = this.#nameIn(slot);
    this.announcement =
      now === before
        ? `Nothing else can be rolled there, so it's still ${now}.`
        : `Rolled ${now} instead of ${before}.`;
  }

  /** The name of what's in one slot of the loadout on show. */
  #nameIn(slot: Slot): string {
    const shown = this.shown;
    if (slot === "character") return shown?.character.name ?? "nobody";
    if (typeof slot === "number") {
      return shown?.perks[shown.perkSlots.indexOf(slot)]?.name ?? "no perk";
    }
    const extra = shown?.extras.find((e) => e.slot === slot);
    return extra?.id ? extra.name : `no ${slot.startsWith("addon-") ? "add-on" : slot}`;
  }

  /**
   * Bans what's in a slot (never rolled again, here or synced to the website), or skips it until
   * the helper closes, and rolls something else in its place.
   */
  dropFrom(slot: Slot, id: string, name: string, how: "ban" | "skip") {
    if (!this.canChange(slot) || id === NO_ITEM) return;
    if (how === "ban") this.setPrefs({ ...this.prefs, banned: [...this.prefs.banned, id] });
    else this.avoided = new Set([...this.avoided, id]);
    this.rerollSlot(slot);
    // The Bans panel says so, with an undo.
    this.lastDrop = { id, name, how };
  }

  /** Takes back a ban or skip: the last one, or any from the list. */
  unban(id: string) {
    if (this.prefs.banned.includes(id)) {
      this.setPrefs({ ...this.prefs, banned: this.prefs.banned.filter((b) => b !== id) });
    }
    if (this.avoided.has(id)) {
      const next = new Set(this.avoided);
      next.delete(id);
      this.avoided = next;
    }
    if (this.lastDrop?.id === id) this.lastDrop = null;
  }

  setNoRepeats(on: boolean) {
    this.setPrefs({ ...this.prefs, noRepeats: on });
  }

  /**
   * Ironman: a killer not yet won with in this streak; while there's a choice, not the one on
   * show, nor one skipped for now.
   */
  #rollIronman(): boolean {
    const left = ironmanLeft(this.streak, this.killers);
    if (left.length === 0) {
      this.problem = describeRollError({ code: "no-characters", role: "killer" });
      return false;
    }
    const current = this.shown?.character.id;
    const others = left.length > 1 ? left.filter((id) => id !== current) : left;
    const wanted = others.filter((id) => !this.avoided.has(id));
    const pool = wanted.length > 0 ? wanted : others;
    return this.#roll("killer", { characterId: pool[newSeed() % pool.length] });
  }

  /** Rolls a new character and build (in Ironman, the next killer), and says what came of it. */
  reroll() {
    this.announcement = this.#rollNext();
  }

  /** As reroll, but hands back what to say: the new loadout, or why there isn't one. */
  #rollNext(): string {
    this.lastDrop = null;
    if (!this.data) return "The game data isn't loaded yet, so there's nothing to roll from.";
    const ironman = this.ironman;
    if (ironman?.complete) {
      return `Ironman is complete: you won with ${this.ironmanOf}. End the streak to start again.`;
    }
    const rolled = ironman ? this.#rollIronman() : this.#roll(this.streak.role);
    const shown = this.shown;
    if (!rolled || !shown) return this.problem ?? "Couldn't roll a loadout.";
    const perks = shown.perks.length > 0 ? shown.perks.map((p) => p.name).join(", ") : "no perks";
    const challenge = shown.sayChallenge ? ` ${shown.challenge}.` : "";
    return `New loadout: ${shown.character.name}, with ${perks}.${challenge}`;
  }

  /**
   * Records a match from what the player entered, for the loadout on show. `ago`: how long ago
   * that was (ms), for a hotkey pressed while the helper was starting.
   */
  enter(input: { outcome: "win" | "loss" } | { count: number }, ago = 0) {
    const side = this.side;
    const ask = this.ask;
    let details: MatchDetails;
    if ("outcome" in input) {
      const won = input.outcome === "win";
      // For a survivor rule about your own escape, Win and Loss mean escaped and died.
      details =
        side === "survivor" && (ask === "escape" || ask === "either")
          ? { side, escaped: won }
          : { side, judged: input.outcome };
    } else if (ask === "kills") {
      details = { side, kills: input.count };
    } else if (ask === "escapes") {
      details = { side, escapes: input.count };
    } else if (ask === "either") {
      // A count is entered "if you died", which the escape rate needs to know. When all four
      // escaped, so did you.
      details = { side, escapes: input.count, escaped: input.count === 4 };
    } else {
      this.announcement =
        ask === "escape"
          ? "Your survivor rule only asks whether you escaped: press Win or Loss."
          : this.streak.rules
            ? "Choose Survivor or Killer first to enter kills or escapes; until then, press Win or Loss."
            : "Pick win rules first to enter kills or escapes; until then, press Win or Loss.";
      return;
    }
    const what = "outcome" in input ? input.outcome : `count-${input.count}`;
    this.#record(details, this.streak.loadout, what, ago);
  }

  /**
   * Records a match played with `loadout`, `ago` ms ago. `what` was entered: the action of the
   * hotkey for it, so that and a button for the same count as one result pressed twice.
   */
  #record(details: MatchDetails, loadout: string | null, what: string, ago = 0) {
    if (this.#tooSoon(what, ago)) return;
    // Kept when the rules need it or some were counted, so a count of 0 isn't noise.
    const hooked = details.kills !== undefined && (this.hooksNeeded || this.hooks > 0);
    const full = hooked ? { ...details, hooks: this.hooks } : details;
    const next = record({ ...this.streak, loadout }, full, Date.now() - ago);
    if (!next) return;
    this.#afterResult({ ...next, loadout: this.streak.loadout });
  }

  /**
   * The last result entered: when, which, and what was said of it. Cleared by Undo, so a quick
   * correction still goes in.
   */
  #entered: { at: number; what: string; said: string } | null = null;

  /**
   * True for a second result within a moment of the first: a double click, or a hotkey pressed
   * twice. No two matches end that close together, so the first one stands, and that's said: a
   * result left out without a word looks like one that was counted. Not by the PC's clock: set
   * back, that would turn every result away until it caught up.
   */
  #tooSoon(what: string, ago: number): boolean {
    const at = performance.now() - ago;
    const last = this.#entered;
    if (last && at - last.at < 1500) {
      this.announcement =
        last.what === what
          ? `${last.said} Pressed twice, counted once.`
          : "Not counted, as it came right after the last result. To change that one, undo it first.";
      return true;
    }
    this.#entered = { at, what, said: "" };
    return false;
  }

  voidMatch(ago = 0) {
    if (this.#tooSoon("void", ago)) return;
    this.#afterResult(voidMatch(this.streak, this.side, Date.now() - ago));
  }

  /** Marks or unmarks the hatch on the last match. */
  toggleHatch() {
    const next = toggleHatch(this.streak);
    if (!next) {
      this.announcement =
        "The hatch can only be marked on a result entered as kills, escapes or your escape.";
      return;
    }
    const last = next.log.at(-1) as MatchEntry;
    this.#setStreak(next);
    this.#lastResult = { result: last.result, id: ++this.#resultCount };
    const marked = last.details.hatch ? "Hatch marked" : "Hatch unmarked";
    this.announcement = `${marked}: that match is now a ${RESULT_WORD[last.result].toLowerCase()}. Streak ${this.summary.current}.`;
    if (this.streak.mode === "ironman") this.#ironmanNext(last);
  }

  /** Marks or unmarks the exit gates being opened on the last match. */
  toggleGates() {
    const next = toggleGates(this.streak);
    if (!next) {
      this.announcement = "The gates can only be marked on a killer result entered as kills.";
      return;
    }
    const last = next.log.at(-1) as MatchEntry;
    this.#setStreak(next);
    this.#lastResult = { result: last.result, id: ++this.#resultCount };
    const marked = last.details.gates ? "Gates marked as opened" : "Gates unmarked";
    this.announcement = `${marked}: that match is now a ${RESULT_WORD[last.result].toLowerCase()}. Streak ${this.summary.current}.`;
    if (this.streak.mode === "ironman") this.#ironmanNext(last);
  }

  /** Adds a hook to the count for the match being played, or takes one off. */
  countHook(change: 1 | -1) {
    const hooks = Math.max(0, Math.min(MAX_HOOKS, this.hooks + change));
    if (hooks === this.hooks) {
      this.announcement = hooks === 0 ? "No hooks counted yet." : `All ${MAX_HOOKS} hooks counted.`;
      return;
    }
    this.hooks = hooks;
    const need = this.hooksNeeded;
    this.announcement = need ? `Hooks: ${hooks} of ${need}.` : `Hooks: ${hooks}.`;
  }

  /** Whether the streak just ended on this entry (a loss with no lives left). */
  #ended(entry: MatchEntry): boolean {
    const lives = this.streak.rules?.lives ?? 0;
    return (
      entry.result === "loss" && this.summary.current === 0 && this.summary.livesLeft === lives
    );
  }

  /**
   * Ironman: after a result, a win moves on to a killer not yet beaten, and a streak that ended
   * starts over with any killer. Anything else replays the same killer and build.
   */
  #ironmanNext(entry: MatchEntry) {
    if (entry.result === "win" || this.#ended(entry)) {
      this.#ironmanOn(characterOf(entry.loadout));
    } else if (entry.loadout && this.streak.loadout !== entry.loadout) {
      this.#setStreak(setLoadout(this.streak, entry.loadout));
    }
  }

  /**
   * Ironman: rolls the next killer when the one on show is already beaten, or is `played`, the one
   * just finished with. Says so after what's been said, or that every killer is beaten.
   */
  #ironmanOn(played: string | null = null) {
    const current = this.shown?.character.id ?? null;
    if (this.ironman?.complete) {
      this.announcement += ` Ironman complete: you won with ${this.ironmanOf}.`;
    } else if (
      (played && current === played) ||
      !ironmanLeft(this.streak, this.killers).includes(current!)
    ) {
      this.announcement += ` ${this.#rollNext()}`;
    }
  }

  #afterResult(next: StreakState) {
    const entry = next.log.at(-1) as MatchEntry;
    const { current: before, livesLeft: livesBefore } = this.summary;
    this.#setStreak(next);
    this.#lastResult = { result: entry.result, id: ++this.#resultCount };
    // The count was for the match just entered; the next one starts from nothing.
    this.hooks = 0;
    const { current, livesLeft } = this.summary;
    const lives = this.streak.rules?.lives ?? 0;
    const missed = entry.result === "loss" ? missedBy(this.streak.rules, entry.details) : null;
    let note = `${RESULT_WORD[entry.result]} recorded${missed ? `: ${missed}` : ""}. Streak ${current}.`;
    // With no streak running, a loss uses no life, so there's nothing to say about them.
    if (entry.result === "loss" && lives > 0 && before > 0) {
      note += livesLeft < livesBefore ? ` ${livesLeft} of ${lives} lives left.` : " Out of lives.";
    }
    this.announcement = note;
    if (this.#entered) this.#entered.said = note;

    // A void match doesn't count, so it's played again with the same loadout.
    if (entry.result === "void") return;
    // What was recorded is said first, then the loadout that comes next.
    if (this.streak.mode === "randomizer") this.announcement = `${note} ${this.#rollNext()}`;
    if (this.streak.mode === "ironman") this.#ironmanNext(entry);
  }

  /** The streak before the last fix from History, so it can be taken back. */
  fixedFrom = $state.raw<StreakState | null>(null);

  /**
   * Puts right any past match: counts it as another result, or (with null) takes it out. The
   * streak and stats are counted again from there.
   */
  fixMatch(at: number, result: Result | null) {
    const next =
      result === null ? removeMatch(this.streak, at) : correctMatch(this.streak, at, result);
    if (!next) return;
    const before = this.streak;
    this.#setStreak(next);
    this.#lastResult = null;
    this.announcement =
      result === null
        ? `Match removed. Streak ${this.summary.current}.`
        : `That match now counts as a ${RESULT_WORD[result].toLowerCase()}. Streak ${this.summary.current}.`;
    if (this.streak.mode === "ironman") {
      // The last match put right moves on as if it had been entered so; an older one only when
      // the killer on show turns out to be beaten.
      const last = this.recent[0];
      if (result !== null && last?.at === at) this.#ironmanNext(last);
      else this.#ironmanOn();
    }
    // After any new loadout, which is a change of its own: taking the fix back undoes both.
    this.fixedFrom = before;
  }

  /** Puts back the streak a daily copy holds; undoFix takes that back too. */
  restoreStreak(copy: StreakState, day: string) {
    const before = this.streak;
    this.#setStreak(copy);
    this.fixedFrom = before;
    this.#lastResult = null;
    this.announcement = `The streak from the start of ${dayName(day)} is back. Streak ${this.summary.current}.`;
  }

  /** Takes back the last fix, or going back to a daily copy, if nothing was entered since. */
  undoFix() {
    const before = this.fixedFrom;
    if (!before) return;
    this.#setStreak(before);
    this.announcement = `Taken back. Streak ${this.summary.current}.`;
  }

  undo() {
    const result = undo(this.streak);
    if (!result) {
      this.announcement =
        this.streak.log.length === 0
          ? "Nothing to undo."
          : "The last change, to the mode or the win rules, came from an older version and can't be undone.";
      return;
    }
    this.#entered = null;
    let next = result.state;
    // In modes that roll after each result, taking one back brings back the loadout it was
    // played with.
    if (result.undone.kind === "match" && next.mode !== "classic" && result.undone.loadout) {
      next = setLoadout(next, result.undone.loadout);
    }
    this.#setStreak(next);
    this.#lastResult = null;
    // Bring back the hook count it was entered with, so it can be fixed and entered again.
    if (result.undone.kind === "match" && result.undone.details.hooks !== undefined) {
      this.hooks = result.undone.details.hooks;
    }
    const { undone } = result;
    const what =
      undone.kind === "match"
        ? `Took back the ${RESULT_WORD[undone.result].toLowerCase()}.`
        : undone.reason === "manual"
          ? "Took back ending the streak."
          : `Took back the change of ${undone.reason === "mode" ? "mode" : "win rules"}.`;
    this.announcement = `${what} Streak ${this.summary.current}.`;
    // Back in an Ironman streak, the killer on show may be one already won with, or a survivor.
    if (undone.kind === "reset" && this.streak.mode === "ironman") {
      this.#setStreak(setRole(this.streak, "killer"));
      this.#ironmanOn();
    }
  }

  endStreak() {
    this.#setStreak(reset(this.streak, Date.now()));
    this.announcement = "Streak ended.";
    if (this.streak.mode === "ironman") this.announcement += ` ${this.#rollNext()}`;
  }

  setMode(mode: Mode) {
    this.#setStreak(setMode(this.streak, mode, Date.now()));
    if (mode === "ironman") {
      // Ironman is killers only.
      this.#setStreak(setRole(this.streak, "killer"));
      const current = this.shown?.character.id;
      const left = ironmanLeft(this.streak, this.killers);
      if (this.data && (!current || !left.includes(current))) this.reroll();
    }
  }

  setRules(rules: Rules) {
    const running = this.summary.current > 0;
    this.#setStreak(setRules(this.streak, rules, Date.now()));
    this.announcement = running
      ? "Win rules changed; the streak starts again."
      : "Win rules saved.";
  }

  setRole(role: RoleChoice) {
    const before = this.streak.role;
    this.#setStreak(setRole(this.streak, role));
    // A loadout from the other side no longer fits the choice.
    const side = this.shown?.character.role;
    if (this.data && role !== before && role !== "any" && side !== role) this.reroll();
  }

  updateOverlay(patch: Partial<OverlaySettings>) {
    const next = { ...this.overlay, ...patch };
    this.#setOverlay(next);
    if (patch.corner !== undefined || patch.scale !== undefined) void this.#placeOverlay(next);
  }

  /** Puts the overlay window where these settings say, and notes how big it came out. */
  async #placeOverlay({ corner, scale }: OverlaySettings) {
    this.overlayShare = await placeOverlay(corner, scale).catch(() => null);
  }

  /** Shows or hides the overlay window to match the settings and the game. */
  syncOverlayWindow() {
    void setOverlayVisible(this.overlayShowing);
  }

  /** True while a picture is being saved and read: a second press meanwhile is ignored. */
  #capturing = false;

  /**
   * Why pictures of the game can't be taken for now, or null when they can: the maintainer can
   * pause them for every helper through the site (apps/web/helper-flags.json), should Behaviour
   * or an anti-cheat object. Offline, the last word the site gave stands.
   */
  capturePaused = $derived.by(() => {
    const flags = this.data?.meta.flags;
    if (!flags || flags.capture) return null;
    const why = flags.note ? ` ${flags.note}` : "";
    return `Fogroll has paused saving pictures of the game for now.${why} Enter results by hand meanwhile.`;
  });

  /** Saves a picture of the game's window, the scoreboard showing, for the reader to learn from. */
  async saveScoreboard() {
    if (this.capturePaused) {
      this.announcement = this.capturePaused;
      return;
    }
    if (this.#capturing) return;
    this.#capturing = true;
    try {
      const saved = await saveScoreboard();
      const board = await this.fates.read(saved.path.split(/[\\/]/).pop());
      const said = this.offer ? ` ${offerWords(this.offer).said}`.trimEnd() : "";
      this.announcement = board?.scoreboard
        ? `Saved the scoreboard. ${describeFates(board.rows)}${said}`
        : `Saved a picture of the game (${saved.width} × ${saved.height}). It isn't the end scoreboard, so there are no fates to read.`;
    } catch (error) {
      this.announcement = `Couldn't save the scoreboard. ${String(error)}`;
    } finally {
      this.#capturing = false;
    }
  }

  /**
   * Whether the scoreboard watcher runs: the player turned it on and the site hasn't paused
   * captures. Main.svelte tells the Rust side (syncWatcher).
   */
  watching = $derived(this.loaded && this.watch.on && !this.capturePaused);

  /** What the watcher is doing, as it last said. */
  watchStatus = $state.raw<WatchStatus>({ state: "off" });

  #onWatch(status: WatchStatus) {
    this.watchStatus = status;
    // Without this, a watcher that can't work looks the same as a match nobody finished.
    if (status.state === "refused") {
      this.announcement = `The helper can't watch for the scoreboard right now, so enter results yourself. ${status.why}`;
    }
  }

  /** Tells the watcher whether to run and keep pictures, to match the settings. */
  syncWatcher() {
    void setWatching(this.watching, this.watching && this.watch.keep);
  }

  setWatch(patch: Partial<WatchSettings>) {
    this.watch = { ...this.watch, ...patch };
    this.#saveSettings();
  }

  /** A scoreboard the watcher saw: read its fates and offer its result, never entering it. */
  async #onSeen(seen: SeenScoreboard) {
    if (!this.watching) return;
    try {
      const rgba = new Uint8Array(await watchedPicture(seen.id));
      const board = this.fates.readPixels(seenName(), seen, rgba);
      // Nothing left to do for this match: its result is in, or was turned down.
      if (!board?.scoreboard || !this.offer) return;
      const { said, notice } = offerWords(this.offer, this.#keysFor(this.offer));
      this.announcement = `Scoreboard seen. ${describeFates(board.rows)} ${said}`.trimEnd();
      // Long enough to notice on the scoreboard, and saying what's left to do: it never counts.
      this.#flash(notice, SEEN_NOTICE);
    } catch {
      // Gone before it was asked for (a newer one came, or watching was turned off): nothing to say.
    }
  }

  /** The hotkey that enters `offer`'s result without leaving the game; null when none does. */
  #keysFor(offer: Offer): string | null {
    if (offer.kind !== "enter") return null;
    const key = this.hotkeys.find((h) => h.action === offer.action);
    return key?.keys && key.registered ? formatKeys(key.keys) : null;
  }

  openScoreboards() {
    void openScoreboards().catch((error: unknown) => {
      this.announcement = `Couldn't open the folder. ${String(error)}`;
    });
  }

  /** Does what a hotkey or a phone asked for. */
  act(action: HotkeyAction) {
    this.#onHotkey(action);
  }

  /** Does what a hotkey asked `ago` ms ago, and shows what came of it on the overlay. */
  #onHotkey(action: HotkeyAction, ago = 0) {
    if (action === "scoreboard") {
      void this.saveScoreboard().then(() => this.#flash(this.announcement));
      return;
    }
    const said = this.announced;
    this.#act(action, ago);
    if (this.announced !== said) this.#flash(this.announcement);
  }

  #act(action: HotkeyAction, ago: number) {
    switch (action) {
      case "win":
      case "loss":
        this.enter({ outcome: action }, ago);
        break;
      case "hatch":
        this.toggleHatch();
        break;
      case "gates":
        this.toggleGates();
        break;
      case "hook":
        this.countHook(1);
        break;
      case "hook-minus":
        this.countHook(-1);
        break;
      case "void":
        this.voidMatch(ago);
        break;
      case "undo":
        this.undo();
        break;
      case "reroll":
        this.reroll();
        break;
      case "overlay":
        this.updateOverlay({ enabled: !this.overlay.enabled });
        break;
      case "scoreboard":
        void this.saveScoreboard();
        break;
      default:
        this.enter({ count: Number(action.slice("count-".length)) }, ago);
    }
  }
}
