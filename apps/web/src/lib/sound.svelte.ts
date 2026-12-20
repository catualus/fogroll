/**
 * Optional sound, off until switched on: a low thud as each rolled slot lands, and a heartbeat
 * under a killer roll. Every sound is synthesized with the Web Audio API, so there are no audio
 * files (and nothing taken from the game). The choice is remembered on this device.
 */

const KEY = "fogroll:sound";

class SoundBoard {
  /** Whether sound is on. */
  enabled = $state(false);
  #context: AudioContext | null = null;
  #output: GainNode | null = null;
  #noise: AudioBuffer | null = null;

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

  /** A heavy, short impact: a falling sine for the body and a muffled burst of noise for the hit. */
  thud(strength = 1) {
    const audio = this.#ready();
    if (!audio) return;
    const { context, output, noise } = audio;
    const now = context.currentTime;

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
  }

  /** One heartbeat: lub, then a softer dub. */
  heartbeat() {
    const audio = this.#ready();
    if (!audio) return;
    const { context, output } = audio;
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
  }

  /** The audio graph, made on first use; null when sound is off or unsupported. */
  #ready(): { context: AudioContext; output: GainNode; noise: AudioBuffer } | null {
    if (!this.enabled || typeof AudioContext === "undefined") return null;
    if (!this.#context || !this.#output || !this.#noise) {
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
      this.#context = context;
      this.#output = output;
      this.#noise = noise;
    }
    // Browsers start audio suspended until the page has been clicked; this resumes it once it can.
    if (this.#context.state === "suspended") void this.#context.resume();
    return { context: this.#context, output: this.#output, noise: this.#noise };
  }
}

/** The site's one sound board, shared by the header switch and the roller. */
export const sound = new SoundBoard();
