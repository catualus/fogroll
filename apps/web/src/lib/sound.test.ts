import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SoundBoard } from "./sound.svelte.ts";

/** What was played: thuds by their burst of noise, heartbeats by their two low tones. */
let played: string[] = [];
/** Whether the browser lets a page start audio now: only in a click, in Safari's case. */
let allowed = false;
let context: FakeContext | undefined;

const param = () => ({
  value: 0,
  setValueAtTime() {},
  exponentialRampToValueAtTime() {},
});
const node = (name?: string) => ({
  frequency: param(),
  gain: param(),
  connect: (to: unknown) => to,
  start: () => void (name && played.push(name)),
  stop() {},
});

class FakeContext {
  state: AudioContextState = "suspended";
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  #asked: (() => void)[] = [];

  constructor() {
    context = this;
  }
  /** As browsers do: what was asked too early comes true with the first one allowed. */
  resume() {
    return new Promise<void>((resolve) => {
      this.#asked.push(resolve);
      if (!allowed) return;
      this.state = "running";
      for (const done of this.#asked.splice(0)) done();
    });
  }
  createOscillator = () => node("tone");
  createBufferSource = () => node("thud");
  createGain = () => node();
  createBiquadFilter = () => node();
  createBuffer = () => ({ getChannelData: () => new Float32Array(20) });
}

const thuds = () => played.filter((name) => name === "thud").length;

describe("sound", () => {
  let sound: SoundBoard;
  /** A click that rolls, as the roller handles it. */
  const click = async () => {
    allowed = true;
    sound.wake();
    allowed = false;
    await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", { getItem: () => "on", setItem() {} });
    vi.stubGlobal("AudioContext", FakeContext);
    played = [];
    allowed = false;
    context = undefined;
    sound = new SoundBoard();
    sound.load();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("is silent when switched off", async () => {
    sound.toggle();
    await click();
    sound.thud();
    sound.heartbeat();
    expect(context).toBeUndefined();
    expect(played).toEqual([]);
  });

  it("plays one thud on being switched on", async () => {
    sound.toggle();
    allowed = true;
    sound.toggle();
    await vi.advanceTimersByTimeAsync(0);
    expect(thuds()).toBe(1);
  });

  it("doesn't save up the first roll for the first click", async () => {
    for (let i = 0; i < 5; i++) {
      sound.thud();
      sound.heartbeat();
      await vi.advanceTimersByTimeAsync(160);
    }
    await vi.advanceTimersByTimeAsync(1000);
    await click();
    expect(played).toEqual([]);
    sound.thud();
    expect(thuds()).toBe(1);
  });

  it("plays only the latest of the sounds a click comes just after", async () => {
    sound.thud();
    await vi.advanceTimersByTimeAsync(160);
    sound.thud();
    await vi.advanceTimersByTimeAsync(100);
    await click();
    expect(thuds()).toBe(1);
  });

  it("starts again when a call or another app had taken the audio", async () => {
    await click();
    sound.thud();
    expect(thuds()).toBe(1);
    context!.currentTime = 60;
    context!.state = "interrupted";
    sound.thud();
    await vi.advanceTimersByTimeAsync(1000);
    expect(thuds()).toBe(1);
    await click();
    sound.thud();
    expect(thuds()).toBe(2);
  });

  it("makes one thud of the slots that land together", async () => {
    await click();
    for (let i = 0; i < 5; i++) sound.thud();
    expect(thuds()).toBe(1);
    context!.currentTime = 0.15;
    sound.thud();
    expect(thuds()).toBe(2);
  });

  it("makes do without audio when the browser refuses it", async () => {
    vi.spyOn(FakeContext.prototype, "resume").mockRejectedValue(new Error("no"));
    sound.thud();
    await click();
    expect(played).toEqual([]);
  });
});
