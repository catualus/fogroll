/**
 * A build as a picture, to paste into a chat or share from a phone: the character in their side's
 * light, the perks as a chain of tiles beside them, and what they carry below. It's drawn here, in
 * the browser, from what the page has already, so nothing is sent anywhere.
 */
import type { Rarity, Role } from "@fogroll/schema";
import { largePortrait } from "@fogroll/schema/portraits";
import { breakName, type Place } from "./lines.ts";

type Shape = "diamond" | "square" | "hexagon";

/** An item, power, add-on or offering, or its empty slot, which has no rarity. */
interface Carried {
  shape: Shape;
  name: string;
  rarity: Rarity | null;
  icon: string | null;
}

export interface PictureOf {
  role: Role;
  character: string;
  /** Null when there's no art, or licensed art is switched off. */
  portrait: string | null;
  /** What the challenge came to, if there was one. */
  challenge: string | null;
  /** Null for a slot a challenge left empty. */
  perks: readonly ({ name: string; icon: string | null } | null)[];
  /** The item or power, the two add-ons and the offering. */
  extras: readonly Carried[];
  /** The language of the names. */
  lang: string;
}

/** Chats show pictures smaller than they are, so everything has to be readable at half size. */
const WIDTH = 1100;
const HEIGHT = 700;
/** Only the light and the fog come closer to an edge. */
const MARGIN = 46;
/** Where both columns end, with the address and the lowest tiles. */
const FLOOR = 654;

/** The theme's colours (packages/theme/theme.css). */
export const COLORS = {
  paper: "#0e1316",
  rule: "#2c373d",
  ink: "#e8e3d8",
  quiet: "#a3b1b6",
  accent: "#f2a541",
  stain: "#e0564b",
  "stain-text": "#f07468",
};
export const RARITIES: Record<Rarity, string> = {
  common: "#774639",
  uncommon: "#358b34",
  rare: "#326ece",
  veryrare: "#7d3fb8",
  visceral: "#c21f4f",
  none: "#4a5a62",
};

/** The display font, with its Russian letters from where theme.css gets them. */
function display(weight: 600 | 700, size: number, lang = "en"): string {
  return lang === "ru"
    ? `condensed ${weight} ${size}px "Barlow Condensed", Bahnschrift, sans-serif-condensed, "Arial Narrow", system-ui, sans-serif`
    : `${weight} ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
}
const serif = (size: number) => `${size}px "Spectral", Georgia, serif`;

/** The site's fog (theme.css): wide banks of noise. */
export const FOG = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="520"><filter id="f" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.0035 0.009" numOctaves="4" seed="7" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.66 0 0 0 0 0.73 0 0 0 0 0.76 0 0 0 1.6 -0.62"/></filter><rect width="900" height="520" filter="url(#f)"/></svg>`,
)}`;

type Context = CanvasRenderingContext2D;

function surface(width: number, height: number): [HTMLCanvasElement, Context] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext("2d")!];
}

/** Writes on a canvas, the names in their language. */
class Pen {
  readonly ctx: Context;
  readonly #lang: string;

  constructor(ctx: Context, lang: string) {
    this.ctx = ctx;
    this.#lang = lang;
  }

  /** Some words from `x` on. Returns where they end. */
  write(words: string, x: number, y: number, font: string, color: string): number {
    const { ctx } = this;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(words, x, y);
    return x + ctx.measureText(words).width;
  }

  /** A name in one line or more, as large as fits its place. `whole` as for `breakName`. */
  fit(name: string, weight: 600 | 700, place: Place, whole = false) {
    const { ctx } = this;
    const lang = this.#lang;
    // Asian letters fill their square, so at the same size they'd look far bigger than the others.
    const scale = /^(ja|ko|zh)/.test(lang) ? 0.87 : 1;
    ctx.font = display(weight, 100, lang);
    const measure = (words: string) => ctx.measureText(words).width / 100;
    const { text, size } = breakName(name, { lang, whole }, measure, {
      ...place,
      size: place.size * scale,
      leading: place.leading / scale,
    });
    return { text, size, step: (size * place.leading) / scale, font: display(weight, size, lang) };
  }

  /** A name beside its tile, its middle at `y`. */
  beside(name: string, x: number, y: number, place: Place, color: string) {
    const { text, size, step, font } = this.fit(name, 600, place);
    const first = y - ((text.length - 1) * step) / 2 + size * 0.35;
    text.forEach((line, i) => this.write(line, x, first + i * step, font, color));
  }
}

/** `share` of one colour and the rest of the other. */
function mix(one: string, other: string, share: number): string {
  const parts = (color: string) =>
    [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  const [a, b] = [parts(one), parts(other)];
  return `rgb(${a.map((part, i) => Math.round(part * share + b[i]! * (1 - share))).join(" ")})`;
}

/** A tile's outline around a point, `r` from it to the corners, or to a square's sides. */
function outline(ctx: Context, shape: Shape, x: number, y: number, r: number) {
  ctx.beginPath();
  if (shape === "square") ctx.rect(x - r, y - r, 2 * r, 2 * r);
  else {
    const corners = shape === "diamond" ? 4 : 6;
    for (let i = 0; i < corners; i++) {
      const angle = (2 * Math.PI * i) / corners;
      ctx.lineTo(x + r * Math.cos(angle), y + r * Math.sin(angle));
    }
    ctx.closePath();
  }
}

/** A tile as in the bloodweb: its colour glows from the middle, in a rim lit from above. */
function tile(ctx: Context, shape: Shape, x: number, y: number, r: number, color: string) {
  const glow = ctx.createRadialGradient(x, y - r * 0.12, 0, x, y - r * 0.12, r * 1.05);
  glow.addColorStop(0, mix(color, "#0b0e10", 0.82));
  glow.addColorStop(1, mix(color, "#07090a", 0.34));
  outline(ctx, shape, x, y, r);
  ctx.fillStyle = glow;
  ctx.fill();

  // Inside the outline only: half of the line is cut off.
  const lit = ctx.createLinearGradient(x, y - r, x, y + r);
  lit.addColorStop(0, "rgb(255 255 255 / 0.3)");
  lit.addColorStop(0.5, "rgb(255 255 255 / 0.08)");
  lit.addColorStop(0.5, "rgb(0 0 0 / 0.3)");
  lit.addColorStop(1, "rgb(0 0 0 / 0.6)");
  ctx.save();
  ctx.clip();
  ctx.lineWidth = 5;
  ctx.strokeStyle = lit;
  ctx.stroke();
  ctx.restore();

  outline(ctx, shape, x, y, r + 2.5);
  ctx.lineWidth = 5;
  ctx.strokeStyle = mix(color, "#9aa9af", 0.55);
  ctx.stroke();
  outline(ctx, shape, x, y, r + 0.5);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgb(0 0 0 / 0.8)";
  ctx.stroke();
}

function emptyTile(ctx: Context, shape: Shape, x: number, y: number, r: number) {
  outline(ctx, shape, x, y, r);
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = mix(COLORS.rule, COLORS.quiet, 0.75);
  ctx.stroke();
  ctx.restore();
}

/** Leaves of a layer what a gradient covers. Each stop is where, and how much stays there. */
function fade(ctx: Context, gradient: CanvasGradient, stops: readonly [number, number][]) {
  for (const [at, stays] of stops) gradient.addColorStop(at, `rgb(0 0 0 / ${stays})`);
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

/** The bust, going over into the dark at its feet. */
function bust(portrait: HTMLImageElement | null, side: number): HTMLCanvasElement {
  const [canvas, ctx] = surface(side, side);
  if (portrait) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(portrait, 0, 0, side, side);
  } else {
    // The figure of Portrait.svelte.
    ctx.save();
    ctx.scale(side / 80, side / 80);
    ctx.translate(8, 16);
    ctx.fillStyle = mix(COLORS.rule, COLORS.paper, 0.8);
    ctx.fill(new Path2D("M44 25a12 12 0 1 1-24 0 12 12 0 0 1 24 0"));
    ctx.fill(new Path2D("M8 64c0-15 10.7-24 24-24s24 9 24 24z"));
    ctx.restore();
  }
  fade(ctx, ctx.createLinearGradient(0, 0, 0, side), [
    [0.62, 1],
    [1, 0],
  ]);
  return canvas;
}

/** A bank of fog that gets thicker from one height to another. */
function fogBank(
  ctx: Context,
  fog: HTMLImageElement,
  { x, from, to, alpha }: { x: number; from: number; to: number; alpha: number },
) {
  const [canvas, layer] = surface(WIDTH, HEIGHT);
  layer.drawImage(fog, x, 0, 1300, 751);
  fade(layer, layer.createLinearGradient(0, from, 0, to), [
    [0, 0],
    [1, alpha],
  ]);
  ctx.drawImage(canvas, 0, 0);
}

type Loaded = HTMLImageElement | null;

async function load(url: string | null): Promise<Loaded> {
  if (!url) return null;
  const image = new Image();
  image.src = url;
  // One that doesn't come leaves its place empty, as on the page.
  return image.decode().then(
    () => image,
    () => null,
  );
}

/**
 * How long the portrait's larger file may take. A phone's page rarely has it yet, and can only open
 * the share menu within a few seconds of the tap.
 */
const PATIENCE = 2500;

/** The portrait from its larger file, or else from the usual one, which the page has already. */
async function loadPortrait(url: string | null): Promise<Loaded> {
  if (!url) return null;
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), PATIENCE));
  return (await Promise.race([load(largePortrait(url)), late])) ?? load(url);
}

/** The night with its light and fog, and the character standing in it. */
function paintScene(ctx: Context, light: string, portrait: Loaded, fog: Loaded) {
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const glow = ctx.createRadialGradient(248, 270, 0, 248, 270, 440);
  glow.addColorStop(0, `${light}8c`);
  glow.addColorStop(0.5, `${light}30`);
  glow.addColorStop(1, `${light}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  // The fog is behind them and, at their feet, before them too.
  if (fog) fogBank(ctx, fog, { x: 0, from: 80, to: 620, alpha: 0.3 });
  ctx.drawImage(bust(portrait, 480), 8, 18);
  if (fog) fogBank(ctx, fog, { x: -180, from: 330, to: 660, alpha: 0.24 });
}

/** Who they are, over the fog at their feet, and where the picture is from. */
function paintWords(pen: Pen, { role, character, challenge }: PictureOf) {
  const place = { width: 420, height: 170, size: 88, leading: 0.92 };
  const { text, size, step, font } = pen.fit(character, 700, place, true);
  const top = 598 - (text.length - 1) * step;
  text.forEach((line, i) => pen.write(line, MARGIN - 2, top + i * step, font, COLORS.ink));

  const y = top - size * 0.7 - 18;
  const [side, color] =
    role === "killer" ? ["Killer", COLORS["stain-text"]] : ["Survivor", COLORS.accent];
  const end = pen.write(side, MARGIN, y, display(600, 32), color);
  if (challenge) pen.write(challenge, end + 14, y, `italic ${serif(26)}`, COLORS.ink);

  const past = pen.write("fogroll.catualus.dev", MARGIN, FLOOR, display(600, 30), COLORS.accent);
  pen.write("Unofficial fan project", past + 16, FLOOR, serif(20), COLORS.quiet);
}

/** The perks, a chain of tiles from corner to corner. */
function paintPerks(pen: Pen, perks: PictureOf["perks"], icons: readonly Loaded[]) {
  const x = 548;
  const words = x + 78;
  const place = { width: WIDTH - MARGIN - words, height: 96, size: 44, leading: 1.02 };
  perks.forEach((perk, i) => {
    const y = 93 + i * 106;
    if (perk) {
      tile(pen.ctx, "diamond", x, y, 46, RARITIES.veryrare);
      const icon = icons[i];
      if (icon) pen.ctx.drawImage(icon, x - 52, y - 52, 104, 104);
      pen.beside(perk.name, words, y, place, COLORS.ink);
    } else {
      emptyTile(pen.ctx, "diamond", x, y, 46);
      pen.beside("Empty slot", words, y, { ...place, size: 38 }, COLORS.quiet);
    }
  });
}

/** What they carry: the item or power over the offering, and beside them the add-ons. */
function paintExtras(pen: Pen, extras: readonly Carried[], icons: readonly Loaded[]) {
  const places = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const;
  extras.forEach(({ shape, name, rarity }, i) => {
    const [column, row] = places[i]!;
    const x = 532 + column * 284;
    const y = FLOOR - 111 + row * 78;
    // A hexagon is lower than it's wide.
    const r = shape === "hexagon" ? 34 : 29;
    if (rarity === null) emptyTile(pen.ctx, shape, x, y, r);
    else tile(pen.ctx, shape, x, y, r, RARITIES[rarity]);
    const icon = icons[i];
    if (icon) pen.ctx.drawImage(icon, x - 33, y - 33, 66, 66);
    const place = { width: 190, height: 70, size: 28, leading: 1.02 };
    pen.beside(name, x + 48, y, place, rarity === null ? COLORS.quiet : COLORS.ink);
  });
}

/**
 * Whether what's drawn here can be read again. Browsers that keep sites from telling people apart
 * may give back noise instead, until they're told to trust one with it.
 */
function readable(): boolean {
  const [, ctx] = surface(8, 1);
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 8, 1);
  const { data } = ctx.getImageData(0, 0, 8, 1);
  // Others change it by a shade, which nobody sees.
  return data.every((value, i) => Math.abs(value - (i % 4 === 3 ? 255 : 128)) < 8);
}

/** PNG is what can be copied. A JPEG is made far sooner, and a fifth of the size. */
export type PictureType = "image/png" | "image/jpeg";

/** Fails with a "SecurityError" where the browser doesn't let the site read what it draws. */
export async function drawBuild(build: PictureOf, type: PictureType): Promise<Blob> {
  // Before anything else, as such a browser only asks about it right in a click.
  if (!readable()) throw new DOMException("The canvas can't be read", "SecurityError");

  const { lang, perks, extras } = build;
  // The picture's own words are in English, whatever the names are in.
  const names = [
    "Unofficial",
    build.character,
    ...[...perks, ...extras].map((one) => one?.name),
  ].join(" ");
  const [portrait, fog, perkIcons, extraIcons] = await Promise.all([
    loadPortrait(build.portrait),
    load(FOG),
    Promise.all(perks.map((perk) => load(perk?.icon ?? null))),
    Promise.all(extras.map((extra) => load(extra.icon))),
    // A font comes in several files, for the letters it's needed for.
    ...[display(600, 10, lang), display(700, 10, lang), serif(10), `italic ${serif(10)}`].map(
      (font) => document.fonts.load(font, names).catch(() => {}),
    ),
  ]);

  const [canvas, ctx] = surface(WIDTH, HEIGHT);
  // Japanese and Chinese share letters, but draw some of them differently. A canvas only knows its
  // language in the page, so it's there while it's drawn on, unseen.
  canvas.lang = lang;
  canvas.hidden = true;
  document.body.append(canvas);
  try {
    const pen = new Pen(ctx, lang);
    paintScene(ctx, build.role === "killer" ? COLORS.stain : COLORS.accent, portrait, fog);
    paintWords(pen, build);
    paintPerks(pen, perks, perkIcons);
    paintExtras(pen, extras, extraIcons);
  } finally {
    canvas.remove();
  }
  return await new Promise((resolve, reject) => {
    const done = (blob: Blob | null) =>
      blob ? resolve(blob) : reject(new Error("The browser made no picture"));
    canvas.toBlob(done, type, 0.92);
  });
}
