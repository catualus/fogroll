/**
 * gzip for browsers that have none (no CompressionStream: Safari before 16.4, Firefox before 113).
 * sync.ts loads this only there. It reads whatever other devices packed (RFC 1951 and 1952), and
 * writes with deflate's fixed codes, which every one of them reads: a fifth or so larger than theirs.
 */

/** The bits that follow a length's or a distance's code, to say which of its values it is. */
const lengthBits = (code: number) => (code < 8 || code === 28 ? 0 : (code >> 2) - 1);
const distanceBits = (code: number) => (code < 4 ? 0 : (code >> 1) - 1);

/** The first value of each code: as far on from the one before as that one's bits reach. */
function firsts(first: number, codes: number, bits: (code: number) => number): number[] {
  const values = [first];
  for (let code = 1; code < codes; code++) values.push(values[code - 1]! + 2 ** bits(code - 1));
  return values;
}
/** The last is the longest there is, and has a code to itself. */
const LENGTHS = [...firsts(3, 28, lengthBits), 258];
const DISTANCES = firsts(1, 30, distanceBits);

/** The code that `value` falls under. */
function codeFor(value: number, firstValues: number[]): number {
  let code = firstValues.length - 1;
  while (firstValues[code]! > value) code--;
  return code;
}

function crc32(bytes: Uint8Array): number {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** Where a gzip's content begins, after a header with nothing optional in it, and what's after it. */
const HEAD = 10;
const TAIL = 8;

export function gzip(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  // A byte takes nine bits at most.
  const out = new Uint8Array(HEAD + Math.ceil((bytes.length * 9) / 8) + 4 + TAIL);
  out.set([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255]);
  let at = HEAD;
  let held = 0;
  let count = 0;
  const put = (value: number, bits: number) => {
    held |= value << count;
    for (count += bits; count >= 8; count -= 8) {
      out[at++] = held;
      held >>>= 8;
    }
  };
  /** Codes go in from their highest bit, unlike all else. */
  const putCode = (code: number, bits: number) => {
    for (let bit = bits - 1; bit >= 0; bit--) put((code >> bit) & 1, 1);
  };
  const putSymbol = (symbol: number) => {
    if (symbol < 144) putCode(0x30 + symbol, 8);
    else if (symbol < 256) putCode(0x190 + symbol - 144, 9);
    else if (symbol < 280) putCode(symbol - 256, 7);
    else putCode(0xc0 + symbol - 280, 8);
  };

  // Where the same three bytes stood last (by a hash of them), and before each of those places.
  const latest = new Int32Array(1 << 15).fill(-1);
  const before = new Int32Array(bytes.length);
  const hash = (i: number) =>
    ((bytes[i]! << 10) ^ (bytes[i + 1]! << 5) ^ bytes[i + 2]!) & (latest.length - 1);

  // The only block, with the fixed codes.
  put(0b011, 3);
  for (let i = 0; i < bytes.length;) {
    const most = Math.min(258, bytes.length - i);
    let length = 0;
    let distance = 0;
    let from = most < 3 ? -1 : latest[hash(i)]!;
    for (let tries = 0; from >= 0 && i - from <= 32_768 && tries < 64; tries++) {
      let same = 0;
      while (same < most && bytes[from + same] === bytes[i + same]) same++;
      if (same > length) {
        length = same;
        distance = i - from;
      }
      from = before[from]!;
    }
    if (length < 3) {
      length = 1;
      putSymbol(bytes[i]!);
    } else {
      const long = codeFor(length, LENGTHS);
      putSymbol(257 + long);
      put(length - LENGTHS[long]!, lengthBits(long));
      const far = codeFor(distance, DISTANCES);
      putCode(far, 5);
      put(distance - DISTANCES[far]!, distanceBits(far));
    }
    for (const next = i + length; i < next; i++) {
      if (i + 2 >= bytes.length) continue;
      const key = hash(i);
      before[i] = latest[key]!;
      latest[key] = i;
    }
  }
  putSymbol(256);
  // What's left of the last byte.
  put(0, 7);

  const tail = new DataView(out.buffer, at);
  tail.setUint32(0, crc32(bytes), true);
  tail.setUint32(4, bytes.length, true);
  return out.slice(0, at + TAIL);
}

/** A code for each symbol, from how long each one's is: how many have each length, and in order. */
function codesOf(lengths: ArrayLike<number>) {
  const counts = new Uint16Array(16);
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]!]!++;
  counts[0] = 0;
  const next = new Uint16Array(17);
  for (let length = 1; length < 16; length++) next[length + 1] = next[length]! + counts[length]!;
  const symbols = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbols[next[lengths[i]!]!++] = i;
  return { counts, symbols };
}
type Codes = ReturnType<typeof codesOf>;

const FIXED = [
  codesOf(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))),
  codesOf(new Array(30).fill(5)),
] as const;
/** In which order the lengths of the codes for a block's own codes come. */
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Throws when `packed` was cut short or changed, or isn't gzip. */
export function gunzip(packed: Uint8Array): Uint8Array<ArrayBuffer> {
  const damaged = () => new Error("Not a whole gzip.");
  const end = packed.length - TAIL;
  if (end < HEAD || packed[0] !== 0x1f || packed[1] !== 0x8b || packed[2] !== 8 || packed[3]) {
    throw damaged();
  }
  const tail = new DataView(packed.buffer, packed.byteOffset + end);
  const size = tail.getUint32(4, true);
  // More than deflate can make of so little.
  if (size > packed.length * 1032) throw damaged();
  const out = new Uint8Array(size);
  let to = 0;

  let at = HEAD;
  let held = 0;
  let count = 0;
  const take = (bits: number) => {
    for (; count < bits; count += 8) {
      if (at >= end) throw damaged();
      held |= packed[at++]! << count;
    }
    const value = held & ((1 << bits) - 1);
    held >>>= bits;
    count -= bits;
    return value;
  };
  const takeSymbol = ({ counts, symbols }: Codes) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length < 16; length++) {
      code |= take(1);
      const many = counts[length]!;
      if (code < first + many) return symbols[index + code - first]!;
      index += many;
      first = (first + many) << 1;
      code <<= 1;
    }
    throw damaged();
  };
  const takeCodes = () => {
    const literals = take(5) + 257;
    const all = literals + take(5) + 1;
    const own = new Uint8Array(19);
    for (let i = 0, given = take(4) + 4; i < given; i++) own[ORDER[i]!] = take(3);
    const codes = codesOf(own);
    const lengths: number[] = [];
    while (lengths.length < all) {
      const symbol = takeSymbol(codes);
      if (symbol < 16) {
        lengths.push(symbol);
        continue;
      }
      const length = symbol === 16 ? (lengths[lengths.length - 1] ?? 0) : 0;
      let times = symbol === 16 ? take(2) + 3 : symbol === 17 ? take(3) + 3 : take(7) + 11;
      while (times--) lengths.push(length);
    }
    return [codesOf(lengths.slice(0, literals)), codesOf(lengths.slice(literals, all))] as const;
  };

  for (let last = 0; !last;) {
    last = take(1);
    const kind = take(2);
    if (kind === 0) {
      // As it was, from the next whole byte on: its length, that again upside down, and the bytes.
      held = 0;
      count = 0;
      const length = take(16);
      take(16);
      if (at + length > end || to + length > size) throw damaged();
      out.set(packed.subarray(at, at + length), to);
      at += length;
      to += length;
      continue;
    }
    if (kind === 3) throw damaged();
    const [literals, distances] = kind === 1 ? FIXED : takeCodes();
    for (let symbol; (symbol = takeSymbol(literals)) !== 256;) {
      if (symbol < 256) {
        out[to++] = symbol;
        continue;
      }
      const long = symbol - 257;
      const length = LENGTHS[long]! + take(lengthBits(long));
      const far = takeSymbol(distances);
      const from = to - DISTANCES[far]! - take(distanceBits(far));
      for (let i = 0; i < length; i++) out[to++] = out[from + i]!;
    }
  }
  // Whatever else went wrong on the way shows here.
  if (at !== end || to !== size || crc32(out) !== tail.getUint32(0, true)) throw damaged();
  return out;
}
