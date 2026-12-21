/**
 * Draws the helper's icon at every size Windows asks for, all our own art (no game art):
 * a perk-slot diamond with a bevelled rim, a fire burning inside it and fog drifting across.
 *
 *   node apps/helper/scripts/icon.ts
 *
 * Large sizes get the full drawing. At 32 pixels and under, detail turns to mush, so those get a
 * bolder mark drawn for the size: a thick rim, a simple two-tone flame and one fog line.
 *
 * Writes src-tauri/icons/: icon.ico (16 to 256), and the PNGs tauri.conf.json lists.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const OUT = join(import.meta.dirname, "..", "src-tauri", "icons");

const DIAMOND = (c: number, r: number) =>
  `M${c} ${c - r - 4} L${c + r} ${c - 4} L${c} ${c + r - 4} L${c - r} ${c - 4}Z`;

/** The full drawing, on a 256 grid. */
const DETAILED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="night" cx="128" cy="150" r="170" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#2b2116"/>
      <stop offset="0.38" stop-color="#151c20"/>
      <stop offset="1" stop-color="#080b0d"/>
    </radialGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.14"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.02"/>
    </linearGradient>
    <linearGradient id="rim" x1="0.15" y1="0" x2="0.85" y2="1">
      <stop offset="0" stop-color="#fffaf0"/>
      <stop offset="0.45" stop-color="#e2dccd"/>
      <stop offset="1" stop-color="#8f8a7e"/>
    </linearGradient>
    <linearGradient id="rimShade" x1="0.85" y1="0" x2="0.15" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.35"/>
    </linearGradient>
    <linearGradient id="slot" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0e1417"/>
      <stop offset="1" stop-color="#1d272c"/>
    </linearGradient>
    <radialGradient id="glow" cx="128" cy="138" r="78" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#f2a541" stop-opacity="0.62"/>
      <stop offset="0.5" stop-color="#e0702b" stop-opacity="0.18"/>
      <stop offset="1" stop-color="#e0702b" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="flame" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#d9482a"/>
      <stop offset="0.5" stop-color="#f2a541"/>
      <stop offset="1" stop-color="#ffd58a"/>
    </linearGradient>
    <linearGradient id="heart" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#fff6dc"/>
      <stop offset="0.6" stop-color="#ffd27a"/>
      <stop offset="1" stop-color="#f8bb66"/>
    </linearGradient>
    <linearGradient id="wisp" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#c4ced2" stop-opacity="0"/>
      <stop offset="0.25" stop-color="#c4ced2" stop-opacity="0.95"/>
      <stop offset="0.75" stop-color="#c4ced2" stop-opacity="0.95"/>
      <stop offset="1" stop-color="#c4ced2" stop-opacity="0"/>
    </linearGradient>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="7"/>
    </filter>
    <filter id="haze" x="-50%" y="-200%" width="200%" height="500%">
      <feGaussianBlur stdDeviation="3.5"/>
    </filter>
    <filter id="inset" x="-10%" y="-10%" width="120%" height="120%">
      <feGaussianBlur stdDeviation="5"/>
    </filter>
    <clipPath id="inside"><path d="${DIAMOND(128, 76)}"/></clipPath>
  </defs>

  <!-- The tile: night, warmed where the fire is, with a faint lit edge. -->
  <rect x="6" y="6" width="244" height="244" rx="56" fill="url(#night)"/>
  <rect x="7" y="7" width="242" height="242" rx="55" fill="none" stroke="url(#edge)" stroke-width="2"/>

  <!-- The slot's rim, lit from the top left. -->
  <path d="${DIAMOND(128, 100)}" fill="url(#rim)"/>
  <path d="${DIAMOND(128, 100)}" fill="url(#rimShade)"/>
  <path d="${DIAMOND(128, 88)}" fill="#3a3732" opacity="0.6"/>

  <!-- Inside the slot: dark, the fire's glow, an inner shadow under the rim. -->
  <path d="${DIAMOND(128, 84)}" fill="url(#slot)"/>
  <g clip-path="url(#inside)">
    <path d="${DIAMOND(128, 84)}" fill="url(#glow)"/>
    <path d="${DIAMOND(128, 84)}" fill="none" stroke="#000" stroke-width="16" opacity="0.7" filter="url(#inset)"/>
    <!-- Fog lying low in the slot, lit from above by the fire. -->
    <ellipse cx="104" cy="176" rx="58" ry="11" fill="#8d9a9f" opacity="0.35" filter="url(#haze)"/>
    <ellipse cx="156" cy="186" rx="52" ry="10" fill="#8d9a9f" opacity="0.3" filter="url(#haze)"/>
  </g>

  <!-- The fire: a glow, the flame with a lick to one side, and its white-hot heart. -->
  <path d="M128 64 C141 86 162 101 162 130 C162 151 147 166 128 166 C109 166 94 151 94 130 C94 115 101 105 108 97 C110 110 116 117 123 120 C118 101 121 83 128 64Z"
    fill="#f2a541" opacity="0.7" filter="url(#soft)"/>
  <path d="M128 64 C141 86 162 101 162 130 C162 151 147 166 128 166 C109 166 94 151 94 130 C94 115 101 105 108 97 C110 110 116 117 123 120 C118 101 121 83 128 64Z"
    fill="url(#flame)"/>
  <path d="M129 101 C138 116 146 126 146 141 C146 153 138 161 128 161 C118 161 111 153 111 142 C111 129 121 119 129 101Z"
    fill="url(#heart)"/>
  <ellipse cx="128" cy="148" rx="8" ry="10" fill="#fffdf6" opacity="0.85" filter="url(#haze)"/>

  <!-- Fog drifting across the front, as in the mark: soft wisps over a haze. -->
  <ellipse cx="128" cy="190" rx="104" ry="14" fill="#9aa8ad" opacity="0.28" filter="url(#haze)"/>
  <g fill="none" stroke="url(#wisp)" stroke-linecap="round">
    <path d="M30 181 C52 172 78 186 104 177 S128 171 136 175" stroke-width="8"/>
    <path d="M146 178 C164 170 190 184 226 174" stroke-width="7"/>
    <path d="M62 199 C88 191 112 205 140 196 S176 190 196 197" stroke-width="8"/>
  </g>
</svg>`;

/** The bold mark for 32 pixels and under, on the same grid. */
const SMALL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="night" cx="128" cy="150" r="170" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#241d15"/>
      <stop offset="0.5" stop-color="#121a1e"/>
      <stop offset="1" stop-color="#0a0e10"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="256" height="256" rx="52" fill="url(#night)"/>
  <path d="${DIAMOND(128, 104)}" fill="#1b2428" stroke="#efe9dc" stroke-width="22" stroke-linejoin="round"/>
  <path d="M128 66 C146 92 162 106 162 134 C162 154 147 168 128 168 C109 168 94 154 94 134 C94 106 110 92 128 66Z" fill="#f2a541"/>
  <path d="M128 112 C138 126 145 134 145 146 C145 157 137 163 128 163 C119 163 111 157 111 146 C111 134 118 126 128 112Z" fill="#ffd98f"/>
  <rect x="46" y="186" width="164" height="18" rx="9" fill="#b3bfc3"/>
</svg>`;

async function png(svg: string, size: number): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: Math.max(72, (72 * size) / 256) * 2 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** An .ico holding one PNG per size, as Windows has read since Vista. */
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt8(0, at + 2);
    header.writeUInt8(0, at + 3);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((image) => image.data)]);
}

const art = (size: number) => png(size <= 32 ? SMALL : DETAILED, size);

const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const images = await Promise.all(sizes.map(async (size) => ({ size, data: await art(size) })));
await writeFile(join(OUT, "icon.ico"), ico(images));
await writeFile(join(OUT, "32x32.png"), await art(32));
await writeFile(join(OUT, "128x128.png"), await art(128));
await writeFile(join(OUT, "128x128@2x.png"), await art(256));
await writeFile(join(OUT, "icon.png"), await art(512));
if (process.argv.includes("--sheet")) {
  // Every size side by side, on the dark and light taskbar, to look over.
  const shown = [16, 24, 32, 48, 64, 128, 256];
  const width = shown.reduce((sum, s) => sum + s + 24, 24);
  const row = async (background: string, top: number) =>
    Promise.all(
      shown.map(async (size, i) => ({
        input: await art(size),
        left: 24 + shown.slice(0, i).reduce((sum, s) => sum + s + 24, 0),
        top: top + (256 - size),
      })),
    ).then((layers) => ({ background, layers }));
  const dark = await row("#202020", 24);
  const light = await row("#f3f3f3", 304);
  await sharp({
    create: { width, height: 584, channels: 3, background: "#202020" },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg width="${width}" height="280"><rect width="100%" height="100%" fill="${light.background}"/></svg>`,
        ),
        top: 304,
        left: 0,
      },
      ...dark.layers,
      ...light.layers,
    ])
    .png()
    .toFile(join(process.argv[process.argv.indexOf("--sheet") + 1] ?? ".", "icon-sheet.png"));
}
console.log(`icon.ico: ${sizes.join(", ")}`);
