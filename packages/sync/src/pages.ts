/**
 * The wiki's article pages, each kept as a copy for the runs after it.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NotFoundError } from "./fetch.ts";
import { writeFileAtomic } from "./io.ts";

export interface PageReaderOptions {
  /** Where the copies are kept. */
  folder: string;
  /** False reads only the copies. */
  online: boolean;
  fetchPage: (page: string) => Promise<string>;
  log: (message: string) => void;
}

/**
 * Returns `read(page)`: a page's HTML, or null when it can't be read and there's no copy of it.
 * After the first that can't be read, the wiki isn't asked for any other: with it down, each of
 * some fifty pages would wait through all its retries. One that it doesn't have is only skipped.
 */
export function createPageReader({ folder, online, fetchPage, log }: PageReaderOptions) {
  let asking = online;
  return async function read(page: string): Promise<string | null> {
    const copy = join(folder, `${page.replace(/[^A-Za-z0-9._-]/g, "_")}.html`);
    if (asking) {
      const html = await fetchPage(page).catch((error: unknown) => {
        if (error instanceof NotFoundError) {
          log(`The wiki has no ${page} page any more; using a copy from an earlier run, if any.`);
        } else {
          asking = false;
          log(
            `Couldn't read the wiki's ${page} page (${String(error)}); ` +
              "from here on the copies from earlier runs are used.",
          );
        }
        return null;
      });
      if (html !== null) {
        await writeFileAtomic(copy, html);
        return html;
      }
    }
    return readFile(copy, "utf8").catch(() => null);
  };
}
