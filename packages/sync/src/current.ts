/** Reads upstream's datasets, downloading no more than it has to. */
import type { Snapshot } from "@fogroll/schema";
import { normalizeDisabled, normalizeVersions } from "./normalize.ts";
import { DATASETS, RawData, type DatasetName } from "./upstream.ts";

const Small = RawData.pick({ versions: true, killswitch: true });

/**
 * Whether these two small datasets still say what they said when `snapshot` was built. What the
 * game has disabled is compared itself: upstream lists no version for it, so a perk can be
 * switched off with every version unchanged.
 */
export function isCurrent(raw: unknown, snapshot: Snapshot): boolean {
  const small = Small.safeParse(raw);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return (
    small.success &&
    same(normalizeVersions(small.data.versions), snapshot.upstreamVersions) &&
    same(normalizeDisabled(small.data.killswitch), snapshot.disabled)
  );
}

export interface Source {
  /** Asks upstream for a dataset, and saves the answer over the last one. */
  download(name: DatasetName): Promise<unknown>;
  /** The answer saved last, or null without a usable one. */
  saved(name: DatasetName): Promise<unknown>;
}

/**
 * Every dataset, in upstream's own format. The two small ones are asked for each time, the other
 * seven only when those show a change since `last`: otherwise the saved answers still hold.
 * Without a `last` snapshot it asks for everything.
 */
export async function readUpstream(
  { download, saved }: Source,
  last: Snapshot | null,
): Promise<Partial<Record<DatasetName, unknown>>> {
  // The saved answers may be newer than the last snapshot, if that sync was blocked or cut off.
  // Looked at first, as the downloads replace these two.
  const before = { versions: await saved("versions"), killswitch: await saved("killswitch") };
  const now = { versions: await download("versions"), killswitch: await download("killswitch") };
  const unchanged = last !== null && isCurrent(before, last) && isCurrent(now, last);

  const raw: Partial<Record<DatasetName, unknown>> = now;
  for (const name of DATASETS) {
    if (name in raw) continue;
    raw[name] = (unchanged ? await saved(name) : null) ?? (await download(name));
  }
  return raw;
}
