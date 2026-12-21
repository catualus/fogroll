/**
 * Reading each survivor's fate from a saved scoreboard (packages/scoreboard), and learning the
 * fates from the player. The game's fate icons can't be shipped, so a fate the helper hasn't seen
 * yet is shown to the player to name, once; the samples stay on this PC in fates.json (numbers
 * only, no picture).
 */
import {
  boardMark,
  gameArea,
  KEEP,
  nameFate,
  readFate,
  readFates,
  withoutRivals,
  type Box,
  type Fate,
  type FateRow,
  type FateSample,
  type Rgba,
} from "@fogroll/scoreboard";
import { latestScoreboard, loadText, saveText, scoreboardPicture } from "./bridge.ts";
import { fits, parseSamples, serializeSamples, withSample } from "./fate-samples.ts";
import { readChecked, withRetries } from "./recover.ts";

export * from "./fate-samples.ts";

/** Crops are shown at this size, a little larger than the game draws them. */
const CROP = 72;

/** One survivor row as shown: the icon as a picture, and what it was read as. */
export interface ShownRow extends FateRow {
  readonly crop: string;
}

/** The last picture read. */
export interface Board {
  readonly name: string;
  /** False when the picture isn't the end scoreboard. */
  readonly scoreboard: boolean;
  readonly rows: readonly ShownRow[];
  /** Its scores, to know the same match's scoreboard again (boardMark); empty if it isn't one. */
  readonly mark: readonly number[];
}

export class Fates {
  readonly #seen: (board: Board) => void;

  /** `seen` is told of each scoreboard as it's read. */
  constructor(seen: (board: Board) => void) {
    this.#seen = seen;
  }

  samples = $state.raw<FateSample[]>([]);
  board = $state.raw<Board | null>(null);
  /** Why the last picture couldn't be read, for the player. */
  problem = $state<string | null>(null);
  /** True while a picture is being opened and read. */
  reading = $state(false);
  #image: Rgba | null = null;
  #bitmap: ImageBitmap | null = null;
  /** Where the game is in #image, which is only the left of the picture (see read). */
  #area: Box | null = null;

  /** True once fates.json is read: before that, saving would write over the icons in it. */
  #loaded = false;

  /** Reads the icons the player has named; returns a note for them if the file was damaged. */
  async load(): Promise<string | null> {
    let text: string | null;
    try {
      text = await withRetries(() => loadText("fates.json"));
    } catch (error) {
      return `Couldn't open the scoreboard icons you named (${String(error)}). Restart the helper to try again.`;
    }
    const checked = await readChecked("fates.json", text, {
      valid: (text) => {
        try {
          return Array.isArray((JSON.parse(text) as { samples?: unknown } | null)?.samples);
        } catch {
          return false;
        }
      },
      what: "scoreboard icon names",
      otherwise: "so the icons you named need naming again",
    });
    this.samples = parseSamples(checked.text);
    this.#loaded = true;
    // A picture read before the names were in.
    this.#reread();
    return checked.note;
  }

  async #save(samples: FateSample[]) {
    if (!this.#loaded) throw new Error("The icons named before aren't open. Restart the helper.");
    this.samples = samples;
    this.#reread();
    await saveText("fates.json", serializeSamples(samples));
  }

  /** Counts reads, so one that finishes after a newer one started is dropped. */
  #reads = 0;

  /** Reads saved picture `name`, or the newest; null when there's none to read. */
  async read(name?: string): Promise<Board | null> {
    const read = ++this.#reads;
    const current = () => read === this.#reads;
    this.problem = null;
    this.reading = true;
    let full: ImageBitmap | null = null;
    let part: ImageBitmap | null = null;
    try {
      const file = name ?? (await latestScoreboard());
      if (!current()) return this.board;
      if (!file) return (this.board = null);
      const bytes = await scoreboardPicture(file);
      full = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      // Where the game is: inside black bars on a screen of another shape (a 21:9 monitor).
      const area = gameAreaOf(full);
      // Only the left of the game holds the title, the fates and the scores: keeping just that
      // (at full height, which the layout scales by) saves work and memory beside the game.
      const width = Math.min(full.width - area.x, Math.ceil(area.h * KEEP));
      part = await createImageBitmap(full, area.x, 0, width, full.height);
      full.close();
      full = null;
      this.#area = { ...area, x: 0 };
      if (!current()) return this.board;
      const canvas = new OffscreenCanvas(part.width, part.height);
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(part, 0, 0);
      const pixels = context.getImageData(0, 0, part.width, part.height);
      this.#bitmap?.close();
      this.#bitmap = part;
      part = null;
      this.#image = { width: pixels.width, height: pixels.height, data: pixels.data };
      return this.#open(file);
    } catch (error) {
      if (current()) this.problem = `Couldn't read the picture. ${String(error)}`;
      return null;
    } finally {
      full?.close();
      part?.close();
      if (current()) this.reading = false;
    }
  }

  /**
   * Reads a scoreboard the watcher saw: `rgba`, the left of the game's picture from its top
   * left corner, at the game's full height. Kept in memory only, like the rows read from it.
   */
  async readPixels(
    name: string,
    width: number,
    height: number,
    rgba: Uint8Array,
  ): Promise<Board | null> {
    if (rgba.length !== width * height * 4) return null;
    const read = ++this.#reads;
    this.problem = null;
    // A saved picture still being opened gives way to this one, and no longer says when it's done.
    this.reading = false;
    const data = new Uint8ClampedArray(rgba);
    const bitmap = await createImageBitmap(new ImageData(data, width, height));
    if (read !== this.#reads) {
      bitmap.close();
      return this.board;
    }
    this.#bitmap?.close();
    this.#bitmap = bitmap;
    this.#image = { width, height, data };
    // The game's picture starts at the strip's corner; its width doesn't change the layout.
    this.#area = { x: 0, y: 0, w: Math.round((height * 16) / 9), h: height };
    return this.#open(name);
  }

  /** Reads the picture now held (#image, #bitmap and #area) as the last one, `name`. */
  #open(name: string): Board {
    this.board = { name, scoreboard: false, rows: [], mark: [] };
    this.#reread();
    if (this.board.scoreboard) this.#seen(this.board);
    return this.board;
  }

  /** Names survivor `row`'s icon on the last picture as `fate`, and reads the rows again. */
  async name(row: number, fate: Fate) {
    const shown = this.board?.rows.find((r) => r.row === row);
    if (!shown || !this.#image) return;
    const others = withoutRivals(this.#image, shown.box, fate, this.samples);
    await this.#save(withSample(others, nameFate(this.#image, shown, fate)));
  }

  /**
   * Learns the last picture's icons from who escaped (`escaped`: row numbers), as "escaped" or
   * "died"; an icon already read that way teaches nothing new. False, with nothing learned, when
   * the answer can't be right: two rows with the same icon ticked differently.
   */
  async learnEscapes(escaped: readonly number[]): Promise<boolean> {
    const image = this.#image;
    if (!image || !this.board) return false;
    const area = this.#area ?? undefined;
    const rows = this.board.rows.filter((r) => r.marked);
    let samples: FateSample[] = this.samples;
    for (const row of rows) {
      // Read again each time: rows often share an icon, and one sample of it is enough.
      const now = { ...row, read: readFate(image, row.box, samples) };
      if (fits(now, escaped)) continue;
      const fate = escaped.includes(row.row) ? "escaped" : "died";
      const others = withoutRivals(image, row.box, fate, samples);
      samples = withSample(others, nameFate(image, row, fate));
    }
    const after = readFates(image, samples, area);
    if (after.some((r) => r.marked && r.read && !fits(r, escaped))) return false;
    if (samples !== this.samples) await this.#save(samples);
    return true;
  }

  /** Drops every sample of `fate`; it's asked about again next time. */
  async forget(fate: Fate) {
    await this.#save(this.samples.filter((s) => s.fate !== fate));
  }

  #reread() {
    const image = this.#image;
    const bitmap = this.#bitmap;
    if (!image || !bitmap || !this.board) return;
    const area = this.#area ?? undefined;
    const rows = readFates(image, this.samples, area);
    this.board = {
      name: this.board.name,
      scoreboard: rows.length > 0,
      rows: rows.map((row) => ({ ...row, crop: crop(bitmap, row) })),
      mark: rows.length > 0 ? boardMark(image, area) : [],
    };
  }
}

/** Bars are looked for on a copy this many times smaller: a few pixels' error, a small read. */
const AREA_SCALE = 4;

/**
 * Where the game is in `full` (gameArea), looked for on a smaller copy drawn pixel for pixel, so a
 * bar's edge stays sharp. The whole picture when there are no bars.
 */
function gameAreaOf(full: ImageBitmap): Box {
  const whole = { x: 0, y: 0, w: full.width, h: full.height };
  const w = Math.floor(full.width / AREA_SCALE);
  const h = Math.floor(full.height / AREA_SCALE);
  if (w < 16 || h < 9) return whole;
  const canvas = new OffscreenCanvas(w, h);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingEnabled = false;
  context.drawImage(full, 0, 0, w, h);
  const area = gameArea({ width: w, height: h, data: context.getImageData(0, 0, w, h).data });
  if (area.w === w && area.h === h) return whole;
  return {
    x: area.x * AREA_SCALE,
    y: area.y * AREA_SCALE,
    w: area.w * AREA_SCALE,
    h: area.h * AREA_SCALE,
  };
}

/** The row's icon, cut out and drawn at CROP × CROP, as a data URL for an <img>. */
function crop(bitmap: ImageBitmap, row: FateRow): string {
  const canvas = document.createElement("canvas");
  canvas.width = CROP;
  canvas.height = CROP;
  const context = canvas.getContext("2d")!;
  const { x, y, w, h } = row.box;
  context.drawImage(bitmap, x, y, w, h, 0, 0, CROP, CROP);
  return canvas.toDataURL("image/png");
}
