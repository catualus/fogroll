/** Whether the last snapshot is still right, from the two small datasets asked for each day. */
import type { Manifest, Snapshot } from "@fogroll/schema";
import { normalizeDisabled, normalizeVersions } from "./normalize.ts";
import type { RawData } from "./upstream.ts";

/**
 * True when nothing changed upstream or in the overrides since `previous` was built. What the
 * game has disabled is compared itself: upstream lists no version for it, so a perk can be
 * switched off with every version unchanged.
 */
export function isCurrent(
  raw: Pick<RawData, "versions" | "killswitch">,
  previous: { snapshot: Snapshot; manifest: Manifest },
  overridesHash: string,
): boolean {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return (
    same(normalizeVersions(raw.versions), previous.snapshot.upstreamVersions) &&
    same(normalizeDisabled(raw.killswitch), previous.snapshot.disabled) &&
    previous.manifest.overridesHash === overridesHash
  );
}
