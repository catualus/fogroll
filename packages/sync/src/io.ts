import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** Writes via a temporary file and a rename, so a crash never leaves a half-written snapshot. */
export async function writeFileAtomic(path: string, content: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  await writeFile(temporary, content); // strings as UTF-8
  await replace(temporary, path);
}

/** What Windows says when it can't replace a file that something has open. */
const IN_USE = ["EPERM", "EACCES", "EBUSY"];

/**
 * Moves a file over another. On Windows that fails while anything reads the old one, as virus
 * scanners do with a file just written, so it's tried again for a second or two.
 */
async function replace(temporary: string, path: string): Promise<void> {
  for (let wait = 20; ; wait *= 2) {
    try {
      await rename(temporary, path);
      return;
    } catch (error) {
      if (wait > 1000 || !IN_USE.includes((error as NodeJS.ErrnoException).code ?? "")) {
        await rm(temporary, { force: true });
        throw error;
      }
      await sleep(wait);
    }
  }
}

export function toJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** Returns the parsed file, or null if it doesn't exist. */
export async function readJsonIfExists(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
