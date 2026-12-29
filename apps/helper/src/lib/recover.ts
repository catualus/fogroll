/**
 * Reading a saved file that might be damaged (a crash or power cut mid-save, or a bad edit), and
 * saving one that Windows might not let us write (a full disk, a program holding it).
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
  /** The text is an `older` copy: some of what was saved since is missing. */
  older?: true;
}

export interface CheckOptions {
  /** Whether the text is one this helper wrote and can read. */
  valid(text: string): boolean;
  /** What the file holds, for the note: "settings", "sync code". */
  what: string;
  /** What happens without it, for the note: "so the defaults are back". */
  otherwise: string;
  /** Copies kept for longer, newest first, for when the one from before the last save fails too. */
  older?: () => Promise<readonly { day: string; text: string }[]>;
}

/** "2026-12-22", as the Rust side names a daily copy, as people write a day. */
export function dayName(day: string): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(year, month - 1, date));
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
  const older = await options.older?.().catch(() => []);
  const copy = older?.find((c) => options.valid(c.text));
  if (copy) {
    void saveText(name, copy.text).catch(() => {});
    return {
      text: copy.text,
      note: `The saved ${options.what} couldn't be read, so the copy from the start of ${dayName(copy.day)} is back.${kept}`,
      older: true,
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

/** Why a file couldn't be saved, in Windows' own words without their number, for a message. */
export function whyNot(error: unknown): string {
  return String(error).replace(/\.? \(os error \d+\)$/, "");
}

/** How long after a failed save it's tried once more (ms). */
const RETRY = 5000;

export interface Saver {
  save(text: string): void;
  /** Whether the newest text is on disk: once its save under way is through, retries left aside. */
  stored(): Promise<boolean>;
}

/**
 * Makes what saves `name` after every change. A save that fails is tried once more a few seconds
 * later, and only when that fails too does `failed` say why. Once there's a newer change, an older
 * one's failure doesn't matter: the newer one holds all of it, and has a save of its own.
 */
export function saver(name: HelperFile, failed: (why: string) => void): Saver {
  let newest = 0;
  let last = Promise.resolve(true);
  return {
    save(text) {
      const id = ++newest;
      const save = (retry: boolean): Promise<boolean> =>
        saveText(name, text).then(
          () => true,
          (error: unknown) => {
            if (id !== newest) return false;
            if (retry) {
              setTimeout(() => {
                if (id === newest) last = save(false);
              }, RETRY);
            } else failed(whyNot(error));
            return false;
          },
        );
      last = save(true);
    },
    stored: () => last,
  };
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
