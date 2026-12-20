/**
 * The slot spin. After a full roll the result is already decided; this only plays it out: the
 * portrait flickers through faces and each perk slot whirls through perk icons, slowing down,
 * until each lands in turn on what was rolled. Locked slots don't spin. `finish()` lands
 * everything at once (a click skips the show).
 */

/** When each slot lands, in milliseconds from the start. */
export const CHARACTER_LANDS_MS = 520;
export const PERK_LANDS_MS = [700, 860, 1010, 1150] as const;

/** What a slot is doing: still (never spun), spinning, or just landed from a spin. */
export type Phase = "still" | "spinning" | "landed";

export type RevealSlot = "character" | number;

export interface RevealPlan {
  /** Faces to flicker through, and perk icons to whirl through. */
  faces: readonly string[];
  perkIcons: readonly string[];
  /** Spin the character? (Not when it's locked.) */
  character: boolean;
  /** Which perk slots spin. */
  perks: readonly boolean[];
  /** Called as each slot lands, and once more when the last one has. */
  onLand?: (slot: RevealSlot) => void;
  onDone?: () => void;
}

export class Reveal {
  /** The face the portrait shows while it spins; null when not spinning. */
  face = $state<string | null>(null);
  /** Per perk slot, the icon shown while it spins; null when not spinning. */
  perkFaces = $state.raw<readonly (string | null)[]>([]);
  /** From the start of a spin until the last slot lands. */
  active = $state(false);
  /** The slots that landed in the latest spin, for the slam and flash. */
  landed = $state.raw<ReadonlySet<RevealSlot>>(new Set());

  #timers: ReturnType<typeof setTimeout>[] = [];
  #plan: RevealPlan | null = null;
  /** The slots still spinning. Replaced, never mutated, so reads stay reactive. */
  #pending = $state.raw<ReadonlySet<RevealSlot>>(new Set());

  phase(slot: RevealSlot): Phase {
    if (this.#pending.has(slot)) return "spinning";
    return this.landed.has(slot) ? "landed" : "still";
  }

  /** Starts a spin; returns false (and does nothing) when no slot would spin. */
  start(plan: RevealPlan): boolean {
    this.#stop();
    const slots: RevealSlot[] = [];
    if (plan.character && plan.faces.length > 1) slots.push("character");
    if (plan.perkIcons.length > 1) {
      plan.perks.forEach((spins, slot) => {
        if (spins) slots.push(slot);
      });
    }
    this.landed = new Set();
    if (slots.length === 0) return false;

    this.#plan = plan;
    this.#pending = new Set(slots);
    this.active = true;
    this.#shuffle();

    const started = performance.now();
    const last = Math.max(...slots.map(landsAt));
    // Faces change quickly at first and slow down toward the last landing, like a wheel.
    const tick = () => {
      if (!this.active) return;
      this.#shuffle();
      const progress = Math.min(1, (performance.now() - started) / last);
      this.#timers.push(setTimeout(tick, 55 + 85 * progress * progress));
    };
    this.#timers.push(setTimeout(tick, 55));
    for (const slot of slots) this.#timers.push(setTimeout(() => this.#land(slot), landsAt(slot)));
    return true;
  }

  /** Lands every slot still spinning, at once. */
  finish() {
    if (!this.active) return;
    for (const slot of [...this.#pending]) this.#land(slot);
  }

  /**
   * Lands any spin and forgets what landed, for changes that aren't a full roll (a single re-roll,
   * a loadout brought back from the history), so slots they redraw don't slam in again.
   */
  settle() {
    this.finish();
    this.landed = new Set();
  }

  /** Stops without landing anything (a new roll takes over). */
  #stop() {
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers = [];
    this.#pending = new Set();
    this.active = false;
    this.face = null;
    this.perkFaces = [];
  }

  #shuffle() {
    const plan = this.#plan;
    if (!plan) return;
    this.face = this.#pending.has("character") ? pickOther(plan.faces, this.face) : null;
    this.perkFaces = plan.perks.map((_, slot) =>
      this.#pending.has(slot) ? pickOther(plan.perkIcons, this.perkFaces[slot] ?? null) : null,
    );
  }

  #land(slot: RevealSlot) {
    if (!this.#pending.has(slot)) return;
    const pending = new Set(this.#pending);
    pending.delete(slot);
    this.#pending = pending;
    if (slot === "character") this.face = null;
    else this.perkFaces = this.perkFaces.map((face, i) => (i === slot ? null : face));
    this.landed = new Set([...this.landed, slot]);
    const plan = this.#plan;
    plan?.onLand?.(slot);
    if (this.#pending.size === 0) {
      this.#stop();
      plan?.onDone?.();
    }
  }
}

function landsAt(slot: RevealSlot): number {
  return slot === "character" ? CHARACTER_LANDS_MS : (PERK_LANDS_MS[slot] ?? 1150);
}

/** A random entry, other than the current one when there's a choice. */
function pickOther(pool: readonly string[], current: string | null): string {
  if (pool.length === 1) return pool[0]!;
  let next = current;
  while (next === current) next = pool[Math.floor(Math.random() * pool.length)]!;
  return next!;
}
