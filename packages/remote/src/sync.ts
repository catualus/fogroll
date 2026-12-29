/**
 * Sync between your PCs and browsers, with no account. A sync code (100 random bits, typed or in a
 * link after the #) gives two things, derived one way: the name of a slot on Fogroll's relay, and
 * an AES-GCM key the relay never has. Each device keeps its own data and, now and then, meets the
 * one sealed copy in the slot:
 *
 * - what changed only here is sent;
 * - what changed only in the copy is taken;
 * - what changed in both since they last met is merged, or, for a streak, left for the person to
 *   choose.
 *
 * The copy is split into sections ("streak", "settings", "rolls"), each one app's own text, so a
 * device carries along the sections it doesn't use. The relay keeps a revision number with the
 * copy and refuses a save made over an older one, so two devices never overwrite each other
 * unseen.
 */
import { fromBase64Url, toBase64Url, toHex } from "./crypto.ts";

const text = new TextEncoder();
const SALT = text.encode("fogroll sync v1");
/** Bound into every sealed copy, so a phone message can never pass for one, nor one for it. */
const SEALED_AS = text.encode("sync copy");

/** Crockford's base32: no I, L, O or U, so nothing is misread when it's typed. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** Twenty characters of five bits each: 100 random bits. */
const CODE_LENGTH = 20;

/** A new code, in groups of four: "K7Q2-M9XD-4PLH-R8WT-2CVN". */
export function newSyncCode(): string {
  // 32 divides 256, so taking the low five bits of each byte keeps every character equally likely.
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return group(Array.from(bytes, (b) => ALPHABET[b & 31]).join(""));
}

/**
 * The code in `input` in groups of four, or null if there isn't a whole one. Takes a pasted link
 * too, and forgives case, spaces, dashes and the letters people type for 0 and 1.
 */
export function parseSyncCode(input: string): string | null {
  const fromLink = /[#&?]sync=([^&\s]+)/.exec(input)?.[1];
  let value = input;
  if (fromLink) {
    try {
      value = decodeURIComponent(fromLink);
    } catch {
      return null;
    }
  }
  const raw = value.toUpperCase().replace(/[\s-]/g, "").replaceAll("O", "0").replace(/[IL]/g, "1");
  if (raw.length !== CODE_LENGTH || [...raw].some((c) => !ALPHABET.includes(c))) return null;
  return group(raw);
}

function group(raw: string): string {
  return raw.match(/.{4}/g)!.join("-");
}

/** The link that opens the website asking to join `code`. The code stays after the #. */
export function syncLink(site: string, code: string): string {
  return `${site}/roll/#sync=${code}`;
}

export interface SyncKeys {
  /** The relay slot: 128 bits as hex, derived one way, so it gives nothing of the code away. */
  slot: string;
  key: CryptoKey;
}

export async function deriveSyncKeys(code: string): Promise<SyncKeys> {
  const canonical = parseSyncCode(code);
  if (!canonical) throw new Error("Not a Fogroll sync code.");
  const base = await crypto.subtle.importKey(
    "raw",
    text.encode(canonical.replaceAll("-", "")),
    "HKDF",
    false,
    ["deriveBits", "deriveKey"],
  );
  const slot = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: SALT, info: text.encode("slot") },
    base,
    128,
  );
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: SALT, info: text.encode("seal") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { slot: toHex(new Uint8Array(slot)), key };
}

export type SectionName = "streak" | "settings" | "rolls";

/** One app's part of the copy: its own text, and when it was saved. */
export interface Section {
  at: number;
  data: string;
}

export interface SyncDoc {
  version: 1;
  /** By name. Names this version doesn't know are kept as they are, for newer devices. */
  sections: Partial<Record<string, Section>>;
}

/** Compressed, then sealed with a fresh random nonce, as base64url. */
export async function sealDoc(key: CryptoKey, doc: SyncDoc): Promise<string> {
  const { gzip } = await gzipper();
  const packed = await gzip(text.encode(JSON.stringify(doc)));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: SEALED_AS },
    key,
    packed,
  );
  const out = new Uint8Array(iv.length + sealed.byteLength);
  out.set(iv);
  out.set(new Uint8Array(sealed), iv.length);
  return toBase64Url(out);
}

/** The copy, or undefined if it wasn't sealed with this key or isn't one. */
export async function openDoc(key: CryptoKey, sealed: string): Promise<SyncDoc | undefined> {
  // Not with the rest: when this can't be loaded, there's nothing wrong with the copy.
  const { gunzip } = await gzipper();
  try {
    const bytes = fromBase64Url(sealed);
    if (bytes.length < 12 + 16) return undefined;
    const packed = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: SEALED_AS },
      key,
      bytes.subarray(12),
    );
    const plain = await gunzip(new Uint8Array(packed));
    return parseDoc(JSON.parse(new TextDecoder().decode(plain)));
  } catch {
    return undefined;
  }
}

function parseDoc(value: unknown): SyncDoc | undefined {
  const v = value as Partial<SyncDoc> | null;
  if (v?.version !== 1 || typeof v.sections !== "object" || v.sections === null) return undefined;
  const sections: Record<string, Section> = {};
  for (const [name, s] of Object.entries(v.sections)) {
    if (typeof s?.data === "string" && typeof s.at === "number") {
      sections[name] = { at: s.at, data: s.data };
    }
  }
  return { version: 1, sections };
}

/** The browser's own gzip, or ours in the ones that have none. */
async function gzipper() {
  if (typeof CompressionStream === "undefined") return import("./gzip.ts");
  return {
    gzip: (bytes: Uint8Array<ArrayBuffer>) => squeeze(bytes, new CompressionStream("gzip")),
    gunzip: (bytes: Uint8Array<ArrayBuffer>) => squeeze(bytes, new DecompressionStream("gzip")),
  };
}

async function squeeze(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream) {
  const stream = new Blob([bytes]).stream().pipeThrough(through);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** SHA-256 of a section's text, as hex: what a device remembers of the last copy it met. */
export async function digest(data: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", text.encode(data))));
}

/** Which sealed copy this is, for the relay to compare: 128 bits of its digest. */
const printOf = async (sealed: string) => (await digest(sealed)).slice(0, 32);

/**
 * Why a sync didn't happen: no connection, a busy or full relay, an unreadable copy, or a code saved
 * on this device that can't be read just now.
 */
export class SyncError extends Error {
  readonly kind: "offline" | "busy" | "full" | "unreadable" | "unread";

  constructor(kind: SyncError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

/** Where the copy is kept. SyncSlot is the relay; tests use their own. */
export interface SlotStore {
  /** The copy and its revision, or null when there's none. */
  get(): Promise<{ rev: number; doc: SyncDoc } | null>;
  /** Saves over revision `rev` (0: there's none yet): the new revision, or the one it lost to. */
  put(rev: number, doc: SyncDoc): Promise<{ ok: true; rev: number } | { ok: false; rev: number }>;
  remove(): Promise<void>;
}

/** The copy on Fogroll's relay (apps/relay). */
export class SyncSlot implements SlotStore {
  readonly #url: string;
  readonly #key: CryptoKey;
  /**
   * The copy as last seen here. Its print (the start of its sealed text's digest) goes along with
   * every look, and the relay sends the copy again only once it's another one.
   */
  #last: { rev: number; doc: SyncDoc; print: string } | null = null;

  constructor(relay: string, keys: SyncKeys) {
    this.#url = `${relay}/sync/${keys.slot}`;
    this.#key = keys.key;
  }

  async get() {
    const last = this.#last;
    const response = await this.#fetch(last ? `${this.#url}?have=${last.print}` : this.#url);
    if (last && response.status === 204) return { rev: last.rev, doc: last.doc };
    this.#last = null;
    if (response.status === 404) return null;
    const { rev, data } = (await response.json()) as { rev: number; data: string };
    const doc = await openDoc(this.#key, data);
    if (!doc) throw new SyncError("unreadable", "The synced copy can't be read.");
    this.#last = { rev, doc, print: await printOf(data) };
    return { rev, doc };
  }

  async put(rev: number, doc: SyncDoc) {
    const data = await sealDoc(this.#key, doc);
    const response = await this.#fetch(`${this.#url}?rev=${rev}`, { method: "POST", body: data });
    const saved = (await response.json()) as { rev: number };
    if (response.status === 409) {
      this.#last = null;
      return { ok: false as const, rev: saved.rev };
    }
    this.#last = { rev: saved.rev, doc, print: await printOf(data) };
    return { ok: true as const, ...saved };
  }

  async remove() {
    this.#last = null;
    await this.#fetch(`${this.#url}/delete`, { method: "POST" });
  }

  async #fetch(url: string, init: RequestInit = {}) {
    let response: Response;
    try {
      // One that never ended would hold up every sync after it, and a deletion. Safari before 16
      // can't set such a limit: it syncs without one.
      const signal = AbortSignal.timeout?.(30_000);
      response = await fetch(url, { ...init, signal, cache: "no-store" });
    } catch {
      throw new SyncError("offline", "Can't reach Fogroll's server.");
    }
    if (response.ok || response.status === 404 || response.status === 409) return response;
    if (response.status === 507) {
      throw new SyncError("full", "Fogroll's sync storage is full. Try again later.");
    }
    throw new SyncError(
      response.status === 429 ? "busy" : "offline",
      response.status === 429
        ? "Syncing too often; trying again shortly."
        : "Fogroll's server didn't answer.",
    );
  }
}

/** One app's section, as the sync sees it. */
export interface SyncSide {
  name: SectionName;
  /** This device's data now. */
  read(): string;
  /** Whether that is nothing worth keeping yet, as on a fresh install: a synced copy replaces it. */
  empty(data: string): boolean;
  /**
   * Whether this version can read `data`. A section saved by a newer version of the app is left
   * as it is, never taken (it would read as empty) nor sent over, until this device is updated.
   */
  knows(data: string): boolean;
  /** Puts synced data in place here. */
  apply(data: string): void;
  /**
   * Both changed since they last met: the text to keep, or null to ask the person. `first` is true
   * when this device meets the section for the first time, as when it joins a code: there's no
   * shared past, only two versions. `past` is the text both had when they last met, for a side that
   * `remembers` it; null when it isn't known, as after an update from a version that didn't.
   */
  merge(local: string, remote: Section, first: boolean, past: string | null): string | null;
  /** Whether `merge` needs that text. It's kept with what the device remembers, so a small one. */
  remembers?: boolean;
  /**
   * Whether what `read` gives is also saved on this device. If it isn't, the next start has an
   * older one, which mustn't pass for a change made since and go over the copy.
   */
  stored?(): boolean | Promise<boolean>;
}

type BySection = Partial<Record<string, string>>;

/** What a device remembers of the last copy it met. */
export interface SyncPoint {
  rev: number;
  /** Each section's digest at that point. */
  base: BySection;
  /**
   * The digest of this device's own text at that point, where it isn't `base`: a newer version's
   * additions, which this one doesn't keep, are then no change made here to send back without them.
   */
  here?: BySection;
  /** The text at that point, of the sections whose merge needs it. */
  past?: BySection;
  /**
   * What was being sent, as `base` and `here` would be then. The copy can have it though this device
   * never heard so, with the connection lost before the answer: it's no other device's change.
   */
  sent?: { base: BySection; here: BySection };
}

/** A section that changed both here and elsewhere, waiting on the person. */
export interface Conflict {
  name: SectionName;
  local: string;
  remote: Section;
}

/**
 * A conflict as the person answered it. The answer counts only while what it gives up is what they
 * saw: a match played since, on either side, is another matter to ask about.
 */
export interface Choice {
  keep: "local" | "remote";
  seen: Conflict;
}

export interface SyncReport {
  point: SyncPoint;
  /** Sections this device took from the copy. */
  took: SectionName[];
  /** Sections this device saved to it. */
  sent: SectionName[];
  conflicts: Conflict[];
  /** Sections saved by a newer version than this one, left alone. */
  outdated: SectionName[];
}

export type Decision = "same" | "take" | "send" | "conflict";

/**
 * What to do with one section, from its digest here, in the copy, and when they last met (`mine`:
 * this device's own then, if it wasn't the same).
 */
export function decide(
  local: { digest: string; empty: boolean },
  remote: string | null,
  base: string | null,
  mine: string | null = base,
): Decision {
  if (remote === null) return local.empty ? "same" : "send";
  if (local.digest === remote) return "same";
  // A device that has never met this section and has nothing of its own simply takes the copy.
  if (base === null && local.empty) return "take";
  const here = local.digest !== mine;
  const there = remote !== base;
  if (here && there) return "conflict";
  if (here) return "send";
  return there ? "take" : "same";
}

/** How many times a sync starts over when another device saved first. */
const ATTEMPTS = 4;

/** What was met of each section, as a SyncPoint keeps it. */
type Met = Required<Pick<SyncPoint, "base" | "here" | "past">>;

const pointOf = (rev: number, { base, here, past }: Met, sent?: SyncPoint["sent"]): SyncPoint => ({
  rev,
  base: { ...base },
  here: { ...here },
  ...(Object.keys(past).length > 0 && { past: { ...past } }),
  ...(sent && { sent }),
});

export interface SyncOnceOptions {
  /** The conflicts the person has answered. */
  choices?: Partial<Record<SectionName, Choice>>;
  now?: () => number;
  /** Asked just before saving: once the code was given up, the copy stays as it is, or gone. */
  wanted?: () => boolean;
  /**
   * Keeps what's been met so far, with what's about to be sent: called just before each save, and
   * when this starts over having taken something. A save can fail, or its answer never come.
   */
  remember?: (point: SyncPoint) => Promise<void> | void;
}

/**
 * Meets the copy once: takes, sends and merges each side's section, then saves the copy if this
 * device changed it.
 */
export async function syncOnce(
  store: SlotStore,
  point: SyncPoint,
  sides: readonly SyncSide[],
  { choices = {}, now = Date.now, wanted = () => true, remember }: SyncOnceOptions = {},
): Promise<SyncReport> {
  const met: Met = { base: { ...point.base }, here: { ...point.here }, past: { ...point.past } };
  /** Notes in `to` that this device has met `text`, holding what `mine` is the digest of. */
  const meet = (to: Met, side: SyncSide, text: string, its: string, mine: string) => {
    to.base[side.name] = its;
    to.here[side.name] = mine;
    if (side.remembers) to.past[side.name] = text;
  };
  let { sent } = point;
  const took = new Set<SectionName>();
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const remote = await store.get();
    const rev = remote?.rev ?? 0;
    const sections = { ...remote?.doc.sections };
    /** What's met once the save lands; not before, or a lost save would look synced. */
    const pending: Met = { base: {}, here: {}, past: {} };
    const sending: SectionName[] = [];
    const conflicts: Conflict[] = [];
    const outdated: SectionName[] = [];
    let changed = false;

    for (const side of sides) {
      const local = side.read();
      const there = sections[side.name] ?? null;
      if (there && !side.knows(there.data)) {
        outdated.push(side.name);
        continue;
      }
      const localDigest = await digest(local);
      const remoteDigest = there ? await digest(there.data) : null;
      // It did arrive, though its answer never came: that's when they last met.
      if (there && remoteDigest !== null && sent?.base[side.name] === remoteDigest) {
        meet(met, side, there.data, remoteDigest, sent.here[side.name] ?? remoteDigest);
      }
      const base = met.base[side.name] ?? null;
      const decision = decide(
        { digest: localDigest, empty: side.empty(local) },
        remoteDigest,
        base,
        met.here[side.name] ?? base,
      );
      let keep: string | null;
      if (decision === "same") {
        if (there && remoteDigest !== null) {
          meet(met, side, there.data, remoteDigest, localDigest);
        }
        continue;
      } else if (decision === "take") keep = there!.data;
      else if (decision === "send") keep = local;
      else {
        const choice = choices[side.name];
        if (choice?.keep === "local" && choice.seen.remote.data === there!.data) keep = local;
        else if (choice?.keep === "remote" && choice.seen.local === local) keep = there!.data;
        else keep = side.merge(local, there!, base === null, met.past[side.name] ?? null);
        if (keep === null) {
          conflicts.push({ name: side.name, local, remote: there! });
          continue;
        }
      }
      const kept = await digest(keep);
      // Changed here while this was working (a result entered mid-sync): applying now would
      // lose it, so the attempt starts over from the new local copy.
      if (side.read() !== local) {
        changed = true;
        break;
      }
      // What this device has once it's in place: `keep`, or as much of it as this version knows.
      let mine = local;
      if (kept !== localDigest) {
        side.apply(keep);
        mine = side.read();
        took.add(side.name);
      }
      if (kept === remoteDigest) meet(met, side, keep, kept, await digest(mine));
      else {
        // Settled with the copy as it is: whatever comes of the save, what's here goes on from it.
        if (decision === "conflict") meet(met, side, there!.data, remoteDigest!, remoteDigest!);
        meet(pending, side, keep, kept, await digest(mine));
        sections[side.name] = { at: now(), data: keep };
        sending.push(side.name);
      }
    }

    if (changed) {
      if (took.size > 0) await remember?.(pointOf(rev, met, sent));
      continue;
    }
    const report = { took: [...took], sent: sending, conflicts, outdated };
    if (sending.length === 0) return { point: pointOf(rev, met), ...report };
    sent = { base: pending.base, here: pending.here };
    await remember?.(pointOf(rev, met, sent));
    if (!wanted()) return { point, ...report, sent: [] };
    const saved = await store.put(rev, { version: 1, sections });
    if (saved.ok) {
      for (const key of ["base", "here", "past"] as const) Object.assign(met[key], pending[key]);
      return { point: pointOf(saved.rev, met), ...report };
    }
    // Another device saved first: meet its copy instead.
  }
  throw new SyncError("busy", "Another device keeps syncing; trying again shortly.");
}

export type SyncStatus =
  | { state: "off" }
  | { state: "syncing" }
  | { state: "synced"; at: number }
  | { state: "failed"; message: string; kind: SyncError["kind"] };

/** What a device keeps about its sync: the code, and the last copy it met. */
export interface SyncSaved extends SyncPoint {
  code: string;
}

export function parseSyncSaved(raw: string | null): SyncSaved | null {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<SyncSaved> | null;
    const code = typeof v?.code === "string" ? parseSyncCode(v.code) : null;
    if (!code || typeof v?.rev !== "number" || typeof v.base !== "object" || !v.base) return null;
    const texts = (from: unknown): BySection | null =>
      typeof from === "object" && from !== null
        ? Object.fromEntries(Object.entries(from).filter(([, text]) => typeof text === "string"))
        : null;
    // Each missing in what versions before it saved.
    const [here, past] = [texts(v.here), texts(v.past)];
    const sent = { base: texts(v.sent?.base), here: texts(v.sent?.here) };
    return {
      code,
      rev: v.rev,
      base: texts(v.base)!,
      ...(here && { here }),
      ...(past && { past }),
      ...(sent.base && sent.here && { sent: { base: sent.base, here: sent.here } }),
    };
  } catch {
    return null;
  }
}

/** `saved` with one section's last meeting as `from` has it, or forgotten where that has none. */
function withSection(saved: SyncSaved, name: SectionName, from: SyncPoint | null): SyncSaved {
  const as = (all: BySection = {}, its: BySection = {}): BySection => {
    const { [name]: _, ...others } = all;
    return its[name] === undefined ? others : { ...others, [name]: its[name] };
  };
  return {
    ...saved,
    base: as(saved.base, from?.base),
    here: as(saved.here, from?.here),
    ...(saved.past && { past: as(saved.past, from?.past) }),
    ...(saved.sent && { sent: { base: as(saved.sent.base), here: as(saved.sent.here) } }),
  };
}

/**
 * Saved sync text with one section's last meeting forgotten, so this device counts as never
 * having met it: with nothing of its own there, it takes the copy rather than sending its empty
 * one over it. For when a device's own data was lost (its file unreadable). Text that isn't a
 * saved sync comes back as it was.
 */
export function forgetSection(raw: string | null, name: SectionName): string | null {
  const saved = parseSyncSaved(raw);
  return saved ? JSON.stringify(withSection(saved, name, null)) : raw;
}

export interface SyncerOptions {
  /** The relay's address, as for phone control: `${SITE}/relay`. */
  relay: string;
  sides: readonly SyncSide[];
  /** Rejects when what's saved can't be read, with a SyncError that says why. */
  load(): Promise<string | null>;
  save(text: string | null): Promise<void> | void;
  /**
   * Whether this is still the saved code, where other windows save too (a browser's tabs). Asked
   * around every sync, so a code given up in one isn't used or saved again by another that hasn't
   * heard of it.
   */
  stillSaved?(code: string): boolean;
  /** Called whenever the status, the code or the conflicts change. */
  changed(): void;
  /** Meets the copy this often while on, to pick up other devices' changes. */
  everyMs?: number;
  /** When false, the regular check is skipped (a hidden browser tab). */
  awake?(): boolean;
  /** Opens a slot; tests pass their own. */
  open?(keys: SyncKeys): SlotStore;
}

/** How long until a saved code that couldn't be read is tried again (ms). */
const REREAD_MS = 10_000;

/** Keeps one device in sync: its code, regular checks, and the conflicts it's waiting on. */
export class Syncer {
  saved: SyncSaved | null = null;
  status: SyncStatus = { state: "off" };
  conflicts: Conflict[] = [];
  /** Sections a newer version saved, not synced here until this one is updated. */
  outdated: SectionName[] = [];
  readonly #options: SyncerOptions;
  #store: SlotStore | null = null;
  #choices: Partial<Record<SectionName, Choice>> = {};
  #running: Promise<void> | null = null;
  #again = false;
  #soon: ReturnType<typeof setTimeout> | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(options: SyncerOptions) {
    this.#options = options;
  }

  get code(): string | null {
    return this.saved?.code ?? null;
  }

  /**
   * Reads the saved code, if any, and starts syncing with it. While it can't be read, the status
   * says so, and it's tried again every few seconds.
   */
  async start() {
    const use = this.#uses;
    this.#unread = true;
    let text: string | null;
    try {
      text = await this.#options.load();
    } catch (error) {
      if (use !== this.#uses) return;
      this.#fail(error, "unread", "The saved sync code couldn't be read.");
      this.#options.changed();
      clearTimeout(this.#soon);
      this.#soon = setTimeout(() => void this.start(), REREAD_MS);
      return;
    }
    // Stopped, or on another code, while it was read.
    if (use !== this.#uses) return;
    this.#unread = false;
    const saved = parseSyncSaved(text);
    if (saved) await this.#use(saved);
    // Also when it was on before, as when a page is left and come back to: another window gave the
    // code up in between.
    else this.#off();
  }

  /** Whether there's a saved code isn't known: it's being read, or couldn't be. */
  #unread = false;

  /**
   * Takes up what another window of this device saved since (a second browser tab): its last
   * meeting with the copy, another code, or that it stopped syncing.
   */
  async reload() {
    const saved = parseSyncSaved(await this.#options.load());
    if (saved?.code !== this.code) {
      if (saved) await this.#use(saved);
      else this.#off();
    } else if (saved && !this.#running) {
      // An older meeting would make what the other window took look like a change made here.
      this.saved = this.#kept = saved;
    }
  }

  /** Until `start`. What wasn't sent by then goes along with the first sync after it. */
  stop() {
    this.#uses++;
    this.#again = false;
    clearTimeout(this.#soon);
    clearInterval(this.#timer);
  }

  /** Counts starts and stops, so a start still awaiting when stopped doesn't go on to sync. */
  #uses = 0;

  /**
   * Starts syncing with a new code, sending this device's data. Rejects when the code can't be
   * saved: nothing was sent then, and it's as if this wasn't asked for. While it isn't known
   * whether there's a saved one, that's looked up first: it's used if there is, and this rejects
   * if it still can't be read. On a new one, this device would be out of step with the others.
   */
  async create(): Promise<string> {
    if (this.#unread) {
      await this.start();
      if (this.code !== null) return this.code;
      if (this.#unread) {
        throw new SyncError(
          "unread",
          "There may be a code here already, and a new one would replace it. Try again in a moment.",
        );
      }
    }
    const code = newSyncCode();
    await this.#use({ code, rev: 0, base: {} }, { fresh: true });
    return code;
  }

  /**
   * Joins an existing code; returns what's wrong, if it can't. Rejects when the code can't be
   * saved, as `create` does.
   */
  async join(input: string): Promise<string | null> {
    const code = parseSyncCode(input);
    if (!code)
      return "That isn't a sync code. It has 20 letters and numbers, like K7Q2-M9XD-4PLH-R8WT-2CVN.";
    const store = this.#open(await deriveSyncKeys(code));
    try {
      if (!(await store.get()))
        return "Nothing is synced under that code. Check it, or make a new one.";
    } catch (error) {
      return error instanceof SyncError ? error.message : "That code couldn't be checked.";
    }
    await this.#use({ code, rev: 0, base: {} }, { store, fresh: true });
    return null;
  }

  /** Stops syncing this device. The copy stays for the others. */
  async leave() {
    this.#off();
    await this.#options.save(null);
  }

  #off() {
    this.stop();
    this.saved = null;
    this.#store = null;
    this.conflicts = [];
    this.outdated = [];
    this.#choices = {};
    this.status = { state: "off" };
    this.#options.changed();
  }

  /**
   * Deletes the copy from the relay, then leaves. Other devices keep their own data. False if the
   * relay couldn't be asked: this device goes on as before then, with the code to try again.
   */
  async forget(): Promise<boolean> {
    const { code } = this;
    const store = this.#store;
    if (!store) return false;
    // A sync could save the copy again: one under way ends first, and no other begins.
    this.#deleting = code;
    await this.#running;
    const gone = await store.remove().then(
      () => true,
      () => false,
    );
    this.#deleting = null;
    // Unless the code was given up or changed meanwhile, as by another window.
    if (gone && this.code === code) await this.leave();
    return gone;
  }

  /** The code whose copy is being deleted. */
  #deleting: string | null = null;

  /**
   * Settles a conflict: keep this device's section or the synced one. That waits for the relay to
   * be reached, and is asked again if what it gives up has changed by then.
   */
  choose(name: SectionName, keep: "local" | "remote") {
    const seen = this.conflicts.find((c) => c.name === name);
    if (!seen) return;
    this.#choices[name] = { keep, seen };
    void this.sync();
  }

  /** What was chosen for a conflict that's still waiting to be settled. */
  chosen(name: SectionName): "local" | "remote" | null {
    return this.#choices[name]?.keep ?? null;
  }

  /** Syncs a moment after local changes stop coming. */
  soon(delayMs = 2_000) {
    if (!this.saved) return;
    clearTimeout(this.#soon);
    this.#soon = setTimeout(() => void this.sync(), delayMs);
  }

  /** Meets the copy now. One sync runs at a time; a call during one runs once more after it. */
  sync(): Promise<void> {
    if (this.#running) {
      this.#again = true;
      return this.#running;
    }
    this.#running = this.#run().finally(() => {
      this.#running = null;
      if (this.#again) {
        this.#again = false;
        void this.sync();
      }
    });
    return this.#running;
  }

  async #run() {
    const saved = this.saved;
    const store = this.#store;
    if (!saved || !store || saved.code === this.#deleting) return;
    const { sides, stillSaved } = this.#options;
    const givenUp = () => stillSaved?.(saved.code) === false;
    if (givenUp()) {
      // Not waited for: taking up another code ends with a sync, which would wait for this one.
      void this.reload();
      return;
    }
    /** As this run last left it. */
    let current = saved;
    const inUse = () => this.saved === current && !givenUp();
    /** One that can't be written is still known until this ends, and the next run writes it. */
    const remember = async (point: SyncPoint) => {
      if (!inUse()) return;
      this.saved = current = { code: saved.code, ...point };
      await this.#write(current).catch(() => {});
    };
    this.status = { state: "syncing" };
    this.#options.changed();
    try {
      const choices = { ...this.#choices };
      const report = await syncOnce(store, saved, sides, { choices, wanted: inUse, remember });
      // Left or switched codes meanwhile: this result is for a code no longer in use.
      if (!inUse()) return;
      // Each has settled its conflict, or was about another one by now.
      for (const name of Object.keys(choices) as SectionName[]) {
        if (this.#choices[name] === choices[name]) delete this.#choices[name];
      }
      this.conflicts = report.conflicts;
      this.outdated = report.outdated;
      this.status = { state: "synced", at: Date.now() };
      await remember(report.point);
    } catch (error) {
      if (this.saved !== current) return;
      this.#fail(error, "offline", "Syncing failed.");
    } finally {
      this.#options.changed();
    }
  }

  /** Says what went wrong; `kind` and `message` are for an error that doesn't say itself. */
  #fail(error: unknown, kind: SyncError["kind"], message: string) {
    const said = error instanceof SyncError ? error : { kind, message };
    this.status = { state: "failed", kind: said.kind, message: said.message };
  }

  /** What was last written or read; null when that isn't known, so it's written again. */
  #kept: SyncSaved | null = null;

  /**
   * Writes `saved`, unless that's what is kept already: most syncs find nothing new. A section that
   * isn't saved on this device itself is written as it was last met with what is.
   */
  async #write(saved: SyncSaved) {
    const kept = this.#kept?.code === saved.code ? this.#kept : null;
    let next = saved;
    for (const side of this.#options.sides) {
      const stored = side.stored?.() ?? true;
      // Not waited for when it's known at once: nothing comes in between then, as another window.
      if (!(typeof stored === "boolean" ? stored : await stored)) {
        next = withSection(next, side.name, kept);
      }
    }
    // Left, on another code, or with a newer meeting meanwhile, which is written by itself.
    if (this.saved !== saved) return;
    const text = JSON.stringify(next);
    if (kept && text === JSON.stringify(kept)) return;
    this.#kept = null;
    await this.#options.save(text);
    this.#kept = next;
  }

  #open(keys: SyncKeys): SlotStore {
    return this.#options.open?.(keys) ?? new SyncSlot(this.#options.relay, keys);
  }

  /** Syncs with a code from here on. `fresh`: made or entered just now, so it isn't saved yet. */
  async #use(saved: SyncSaved, { store, fresh }: { store?: SlotStore; fresh?: true } = {}) {
    this.stop();
    const use = this.#uses;
    this.saved = saved;
    // Nothing is sent with a code before it's saved.
    this.#store = null;
    this.conflicts = [];
    this.outdated = [];
    this.#choices = {};
    if (!fresh) {
      // On from here, so no other code is asked for while this one gets going.
      this.status = { state: "syncing" };
      this.#options.changed();
    }
    const opened = store ?? this.#open(await deriveSyncKeys(saved.code));
    // With a newer meeting by now, if another window had one.
    const now = this.saved;
    // Left, or on another code, meanwhile: that has written its own. Only stopped, one that was
    // read isn't needed either: the next start goes by what's saved then.
    if (now?.code !== saved.code || (!fresh && use !== this.#uses)) return;
    // Given up by another window, which saving it again would undo.
    if (!fresh && this.#options.stillSaved?.(saved.code) === false) return this.start();
    try {
      // One that was read too, as `load` can have left something out of it (forgetSection).
      this.#kept = null;
      await this.#write(now);
    } catch (error) {
      // One that was read is still saved, and the next sync tries again to save what's newer about
      // it. A fresh one would be gone at the next start, with other devices left on it: back to
      // what's saved instead.
      if (fresh) {
        if (use === this.#uses) {
          this.#off();
          void this.start();
        }
        throw error;
      }
    }
    // Stopped, left or on another code while it was written.
    if (use !== this.#uses) return;
    this.#unread = false;
    this.#store = opened;
    this.#options.changed();
    const every = this.#options.everyMs ?? 60_000;
    this.#timer = setInterval(() => {
      if (this.#options.awake?.() ?? true) void this.sync();
    }, every);
    await this.sync();
  }
}
