/**
 * How much the main window moves. Follows Windows' "Animation effects" setting unless the rail's
 * Motion switch says otherwise; the choice is kept in this window's local storage.
 *
 * Sets on <html>, for app.css:
 *   data-motion  "on" / "off" when chosen here; absent to follow Windows
 *   data-idle    while the window is in the background, so the fog doesn't run beside the game
 * and the same as state (idle, lite), for the night scene behind the pages.
 *   data-fx      "lite" on weak PCs: one fog bank instead of two
 */
const KEY = "fogroll.motion";
type Choice = "on" | "off" | null;

function saved(): Choice {
  try {
    const value = localStorage.getItem(KEY);
    return value === "on" || value === "off" ? value : null;
  } catch {
    return null;
  }
}

/**
 * For the overlay window: follows the main window's Motion switch, which both windows see in
 * local storage (and hear about through its storage event when it changes).
 */
export function followMotion() {
  const root = document.documentElement;
  const apply = () => {
    const choice = saved();
    if (choice) root.dataset.motion = choice;
    else delete root.dataset.motion;
  };
  apply();
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) apply();
  });
}

export class Motion {
  choice = $state<Choice>(saved());
  #reduced = $state(false);
  /** Whether the window animates now. */
  on = $derived(this.choice ? this.choice === "on" : !this.#reduced);
  /** Whether the window is in the background or hidden. */
  idle = $state(false);
  /** Whether this PC gets the lighter atmosphere. */
  lite = $state(false);

  /** Starts following Windows and the window's focus; returns the cleanup. */
  start(): () => void {
    const root = document.documentElement;
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    this.#reduced = query.matches;
    const onQuery = () => (this.#reduced = query.matches);
    query.addEventListener("change", onQuery);

    const idle = () => {
      this.idle = document.hidden || !document.hasFocus();
      if (this.idle) root.dataset.idle = "";
      else delete root.dataset.idle;
    };
    idle();
    window.addEventListener("focus", idle);
    window.addEventListener("blur", idle);
    document.addEventListener("visibilitychange", idle);

    const cores = navigator.hardwareConcurrency || 8;
    this.lite = cores <= 4;
    if (this.lite) root.dataset.fx = "lite";
    this.#apply();

    return () => {
      query.removeEventListener("change", onQuery);
      window.removeEventListener("focus", idle);
      window.removeEventListener("blur", idle);
      document.removeEventListener("visibilitychange", idle);
    };
  }

  toggle() {
    this.choice = this.on ? "off" : "on";
    try {
      localStorage.setItem(KEY, this.choice);
    } catch {
      // Not saved; it still applies until the helper closes.
    }
    this.#apply();
  }

  #apply() {
    const root = document.documentElement;
    if (this.choice) root.dataset.motion = this.choice;
    else delete root.dataset.motion;
  }
}
