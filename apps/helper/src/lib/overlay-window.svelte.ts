/**
 * The window over the game that the card is drawn in (Overlay.svelte): how it's set, when it
 * shows, and the few words the card shows after a hotkey. What the card draws is in view.ts.
 */
import { placeOverlay, setOverlayVisible } from "./bridge.ts";
import type { Helper } from "./helper.svelte.ts";
import { DEFAULT_SETTINGS, type OverlaySettings } from "./settings.ts";

type Uses = Pick<Helper, "game" | "saveSettings">;

export class OverlayWindow {
  readonly #helper: Uses;
  settings = $state.raw<OverlaySettings>(DEFAULT_SETTINGS.overlay);
  /** How much of its screen's width the window takes, for the preview; null while unknown. */
  share = $state<number | null>(null);

  constructor(helper: Uses) {
    this.#helper = helper;
  }

  /** True for a few seconds after "Show it for 10 seconds", to check the card on screen. */
  peeking = $state(false);
  #peekTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Whether the window should be showing now. With "Only over the game", that's while the game's
   * window is the one in front: switching to Discord or a browser hides it.
   */
  showing = $derived.by(() => {
    const { game } = this.#helper;
    const { enabled, autoHide } = this.settings;
    return this.peeking || (enabled && (!autoHide || (game.running && game.inFront)));
  });

  /** Shows the card on screen for ten seconds, game or not, to check its size and place. */
  peek() {
    clearTimeout(this.#peekTimer);
    this.peeking = true;
    this.#peekTimer = setTimeout(() => (this.peeking = false), 10_000);
  }

  /** A short line the card shows in place of the results after a hotkey; null otherwise. */
  notice = $state.raw<{ text: string; id: number } | null>(null);
  #noticeTimer: ReturnType<typeof setTimeout> | undefined;
  #notices = 0;

  /**
   * Shows `text` on the card for a few seconds (`ms`): what a hotkey did, read without alt-tab.
   */
  flash(text: string, ms = 3000) {
    if (!text) return;
    clearTimeout(this.#noticeTimer);
    const id = ++this.#notices;
    this.notice = { text, id };
    this.#noticeTimer = setTimeout(() => {
      if (this.notice?.id === id) this.notice = null;
    }, ms);
  }

  update(patch: Partial<OverlaySettings>) {
    this.settings = { ...this.settings, ...patch };
    this.#helper.saveSettings();
    if (patch.corner !== undefined || patch.scale !== undefined) void this.place(this.settings);
  }

  /** Puts the window where these settings say, and notes how big it came out. */
  async place({ corner, scale }: OverlaySettings) {
    this.share = await placeOverlay(corner, scale).catch(() => null);
  }

  /** Shows or hides the window to match the settings and the game. */
  sync() {
    void setOverlayVisible(this.showing);
  }
}
