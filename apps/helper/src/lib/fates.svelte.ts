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

  async load() {
    this.samples = parseSamples(await loadText("fates.json"));
  }

  /** Reads saved picture `name`, or the newest; null when there's none to read. */
  async read(name?: string): Promise<Board | null> {
    this.problem = null;
    this.reading = true;
    try {
      const file = name ?? (await latestScoreboard());
      if (!file) return (this.board = null);
      const bytes = await scoreboardPicture(file);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height);
      this.#bitmap?.close();
      this.#bitmap = bitmap;
      this.#image = { width: pixels.width, height: pixels.height, data: pixels.data };
      this.board = { name: file, scoreboard: false, rows: [] };
      this.#reread();
      return this.board;
    } catch (error) {
      this.problem = `Couldn't read the picture. ${String(error)}`;
      return null;
    } finally {
      this.reading = false;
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
