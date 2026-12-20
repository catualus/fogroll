/**
 * The helper's state and actions, run by the main window. The overlay only draws what this
 * sends it, so there's one source of truth, saved to disk after every change.
 */
import {
  decodeLoadout,
  describeRollError,
  encodeLoadout,
  newSeed,
  roll,
  type RoleChoice,
} from "@fogroll/engine";
import type { Character, Perk } from "@fogroll/schema";
import {
  initialState,
  parseState,
  record,
  recentMatches,
  reset,
  serializeState,
  setLoadout,
  setMode,
  setRole,
  summarize,
  undo,
  type Mode,
  type Outcome,
  type StreakState,
} from "@fogroll/streak";
import {
  gameStatus,
  hotkeyStatus,
  loadText,
  onGame,
  onHotkey,
  placeOverlay,
  saveText,
  setOverlayVisible,
  type Corner,
  type GameStatus,
  type HotkeyAction,
  type HotkeyStatus,
} from "./bridge.ts";
import { iconUrl, loadGameData, type GameData } from "./data.ts";
import type { OverlayView } from "./view.ts";

export interface OverlaySettings {
  enabled: boolean;
  /** Show only while the game is running. */
  autoHide: boolean;
  corner: Corner;
  scale: number;
  opacity: number;
}

interface SettingsV1 {
  version: 1;
  overlay: OverlaySettings;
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
  /** Item or power, add-ons and offering, as name and icon. */
  extras: { label: string; name: string; icon: string | null }[];
}

const OUTCOME_WORD: Record<Outcome, string> = { win: "Win", loss: "Loss" };

export class Helper {
  streak = $state.raw<StreakState>(initialState());
  overlay = $state.raw<OverlaySettings>(DEFAULT_OVERLAY);
  data = $state.raw<GameData | null>(null);
  dataError = $state<string | null>(null);
  game = $state.raw<GameStatus>({ running: false, store: null, fullscreenMode: null });
  hotkeys = $state.raw<HotkeyStatus[]>([]);
  /** Why the last roll failed, if it did. */
  problem = $state<string | null>(null);
  /** Read out by screen readers after each action. */
  announcement = $state("");
  #lastResult = $state.raw<OverlayView["last"]>(null);
  #resultCount = 0;

  summary = $derived(summarize(this.streak));
  recent = $derived(recentMatches(this.streak, 10));

  shown = $derived.by((): ShownLoadout | null => this.#lookUp(this.streak.loadout));

  view = $derived.by((): OverlayView => {
    const shown = this.shown;
    const icons = this.data?.icons;
    return {
      current: this.summary.current,
      best: this.summary.best,
      mode: this.streak.mode,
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
      recent: recentMatches(this.streak, 5).map((m) => m.outcome),
      last: this.#lastResult,
      opacity: this.overlay.opacity,
      scale: this.overlay.scale,
    };
  });

  /** Whether the overlay window should be showing now. */
  overlayShowing = $derived(this.overlay.enabled && (!this.overlay.autoHide || this.game.running));

  async start() {
    const [streak, settings, game, hotkeys] = await Promise.all([
      loadText("streak.json"),
      loadText("settings.json"),
      gameStatus(),
      hotkeyStatus(),
    ]);
    this.streak = parseState(streak);
    this.overlay = parseSettings(settings);
    this.game = game;
    this.hotkeys = hotkeys;
    await onGame((status) => (this.game = status));
    await onHotkey((action) => this.#onHotkey(action));
    await placeOverlay(this.overlay.corner, this.overlay.scale);
    await this.reloadData();
  }

  async reloadData() {
    this.dataError = null;
    try {
      this.data = await loadGameData();
      if (!this.shown) this.reroll();
    } catch (error) {
      this.dataError = error instanceof Error ? error.message : String(error);
    }
  }

  #lookUp(code: string | null): ShownLoadout | null {
    const data = this.data;
    const locks = code ? decodeLoadout(code) : null;
    if (!data || !locks?.characterId) return null;
    const { snapshot } = data.index;
    const character = snapshot.characters[locks.characterId];
    if (!character) return null;
    const perks = (locks.perkIds ?? []).flatMap((id) => {
      const perk = id ? snapshot.perks[id] : undefined;
      return perk ? [perk] : [];
    });
    const extras: ShownLoadout["extras"] = [];
    if (character.role === "killer") {
      const power = character.powerId ? snapshot.powers[character.powerId] : undefined;
      if (power) {
        extras.push({
          label: "Power",
          name: power.name,
          icon: iconUrl(data.icons.powers[power.id]),
        });
      }
    } else {
      const item = locks.itemId ? snapshot.items[locks.itemId] : undefined;
      extras.push(
        item
          ? { label: "Item", name: item.name, icon: iconUrl(data.icons.items[item.id]) }
          : { label: "Item", name: "No item", icon: null },
      );
    }
    for (const id of locks.addonIds ?? []) {
      const addon = id ? snapshot.addons[id] : undefined;
      if (addon) {
        extras.push({
          label: "Add-on",
          name: addon.name,
          icon: iconUrl(data.icons.addons[addon.id]),
        });
      }
    }
    const offering = locks.offeringId ? snapshot.offerings[locks.offeringId] : undefined;
    if (offering) {
      extras.push({
        label: "Offering",
        name: offering.name,
        icon: iconUrl(data.icons.offerings[offering.id]),
      });
    }
    return { character, perks, extras };
  }

  /** The character a loadout code was rolled with, for the results list. */
  characterName(code: string | null): string {
    const id = code ? decodeLoadout(code)?.characterId : null;
    return (id && this.data?.index.snapshot.characters[id]?.name) || "";
  }

  #setStreak(next: StreakState) {
    if (next === this.streak) return;
    this.streak = next;
    void saveText("streak.json", serializeState(next));
  }

  #setOverlay(next: OverlaySettings) {
    this.overlay = next;
    void saveText(
      "settings.json",
      JSON.stringify({ version: 1, overlay: next } satisfies SettingsV1),
    );
  }

  /** Rolls a new character and build for the chosen side. */
  reroll() {
    const data = this.data;
    if (!data) return;
    const result = roll(
      data.index,
      { role: this.streak.role, ownedCharacterIds: null, perkPool: "all" },
      newSeed(),
    );
    if (!result.ok) {
      this.problem = describeRollError(result.error);
      return;
    }
    this.problem = null;
    this.#setStreak(setLoadout(this.streak, encodeLoadout(result.loadout)));
    const shown = this.shown;
    if (shown) {
      this.announcement = `New loadout: ${shown.character.name}, with ${shown.perks.map((p) => p.name).join(", ")}.`;
    }
  }

  record(outcome: Outcome) {
    this.#setStreak(record(this.streak, outcome, Date.now()));
    this.#lastResult = { outcome, id: ++this.#resultCount };
    const { current } = this.summary;
    this.announcement = `${OUTCOME_WORD[outcome]} recorded. Streak ${current}.`;
    // In a randomizer streak, every match is played with a fresh roll.
    if (this.streak.mode === "randomizer") this.reroll();
  }

  undo() {
    const result = undo(this.streak);
    if (!result) {
      this.announcement = "Nothing to undo.";
      return;
    }
    let next = result.state;
    // Taking back a randomizer result brings back the loadout it was played with.
    if (result.undone.kind === "match" && next.mode === "randomizer" && result.undone.loadout) {
      next = setLoadout(next, result.undone.loadout);
    }
    this.#setStreak(next);
    this.#lastResult = null;
    this.announcement =
      result.undone.kind === "match"
        ? `Took back the ${result.undone.outcome}. Streak ${this.summary.current}.`
        : `Streak restored to ${this.summary.current}.`;
  }

  endStreak() {
    this.#setStreak(reset(this.streak, Date.now()));
    this.announcement = "Streak ended.";
  }

  setMode(mode: Mode) {
    this.#setStreak(setMode(this.streak, mode, Date.now()));
  }

  setRole(role: RoleChoice) {
    const before = this.streak.role;
    this.#setStreak(setRole(this.streak, role));
    // A loadout from the other side no longer fits the choice.
    const side = this.shown?.character.role;
    if (role !== before && role !== "any" && side !== role) this.reroll();
  }

  updateOverlay(patch: Partial<OverlaySettings>) {
    const next = { ...this.overlay, ...patch };
    this.#setOverlay(next);
    if (patch.corner !== undefined || patch.scale !== undefined) {
      void placeOverlay(next.corner, next.scale);
    }
  }

  /** Shows or hides the overlay window to match the settings and the game. */
  syncOverlayWindow() {
    void setOverlayVisible(this.overlayShowing);
  }

  #onHotkey(action: HotkeyAction) {
    switch (action) {
      case "win":
      case "loss":
        this.record(action);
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
    }
  }
}
