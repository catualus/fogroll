/**
 * Reading each survivor's fate from a saved scoreboard (packages/scoreboard), and learning the
 * fates from the player. The game's fate icons can't be shipped, so a fate the helper hasn't seen
 * yet is shown to the player to name, once; the samples stay on this PC in fates.json (numbers
 * only, no picture).
 */
import {
  gameArea,
  KEEP,
  nameFate,
  readFates,
  type Box,
  type Fate,
  type FateRow,
  type FateSample,
  type Rgba,
} from "@fogroll/scoreboard";
import { latestScoreboard, loadText, saveText, scoreboardPicture } from "./bridge.ts";
import { parseSamples, serializeSamples, withSample } from "./fate-samples.ts";
import { readChecked } from "./recover.ts";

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
}

export class Fates {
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

  /** Reads the icons the player has named; returns a note for them if the file was damaged. */
  async load(): Promise<string | null> {
    const checked = await readChecked("fates.json", await loadText("fates.json"), {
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
    return checked.note;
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
      this.board = { name: file, scoreboard: false, rows: [] };
      this.#reread();
      return this.board;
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
    const read = ++this.#reads;
    this.problem = null;
    if (rgba.length !== width * height * 4) return null;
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
    this.board = { name, scoreboard: false, rows: [] };
    this.#reread();
    return this.board;
  }

  /** Names survivor `row`'s icon on the last picture as `fate`, and reads the rows again. */
  async name(row: number, fate: Fate) {
    const shown = this.board?.rows.find((r) => r.row === row);
    if (!shown || !this.#image) return;
    this.samples = withSample(this.samples, nameFate(this.#image, shown, fate));
    await saveText("fates.json", serializeSamples(this.samples));
    this.#reread();
  }

  /** Drops every sample of `fate`; it's asked about again next time. */
  async forget(fate: Fate) {
    this.samples = this.samples.filter((s) => s.fate !== fate);
    await saveText("fates.json", serializeSamples(this.samples));
    this.#reread();
  }

  #reread() {
    const image = this.#image;
    const bitmap = this.#bitmap;
    if (!image || !bitmap || !this.board) return;
    const rows = readFates(image, this.samples, this.#area ?? undefined);
    this.board = {
      name: this.board.name,
      scoreboard: rows.length > 0,
      rows: rows.map((row) => ({ ...row, crop: crop(bitmap, row) })),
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
