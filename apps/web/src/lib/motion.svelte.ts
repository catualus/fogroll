/**
 * Whether the site moves: the drifting fog, embers, the beating light and the slot spin. It
 * follows the system's reduced-motion setting until the person flips the switch in the header,
 * and remembers that choice on this device.
 *
 * The choice is written to <html data-motion="on|off">, which the CSS reads. Before this runs
 * (the first paint of a prerendered page) the CSS falls back to the system setting alone.
 *
 * Weak devices also get a lighter atmosphere, <html data-fx="lite">: one fog bank and no embers,
 * rather than all of it stuttering. Data saver asks for that outright; otherwise a short look at
 * the frame rate once the page has settled decides.
 */

const KEY = "fogroll:motion";

/** Frames slower than this (under about 40 a second) count as struggling. */
const SLOW_FRAME_MS = 25;
/** How many frames the probe watches, about a second at 60 Hz. */
const PROBE_FRAMES = 60;

class Motion {
  /** Whether motion is on. */
  on = $state(true);
  /** Whether this device gets the lighter atmosphere. */
  lite = $state(false);
  #loaded = false;

  /** Reads the saved choice, or the system setting. Safe to call more than once. */
  load() {
    if (this.#loaded) return;
    this.#loaded = true;
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {
      // Private mode: fall back to the system setting.
    }
    this.on =
      saved === null ? !matchMedia("(prefers-reduced-motion: reduce)").matches : saved === "on";
    this.#apply();
    this.#probe();
  }

  toggle() {
    this.on = !this.on;
    try {
      localStorage.setItem(KEY, this.on ? "on" : "off");
    } catch {
      // Private mode: the choice lasts for this visit only.
    }
    this.#apply();
  }

  #apply() {
    document.documentElement.dataset.motion = this.on ? "on" : "off";
  }

  #goLite() {
    this.lite = true;
    document.documentElement.dataset.fx = "lite";
  }

  /**
   * Watches about a second of frames, starting a moment after load so it sees the fog rather than
   * the start-up work, and goes lite if the typical (median) frame is slow. A hidden tab has no
   * frames to judge by, so the probe waits until the tab shows.
   */
  #probe() {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection;
    if (connection?.saveData) {
      this.#goLite();
      return;
    }
    const run = () => {
      if (document.hidden) {
        document.addEventListener("visibilitychange", run, { once: true });
        return;
      }
      const gaps: number[] = [];
      let last = 0;
      const frame = (now: number) => {
        if (last) gaps.push(now - last);
        last = now;
        if (gaps.length < PROBE_FRAMES) {
          requestAnimationFrame(frame);
          return;
        }
        gaps.sort((a, b) => a - b);
        if (gaps[gaps.length >> 1]! > SLOW_FRAME_MS) this.#goLite();
      };
      requestAnimationFrame(frame);
    };
    setTimeout(run, 1500);
  }
}

/** The site's one motion switch, shared by the header and the roller. */
export const motion = new Motion();
