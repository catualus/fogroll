/**
 * End-to-end encryption between the helper and its phones. Both hold one secret, from the QR code
 * (it rides after the # of the phone link, so it never reaches a server). From it come the relay
 * room's name, the only part the relay sees, and an AES-GCM key the relay never has. The relay
 * passes sealed messages along without being able to read or forge them.
 */

const text = new TextEncoder();
const SALT = text.encode("fogroll remote v1");

/** The secret: 32 random bytes as base64url, 43 characters. */
export function newSecret(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export function isSecret(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export interface Keys {
  /** The relay room: 128 bits as hex, derived one way, so it gives nothing of the key away. */
  room: string;
  key: CryptoKey;
}

export async function deriveKeys(secret: string): Promise<Keys> {
  if (!isSecret(secret)) throw new Error("Not a Fogroll pairing secret.");
  const base = await crypto.subtle.importKey("raw", fromBase64Url(secret), "HKDF", false, [
    "deriveBits",
    "deriveKey",
  ]);
  const room = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: SALT, info: text.encode("room") },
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
  return { room: toHex(new Uint8Array(room)), key };
}

/**
 * Which way a message goes. It's bound into each sealed message, so a message to the phones can't
 * be bounced back to the helper as if a phone had sent it.
 */
export type Direction = "to-helper" | "to-phones";

/** JSON, sealed with a fresh random nonce, as base64url. */
export async function seal(
  key: CryptoKey,
  direction: Direction,
  message: unknown,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: text.encode(direction) },
    key,
    text.encode(JSON.stringify(message)),
  );
  const out = new Uint8Array(iv.length + sealed.byteLength);
  out.set(iv);
  out.set(new Uint8Array(sealed), iv.length);
  return toBase64Url(out);
}

/** The message, or undefined if it wasn't sealed with this key for this direction. */
export async function open(key: CryptoKey, direction: Direction, sealed: string): Promise<unknown> {
  try {
    const bytes = fromBase64Url(sealed);
    if (bytes.length < 12 + 16) return undefined;
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: text.encode(direction) },
      key,
      bytes.subarray(12),
    );
    return JSON.parse(new TextDecoder().decode(plain)) as unknown;
  } catch {
    return undefined;
  }
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// btoa and atob rather than Uint8Array.toBase64, which older phones lack.
export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
