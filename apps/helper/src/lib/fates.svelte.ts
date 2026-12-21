/**
 * Reading each survivor's fate from a saved scoreboard (packages/scoreboard), and learning the
 * fates from the player. The game's fate icons can't be shipped, so a fate the helper hasn't seen
 * yet is shown to the player to name, once; the samples stay on this PC in fates.json (numbers
 * only, no picture).
 */
import {
  nameFate,
  readFates,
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
      // Only the left of the picture holds the title and the fates: keeping just that (at full
      // height, which the layout scales by) saves most of the work and memory beside the game.
      const width = Math.min(full.width, Math.ceil(full.height * KEEP_WIDTH));
      part = await createImageBitmap(full, 0, 0, width, full.height);
      full.close();
      full = null;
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
    const rows = readFates(image, this.samples);
    this.board = {
      name: this.board.name,
      scoreboard: rows.length > 0,
      rows: rows.map((row) => ({ ...row, crop: crop(bitmap, row) })),
    };
  }
}

/**
 * How much of a picture's width is kept, as a share of its height: the title and the fate icons
 * end by x = 400 of 1440 (packages/scoreboard/src/board.ts), and this leaves room to spare.
 */
const KEEP_WIDTH = 480 / 1440;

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
