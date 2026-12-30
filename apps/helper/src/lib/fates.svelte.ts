/**
 * Reading each survivor's fate from a saved scoreboard (packages/scoreboard), and learning the
 * fates from the player. The game's fate icons can't be shipped, so a fate the helper hasn't seen
 * yet is shown to the player to name, once; the samples stay on this PC in fates.json (numbers
 * only, no picture).
 */
import {
  boardMark,
  fateStrip,
  findBoard,
  gameArea,
  KEEP,
  nameFate,
  readFate,
  readFates,
  rereadFates,
  withoutRivals,
  type Box,
  type Fate,
  type FateRow,
  type FateSample,
  type Rgba,
} from "@fogroll/scoreboard";
import {
  latestScoreboard,
  loadText,
  saveText,
  scoreboardPicture,
  type SeenScoreboard,
} from "./bridge.ts";
import {
  asSaid,
  fits,
  parseSamples,
  serializeSamples,
  withSample,
  type Answers,
} from "./fate-samples.ts";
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
  /** The player's own row: a survivor's (0–3) or the killer's (4); null when it isn't clear. */
  readonly me: number | null;
  /** What's kept of the picture: the strip its rows' boxes are in, to name and read again. */
  readonly icons: Rgba | null;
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
    try {
      const file = name ?? (await latestScoreboard());
      if (!current()) return this.board;
      if (!file) return (this.board = null);
      const bytes = await scoreboardPicture(file);
      full = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      if (!current()) return this.board;
      // Where the game is: inside black bars on a screen of another shape (a 21:9 monitor).
      const area = gameAreaOf(full);
      // Only the left of the game holds the title, the fates and the scores: reading just that
      // (at full height, which the layout scales by) saves work and memory beside the game.
      const width = Math.min(full.width - area.x, Math.ceil(area.h * KEEP));
      const canvas = new OffscreenCanvas(width, full.height);
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(full, -area.x, 0);
      const { data, height } = context.getImageData(0, 0, width, full.height);
      return this.#open(file, { width, height, data }, { ...area, x: 0 });
    } catch (error) {
      if (current()) this.problem = `Couldn't read the picture. ${String(error)}`;
      return null;
    } finally {
      full?.close();
      if (current()) this.reading = false;
    }
  }

  /**
   * Reads a scoreboard the watcher saw: `rgba`, the left of the game's picture from its top
   * left corner, at the game's full height. Never saved.
   */
  readPixels(
    name: string,
    { width, height, across }: Pick<SeenScoreboard, "width" | "height" | "across">,
    rgba: Uint8Array,
  ): Board | null {
    if (rgba.length !== width * height * 4) return null;
    // A saved picture still being opened gives way to this one, and no longer says when it's done.
    this.#reads++;
    this.problem = null;
    this.reading = false;
    const area = { x: 0, y: 0, w: across, h: height };
    return this.#open(name, { width, height, data: rgba }, area);
  }

  /**
   * Reads `image`, with the game at `area` in it, as the last picture, `name`. Only the icons are
   * kept of it: at 4K the rest is 14 MB, held beside the game until the next match's.
   */
  #open(name: string, image: Rgba, area: Box): Board {
    const found = findBoard(image, area);
    const strip = found && fateStrip(image, readFates(image, found, this.samples));
    this.board = {
      name,
      scoreboard: found !== null,
      rows: strip ? withCrops(strip.image, strip.rows) : [],
      mark: found ? boardMark(image, found) : [],
      me: found?.me ?? null,
      icons: strip?.image ?? null,
    };
    if (found) this.#seen(this.board);
    return this.board;
  }

  /** Names survivor `row`'s icon on the last picture as `fate`, and reads the rows again. */
  async name(row: number, fate: Fate) {
    const { icons, rows } = this.board ?? {};
    const shown = rows?.find((r) => r.row === row);
    if (!shown || !icons) return;
    const others = withoutRivals(icons, shown.box, fate, this.samples);
    await this.#save(withSample(others, nameFate(icons, shown, fate)));
  }

  /** A picture's rows, by the names there are now: it may have been read before some were given. */
  rowsOf({ icons, rows }: Board, samples: readonly FateSample[] = this.samples): ShownRow[] {
    return icons ? rereadFates(icons, rows, samples) : [...rows];
  }

  /** The samples there'd be with what's `said` of a picture's icons learned. */
  #taught({ icons, rows }: Board, said: Answers): FateSample[] {
    let samples: FateSample[] = this.samples;
    for (const row of rows) {
      const fate = said.get(row.row);
      if (!icons || !row.marked || !fate) continue;
      // Read again each time: rows often share an icon, and one sample of it is enough.
      if (fits({ ...row, read: readFate(icons, row.box, samples) }, fate)) continue;
      const others = withoutRivals(icons, row.box, fate, samples);
      samples = withSample(others, nameFate(icons, row, fate));
    }
    return samples;
  }

  /** A picture's rows as they'd read with what's `said` learned: the same icon goes for all. */
  suppose(board: Board, said: Answers): ShownRow[] {
    return asSaid(this.rowsOf(board, this.#taught(board, said)), said);
  }

  /**
   * Learns a picture's icons from what's `said` of them; one that reads so already teaches nothing
   * new. False, with nothing learned, when it can't be right: two rows with the same icon, said to
   * mean different things.
   */
  async learn(board: Board, said: Answers): Promise<boolean> {
    const samples = this.#taught(board, said);
    const after = this.rowsOf(board, samples);
    if (after.some((r) => r.read && said.has(r.row) && !fits(r, said.get(r.row)!))) return false;
    if (samples !== this.samples) await this.#save(samples);
    return true;
  }

  /** Drops every sample of `fate`; it's asked about again next time. */
  async forget(fate: Fate) {
    await this.#save(this.samples.filter((s) => s.fate !== fate));
  }

  /** Reads the last picture's icons again, by the names there are now. */
  #reread() {
    if (this.board) this.board = { ...this.board, rows: this.rowsOf(this.board) };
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

/** `rows` with each one's icon cut out of `image` at CROP × CROP, as a data URL for an <img>. */
function withCrops(image: Rgba, rows: readonly FateRow[]): ShownRow[] {
  const [whole, context] = canvasOf(image.width, image.height);
  const data = Uint8ClampedArray.from(image.data);
  context.putImageData(new ImageData(data, image.width, image.height), 0, 0);
  return rows.map((row) => {
    const [cropped, context] = canvasOf(CROP, CROP);
    const { x, y, w, h } = row.box;
    context.drawImage(whole, x, y, w, h, 0, 0, CROP, CROP);
    return { ...row, crop: cropped.toDataURL("image/png") };
  });
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext("2d")!] as const;
}
