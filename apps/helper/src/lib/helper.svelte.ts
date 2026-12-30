/**
 * The helper's state and actions, run by the main window. The overlay only draws what this
 * sends it, so there's one source of truth, saved to disk after every change.
 *
 * It starts and stops everything, holds what the parts share (the streak's side and summary, the
 * game data, the hotkeys, the roll preferences), and says what happened. Each part has a file of
 * its own beside this one: the roller, results, scoreboard, Steam, overlay window, phone, sync,
 * language, news, Twitch, chat votes and the streak's own files.
 */
import { DEFAULT_PREFS, generalOwners, type RoleChoice, type RollPrefs } from "@fogroll/engine";
import type { RemotePad } from "@fogroll/remote";
import type { Role } from "@fogroll/schema";
import {
  ironmanLeft,
  recentMatches,
  setMode,
  setRole,
  setRules,
  summarize,
  type Mode,
  type Rules,
  type StreakState,
} from "@fogroll/streak";
import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  earlyPresses,
  gameStatus,
  helperVersion,
  hotkeyStatus,
  loadText,
  onGame,
  onHotkey,
  onHotkeys,
  pauseHotkeys,
  resetHotkeys,
  resumeHotkeys,
  setHotkey,
  type GameStatus,
  type HotkeyAction,
  type HotkeyStatus,
  type OverlayView,
} from "./bridge.ts";
import { loadCachedData, loadGameData, named, type GameData } from "./data.ts";
import { ironmanKillers, ironmanProgress } from "./ironman.ts";
import { askFor } from "./labels.ts";
import { Language } from "./language.svelte.ts";
import { characterName, lookUp, samePerks } from "./loadout.ts";
import { News } from "./news.svelte.ts";
import { OverlayWindow } from "./overlay-window.svelte.ts";
import { Phone } from "./phone.svelte.ts";
import { readChecked, saver, versioned, withRetries } from "./recover.ts";
import { Results } from "./results.svelte.ts";
import { Roller } from "./roller.svelte.ts";
import { Scoreboard } from "./scoreboard.svelte.ts";
import {
  DEFAULT_SETTINGS,
  parseSettings,
  serializeSettings,
  type PhoneSettings,
} from "./settings.ts";
import { Steam } from "./steam.svelte.ts";
import { StreakFile } from "./streak-file.svelte.ts";
import { HelperSync } from "./sync.svelte.ts";
import { Twitch, TWITCH_CHECK } from "./twitch.svelte.ts";
import { overlayView, phonePad } from "./view.ts";
import { ChatVote } from "./vote.svelte.ts";

/** How often a running helper looks for new data and flags on the site (ms). */
const DATA_RECHECK = 3 * 60 * 60 * 1000;

export class Helper {
  /** The streak, with the files it's kept in. */
  readonly file = new StreakFile(this);
  /** The window over the game, and how it's set. */
  readonly overlay = new OverlayWindow(this);
  /** Achievements from the player's public Steam profile. */
  readonly steam = new Steam(this);
  readonly roller = new Roller(this);
  readonly results: Results = new Results(this);
  readonly scoreboard: Scoreboard = new Scoreboard(this);
  /** The streamer's Twitch channel, and its chat's votes. */
  readonly twitch: Twitch = new Twitch(this);
  readonly vote: ChatVote = new ChatVote(this);
  phoneSettings = $state.raw<PhoneSettings>(DEFAULT_SETTINGS.phone);
  /** The connection to paired phones, through the relay. */
  readonly phone = new Phone(this);
  /** Sync with the website and other PCs (see sync.svelte.ts). */
  readonly sync = new HelperSync(this);
  /**
   * Owned characters, perk pool, bans and filters. Mostly set on the website and synced here: only
   * bans and "no repeats" are changed in the helper too. The defaults roll from everything.
   */
  prefs = $state.raw<RollPrefs>(DEFAULT_PREFS);
  /** What the game's names are in. */
  readonly language = new Language(this);
  /** What an update brought. */
  readonly news = new News(this);
  /** The game data as it came, in English. */
  #data = $state.raw<GameData | null>(null);
  /** On its own, as most changes to the preferences leave it as it is. */
  readonly #general = $derived(
    this.#data ? generalOwners(this.#data.english, this.prefs.owned) : "",
  );
  /** The game data, with the names in the player's language and the perks as they have them. */
  readonly data: GameData | null = $derived(
    this.#data && named(this.#data, this.language.words, this.#general),
  );
  dataError = $state<string | null>(null);
  /** The helper's own version; null until the start has asked. */
  version = $state<string | null>(null);
  game = $state.raw<GameStatus>({
    running: false,
    store: null,
    fullscreenMode: null,
    language: null,
    inFront: false,
  });
  hotkeys = $state.raw<HotkeyStatus[]>([]);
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

  get streak(): StreakState {
    return this.file.streak;
  }

  summary = $derived(summarize(this.streak, this.file.older));
  recent = $derived(recentMatches(this.streak, 10));

  shown = $derived(lookUp(this.data, this.streak.loadout));

  /** The side being played: the loadout's, or the chosen role. */
  side = $derived.by((): Role | null => {
    const role = this.shown?.character.role ?? this.streak.role;
    return role === "any" ? null : role;
  });

  ask = $derived(askFor(this.streak.rules, this.side));

  /**
   * The side the last match was played as, which the hatch and gates are marked on: the next build
   * can be for the other side. The one being played until there's a match.
   */
  #lastSide = $derived.by((): Role | null => {
    const last = this.streak.log.at(-1);
    return (last?.kind === "match" && last.details.side) || this.side;
  });

  /** Whether the hatch can change the last result under these rules. */
  hatchMatters = $derived.by(() => {
    const { rules } = this.streak;
    const side = this.#lastSide;
    return (
      !!rules &&
      ((side === "killer" && rules.killer.hatch === "kill") ||
        (side === "survivor" && !rules.survivor.hatchCounts))
    );
  });

  /** Hooks the rules need on top of the kills, when playing killer; 0 when they need none. */
  hooksNeeded = $derived(this.side === "killer" ? (this.streak.rules?.killer.minHooks ?? 0) : 0);

  /** Whether the exit gates being opened can change the last result under these rules. */
  gatesMatter = $derived(this.#lastSide === "killer" && !!this.streak.rules?.killer.noGates);

  #ironmanKillers = $derived(
    ironmanKillers(this.data?.index.characters.killer.map((c) => c.id) ?? [], this.prefs),
  );
  /** The killers Ironman goes through. */
  killers = $derived(this.#ironmanKillers.ids);
  /** Which killers those are, to say after "win with": "every killer you own". */
  ironmanOf = $derived(this.#ironmanKillers.words);
  /** How far Ironman is; null in the other modes. */
  ironman = $derived(
    this.streak.mode === "ironman" ? ironmanProgress(this.streak, this.killers) : null,
  );

  /** What the overlay draws, and the result buttons as a phone draws them (view.ts). */
  view: OverlayView = $derived(overlayView(this));
  pad: RemotePad = $derived(phonePad(this));
  /** The view with the chat's vote: its counts change too often for sending them to a phone. */
  card: OverlayView = $derived({ ...this.view, vote: this.vote.now });

  async start() {
    // The game and what other programs do with the hotkeys are listened for first, so a change
    // while the rest loads isn't missed (the Rust side only says when there's one). Presses wait
    // for the streak, which they change.
    let heard = false;
    this.#listeners.push(
      ...(await Promise.all([
        onGame((status) => {
          heard = true;
          const { running } = this.game;
          this.game = status;
          this.language.follow();
          // Its Adepts matter from here, or there may be a new one.
          if (running !== status.running) this.steam.refresh(running);
        }),
        onHotkeys((hotkeys) => (this.hotkeys = hotkeys)),
      ])),
    );
    // A file that can't be read at all (not damaged: the disk or a lock said no) is tried a few
    // times, then starting stops with nothing saved: a save would write over the real streak.
    const history = this.file.openHistory();
    const [streak, savedSettings, game, version] = await Promise.all([
      withRetries(() => loadText("streak.json")),
      withRetries(() => loadText("settings.json")),
      gameStatus(),
      // Shown even when the start stops here, for whoever is asked for help.
      helperVersion().then((version) => (this.version = version)),
      // Not just the status: this also undoes a pause a reloaded window left behind.
      this.resumeHotkeys(),
      this.twitch.start(),
    ]);
    const checked = await readChecked("settings.json", savedSettings, {
      valid: versioned(1),
      what: "settings",
      otherwise: "so the overlay, phone control and roll settings are back to their defaults",
    });
    this.tell(checked.note);
    this.settingsLost = checked.note !== null || checked.text === null;
    const settings = parseSettings(checked.text);
    // Placed before the settings are in, as they decide whether the card shows: it never
    // shows for a moment in the wrong corner.
    await this.overlay.place(settings.overlay);
    await this.file.open(streak);
    await history;
    // From here on, what's in memory came from the saved files, so saving it is safe.
    this.loaded = true;
    this.overlay.settings = settings.overlay;
    this.phoneSettings = settings.phone;
    this.prefs = settings.prefs;
    this.steam.saved = settings.steam;
    this.scoreboard.watch = settings.watch;
    this.vote.settings = settings.vote;
    this.language.choice = settings.language;
    // Someone updating with results already entered knows their way around.
    this.welcomed = settings.welcomed || this.streak.log.length > 0;
    this.news.open(version, settings.newsSeen);
    if (!this.#stopped) void this.sync.start();
    if (!heard) this.game = game;
    void this.scoreboard.fates.load().then((note) => this.tell(note));
    // Hotkeys are acted on once the loadout is there, as its side says what a count means.
    let ready = false;
    const meanwhile: { action: HotkeyAction; at: number }[] = [];
    this.#listeners.push(
      await onHotkey((action) => {
        if (ready) this.act(action);
        else meanwhile.push({ action, at: performance.now() });
      }),
    );
    this.#listeners.push(...(await this.scoreboard.listen()));
    if (this.#stopped) this.stop();
    await this.#useSavedData();
    const live = this.reloadData();
    // Only the very first start has no saved data; nobody waits long for the site's.
    if (!this.data) await Promise.race([live, new Promise((done) => setTimeout(done, 3000))]);
    if (!this.#stopped) {
      // First what was pressed while starting, then any press since that was asked for.
      const early = await earlyPresses().catch(() => []);
      for (const { action, ago } of early) this.act(action, ago);
      for (const { action, at } of meanwhile) this.act(action, performance.now() - at);
      ready = true;
      if (this.phoneSettings.enabled) void this.phone.connect();
    }
    await live;
    if (!this.#stopped) {
      this.#every(60_000, () => this.scoreboard.tick());
      // A helper left running for days still hears of new data and of a pause the site asks for.
      // Cheap: only the small pointer file is fetched unless the data changed.
      this.#every(DATA_RECHECK, () => {
        void this.reloadData();
        this.steam.refresh();
      });
      this.#every(TWITCH_CHECK, () => void this.twitch.check());
      this.steam.refresh();
    }
    this.#started = true;
    if (this.#startNotes.length) this.announcement = this.#startNotes.join(" ");
    this.#startNotes = [];
  }

  /**
   * True once the saved streak and settings are read. Until then nothing is saved: a result
   * entered before (or after a start that failed to read them) would write over the real files.
   */
  loaded = $state(false);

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

  #listeners: UnlistenFn[] = [];
  #stopped = false;

  /** Does `what` every `ms`, until the helper stops. */
  #every(ms: number, what: () => void) {
    const timer = setInterval(what, ms);
    this.#listeners.push(() => clearInterval(timer));
  }

  /**
   * Stops listening for hotkeys and game changes. Without this, remounting the window (as hot
   * reload does) would leave the old helper answering hotkeys too, each saving over the other.
   */
  stop() {
    this.#stopped = true;
    for (const unlisten of this.#listeners.splice(0)) unlisten();
    this.phone.close();
    this.sync.stop();
    this.vote.drop();
  }

  /** Lets go of the hotkeys while the window listens for new keys. */
  async pauseHotkeys() {
    await pauseHotkeys();
  }

  async resumeHotkeys() {
    this.hotkeys = await resumeHotkeys();
  }

  /** Sets an action's keys (null turns it off); returns why not, if they can't be used. */
  setHotkey(action: HotkeyAction, keys: string | null): Promise<string | null> {
    return this.#changeHotkeys(setHotkey(action, keys));
  }

  resetHotkeys(): Promise<string | null> {
    return this.#changeHotkeys(resetHotkeys());
  }

  async #changeHotkeys(change: Promise<HotkeyStatus[]>): Promise<string | null> {
    try {
      this.hotkeys = await change;
      return null;
    } catch (error) {
      this.hotkeys = await hotkeyStatus();
      return String(error);
    }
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
      const data = await loadGameData(this.#data);
      // The names first, so that they don't show in English for a moment; not for long, though: a
      // loadout in English is better than none.
      await Promise.race([
        this.language.load(data.meta),
        new Promise((done) => setTimeout(done, 3000)),
      ]);
      this.#data = data;
      this.roller.first();
    } catch (error) {
      // With a saved copy showing, being offline is fine; it's only said without one.
      if (!this.data) this.dataError = error instanceof Error ? error.message : String(error);
    }
  }

  /** Uses the saved copy of the game data, when there's one and nothing loaded yet. */
  async #useSavedData() {
    if (this.#data) return;
    const [saved] = await Promise.all([loadCachedData().catch(() => null), this.language.open()]);
    if (!saved || this.#data) return;
    this.#data = saved;
    this.roller.first();
  }

  /** The character a loadout code was rolled with, for the results list. */
  characterName(code: string | null): string {
    return characterName(this.data, code);
  }

  /** Puts `next` in place of the streak: saved, and synced. */
  setStreak(next: StreakState) {
    const { loadout } = this.streak;
    if (!this.file.set(next)) return;
    // Any other change makes an earlier fix's "before" out of date.
    this.results.fixed = null;
    // The chat's votes were for the perks of the one before. Another add-on changes none of them.
    if (!samePerks(next.loadout, loadout)) this.vote.drop();
    this.sync.soon();
  }

  /** Puts a synced streak in place of this PC's. */
  replaceStreak(next: StreakState) {
    this.setStreak(next);
    this.announcement = "Your streak was updated from another device.";
  }

  /** Puts other roll preferences in place, changed here or synced: saved, and synced. */
  setPrefs(next: RollPrefs) {
    this.prefs = next;
    this.saveSettings();
    this.sync.soon();
    // With nothing on show for lack of anything to roll, there may be something now.
    if (this.data) this.roller.first();
  }

  setNoRepeats(on: boolean) {
    this.setPrefs({ ...this.prefs, noRepeats: on });
  }

  /** Saves phone control's settings; phone.svelte.ts connects or disconnects to match. */
  setPhoneSettings(next: PhoneSettings) {
    this.phoneSettings = next;
    this.saveSettings();
  }

  /** False until the first-run guide is put away; true until the settings are read. */
  welcomed = $state(true);

  /** Puts the first-run guide away for good. */
  dismissWelcome() {
    this.welcomed = true;
    this.saveSettings();
  }

  /** Saves settings.json, from what each part holds of it. */
  saveSettings() {
    if (!this.loaded) return;
    this.#settingsSaver.save(
      serializeSettings({
        overlay: this.overlay.settings,
        phone: this.phoneSettings,
        prefs: this.prefs,
        welcomed: this.welcomed,
        steam: this.steam.saved,
        watch: this.scoreboard.watch,
        language: this.language.choice,
        newsSeen: this.news.seen,
        vote: this.vote.settings,
      }),
    );
  }

  #settingsSaver = saver("settings.json", (why) => {
    this.announcement = `Couldn't save your latest settings (${why}). They work until you close the helper, and the next change saves them all again.`;
  });

  /** Whether the settings are on disk as they are now. */
  settingsStored = () => this.#settingsSaver.stored();
  /** True when no saved ones could be read this start: they're older ones, or the defaults. */
  settingsLost = false;

  setMode(mode: Mode) {
    const before = this.streak;
    this.setStreak(setMode(before, mode, Date.now()));
    if (mode === "ironman") {
      if (before.mode !== mode) this.results.wentIronman(before);
      // Ironman is killers only.
      this.setStreak(setRole(this.streak, "killer"));
      const current = this.shown?.character.id;
      const left = ironmanLeft(this.streak, this.killers);
      if (this.data && (!current || !left.includes(current))) this.roller.reroll();
    } else if (this.data) this.roller.first();
  }

  setRules(rules: Rules) {
    const running = this.summary.current > 0;
    this.setStreak(setRules(this.streak, rules, Date.now()));
    this.announcement = running
      ? "Win rules changed; the streak starts again."
      : "Win rules saved.";
  }

  setRole(role: RoleChoice) {
    const before = this.streak.role;
    this.setStreak(setRole(this.streak, role));
    // A loadout from the other side no longer fits the choice.
    const side = this.shown?.character.role;
    if (this.data && role !== before && role !== "any" && side !== role) this.roller.reroll();
    else if (this.data) this.roller.first();
  }

  /**
   * Does what a hotkey or a phone asked for, `ago` ms ago, and shows what came of it on the
   * overlay.
   */
  act(action: HotkeyAction, ago = 0) {
    if (action === "scoreboard") {
      void this.scoreboard.save().then(() => this.overlay.flash(this.announcement));
      return;
    }
    // Shows on the overlay itself.
    if (action === "vote") return this.vote.press();
    const said = this.announced;
    this.#do(action, ago);
    if (this.announced !== said) this.overlay.flash(this.announcement);
  }

  #do(action: Exclude<HotkeyAction, "scoreboard" | "vote">, ago: number) {
    const { overlay, results, roller } = this;
    switch (action) {
      case "win":
      case "loss":
        return results.enter({ outcome: action }, ago);
      case "hatch":
        return results.toggleHatch();
      case "gates":
        return results.toggleGates();
      case "hook":
        return results.countHook(1);
      case "hook-minus":
        return results.countHook(-1);
      case "void":
        return results.voidMatch(ago);
      case "undo":
        return results.undo();
      case "reroll":
        return roller.reroll();
      case "overlay":
        return overlay.update({ enabled: !overlay.settings.enabled });
      default:
        return results.enter({ count: Number(action.slice("count-".length)) }, ago);
    }
  }
}
