import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Awake } from "./awake.svelte.ts";

/** A phone's screen, and how its browser treats a page asking to keep it on. */
class Screen {
  visible = true;
  /** always: Chrome; touched: Safari; never: saving the battery. */
  allows: "always" | "touched" | "never" = "always";
  /** Whether the page has just been touched. */
  touched = false;
  asked = 0;
  locks = new Set<EventTarget>();

  request = async (type: string) => {
    this.asked++;
    expect(type).toBe("screen");
    const allowed = this.allows === "always" || (this.allows === "touched" && this.touched);
    if (!this.visible || !allowed) throw new DOMException("No", "NotAllowedError");
    const lock = Object.assign(new EventTarget(), { release: async () => this.release(lock) });
    this.locks.add(lock);
    return lock;
  };
  release(lock: EventTarget) {
    if (this.locks.delete(lock)) lock.dispatchEvent(new Event("release"));
  }
  /** The page goes out of sight: the browser lets go of every lock. */
  hide() {
    this.visible = false;
    for (const lock of [...this.locks]) this.release(lock);
  }
  get staysOn() {
    return this.locks.size > 0;
  }
}

describe("keeping the screen on", () => {
  let screen: Screen;
  let awake: Awake;

  const settled = () => vi.advanceTimersByTimeAsync(0);
  const keep = async ({ touched = false } = {}) => {
    screen.touched = touched;
    awake.keep(1000);
    screen.touched = false;
    await settled();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    screen = new Screen();
    vi.stubGlobal("navigator", {
      wakeLock: { request: screen.request },
      userActivation: {
        get isActive() {
          return screen.touched;
        },
      },
    });
    vi.stubGlobal("document", {
      get visibilityState() {
        return screen.visible ? "visible" : "hidden";
      },
    });
    awake = new Awake();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("knows whether the browser can", () => {
    expect(Awake.able).toBe(true);
    vi.stubGlobal("navigator", {});
    expect(Awake.able).toBe(false);
  });

  it("keeps it on until told to stop", async () => {
    await keep();
    expect([screen.staysOn, awake.held, awake.refused]).toEqual([true, true, null]);
    awake.drop();
    expect([screen.staysOn, awake.held]).toEqual([false, false]);
  });

  it("lets go once nothing has happened for the time given, counted from the last thing", async () => {
    await keep();
    await vi.advanceTimersByTimeAsync(900);
    await keep();
    await vi.advanceTimersByTimeAsync(900);
    expect(screen.staysOn).toBe(true);
    expect(screen.asked).toBe(1);
    await vi.advanceTimersByTimeAsync(100);
    expect([screen.staysOn, awake.held]).toEqual([false, false]);
  });

  it("asks again when the page is looked at again, not while it's out of sight", async () => {
    await keep();
    screen.hide();
    expect(awake.held).toBe(false);
    await keep();
    expect([screen.asked, awake.refused]).toEqual([1, null]);
    screen.visible = true;
    await keep();
    expect([screen.staysOn, awake.held]).toEqual([true, true]);
  });

  it("waits for a touch where the browser wants one", async () => {
    screen.allows = "touched";
    await keep();
    expect([awake.held, awake.refused]).toEqual([false, "untouched"]);
    await keep({ touched: true });
    expect([awake.held, awake.refused]).toEqual([true, null]);
  });

  it("says so when even a touch doesn't do it, until one does", async () => {
    screen.allows = "never";
    await keep({ touched: true });
    expect([awake.held, awake.refused]).toEqual([false, "denied"]);
    // Asking without a touch learns nothing new.
    await keep();
    expect(awake.refused).toBe("denied");
    screen.allows = "touched";
    await keep({ touched: true });
    expect([awake.held, awake.refused]).toEqual([true, null]);
  });

  it("lets go at once when it's turned off before the browser has answered", async () => {
    awake.keep(1000);
    awake.drop();
    await settled();
    expect([screen.staysOn, awake.held]).toEqual([false, false]);

    screen.allows = "never";
    awake.keep(1000);
    awake.drop();
    await settled();
    expect(awake.refused).toBeNull();
  });

  it("asks once at a time", async () => {
    awake.keep(1000);
    awake.keep(1000);
    await settled();
    awake.keep(1000);
    expect([screen.asked, screen.locks.size]).toEqual([1, 1]);
  });
});
