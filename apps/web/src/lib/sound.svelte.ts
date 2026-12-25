/**
 * Optional sound, off until switched on: a low thud as each rolled slot lands, and a heartbeat
 * under a killer roll. Every sound is synthesized with the Web Audio API, so there are no audio
 * files (and nothing taken from the game). The choice is remembered on this device.
 */

const KEY = "fogroll:sound";
/** How long a sound may wait for the browser to start audio. Later, what it belongs to is over. */
const LATE_MS = 500;

interface Audio {
  context: AudioContext;
  output: GainNode;
  noise: AudioBuffer;
}

export class SoundBoard {
  /** Whether sound is on. */
  enabled = $state(false);
  #audio: Audio | null = null;
  /** The latest sound asked for while the browser holds audio back, and when. */
  #waiting: { play: (audio: Audio) => void; since: number } | null = null;
  /** When the last thud began, by the audio's own clock. */
  #lastThud = -1;

  /** Reads the saved choice. Call once in the browser. */
  load() {
    try {
      this.enabled = localStorage.getItem(KEY) === "on";
    } catch {
      this.enabled = false;
    }
  }

  /** Turns sound on or off; turning it on plays one thud, so the person hears what they chose. */
  toggle() {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem(KEY, this.enabled ? "on" : "off");
    } catch {
      // Private mode: the choice lasts for this visit only.
    }
    if (this.enabled) this.thud(0.7);
  }

  /**
   * Starts audio for the sounds that follow a click. Safari lets it start only within the click
   * itself, and again after each call or app that took it over.
   */
  wake() {
    const context = this.#ready()?.context;
    if (context && context.state !== "running") context.resume().catch(() => {});
  }

  /** A heavy, short impact: a falling sine for the body and a muffled burst of noise for the hit. */
  thud(strength = 1) {
    this.#play(({ context, output, noise }) => {
      const now = context.currentTime;
      // Slots that land together, when a click ends a spin, make one: five at once would crack.
      if (now - this.#lastThud < 0.02) return;
      this.#lastThud = now;

      const body = context.createOscillator();
      body.type = "sine";
      body.frequency.setValueAtTime(110, now);
      body.frequency.exponentialRampToValueAtTime(38, now + 0.22);
      const bodyGain = context.createGain();
      bodyGain.gain.setValueAtTime(0.0001, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.75 * strength, now + 0.008);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      body.connect(bodyGain).connect(output);
      body.start(now);
      body.stop(now + 0.4);

      const hit = context.createBufferSource();
      hit.buffer = noise;
      const muffle = context.createBiquadFilter();
      muffle.type = "lowpass";
      muffle.frequency.value = 520;
      const hitGain = context.createGain();
      hitGain.gain.setValueAtTime(0.35 * strength, now);
      hitGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      hit.connect(muffle).connect(hitGain).connect(output);
      hit.start(now);
      hit.stop(now + 0.13);
    });
  }

  /** One heartbeat: lub, then a softer dub. */
  heartbeat() {
    this.#play(({ context, output }) => {
      const beat = (at: number, level: number) => {
        const tone = context.createOscillator();
        tone.type = "sine";
        tone.frequency.setValueAtTime(64, at);
        tone.frequency.exponentialRampToValueAtTime(42, at + 0.12);
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(level, at + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
        tone.connect(gain).connect(output);
        tone.start(at);
        tone.stop(at + 0.18);
      };
      const now = context.currentTime;
      beat(now, 0.9);
      beat(now + 0.17, 0.55);
    });
  }

  /**
   * Plays a sound now, or as soon as the browser starts audio, which it holds back until the page
   * has been clicked. Only the latest sound waits, and not for long: the whole first roll would
   * otherwise be heard at once, with that click.
   */
  #play(play: (audio: Audio) => void) {
    const audio = this.#ready();
    if (!audio) return;
    if (audio.context.state === "running") {
      play(audio);
      return;
    }
    this.#waiting = { play, since: performance.now() };
    audio.context.resume().then(
      () => {
        const waiting = this.#waiting;
        this.#waiting = null;
        if (waiting && performance.now() - waiting.since < LATE_MS) waiting.play(audio);
      },
      () => {},
    );
  }

  /** The audio graph, made on first use; null when sound is off or unsupported. */
  #ready(): Audio | null {
    if (!this.enabled || typeof AudioContext === "undefined") return null;
    if (!this.#audio) {
      const context = new AudioContext();
      const output = context.createGain();
      output.gain.value = 0.5;
      output.connect(context.destination);
      const noise = context.createBuffer(
        1,
        Math.ceil(context.sampleRate * 0.2),
        context.sampleRate,
      );
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      this.#audio = { context, output, noise };
    }
    return this.#audio;
  }
}

/** The site's one sound board, shared by the header switch and the roller. */
export const sound = new SoundBoard();
