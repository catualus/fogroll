/**
 * Reading a saved file that might be damaged (a crash or power cut mid-save, or a bad edit).
 *
 * A damaged file is never saved over: saving keeps the file on disk as the backup, so the first
 * save after a bad read would replace the good backup with the damaged file. Instead it's renamed
 * aside (kept, never deleted), and the copy from before its last save takes its place if that
 * one reads.
 */
import { loadBackup, saveText, setAside, type HelperFile } from "./bridge.ts";

export interface Checked {
  /** The text to use: the file's, the backup's, or null to start from defaults. */
  text: string | null;
  /** What happened, for the player; null when the file read fine (or wasn't there). */
  note: string | null;
}

export interface CheckOptions {
  /** Whether the text is one this helper wrote and can read. */
  valid(text: string): boolean;
  /** What the file holds, for the note: "settings", "sync code". */
  what: string;
  /** What happens without it, for the note: "so the defaults are back". */
  otherwise: string;
}

export async function readChecked(
  name: HelperFile,
  text: string | null,
  options: CheckOptions,
): Promise<Checked> {
  if (text === null || options.valid(text)) return { text, note: null };
  const backup = await loadBackup(name).catch(() => null);
  const aside = await setAside(name).then(
    () => true,
    () => false,
  );
  const kept = aside ? " The damaged file is kept beside it, renamed." : "";
  if (backup !== null && options.valid(backup)) {
    // Put back now, so the file is whole again even if nothing changes before the next start.
    void saveText(name, backup).catch(() => {});
    return {
      text: backup,
      note: `The saved ${options.what} couldn't be read, so the copy from before its last save is back.${kept}`,
    };
  }
  return {
    text: null,
    note: `The saved ${options.what} couldn't be read, and there's no copy to go back to, ${options.otherwise}.${kept}`,
  };
}

/** Runs `read`, trying again after a short wait when it fails, up to three times more. */
export async function withRetries<T>(read: () => Promise<T>, waits = [200, 500, 1000]): Promise<T> {
  for (const wait of waits) {
    try {
      return await read();
    } catch {
      await new Promise((done) => setTimeout(done, wait));
    }
  }
  return read();
}

/** Text that parses as JSON with a version this helper knows. */
export function versioned(...versions: number[]) {
  return (text: string): boolean => {
    try {
      const value = JSON.parse(text) as { version?: unknown } | null;
      return typeof value?.version === "number" && versions.includes(value.version);
    } catch {
      return false;
    }
  };
}
