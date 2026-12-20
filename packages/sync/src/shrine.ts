/**
 * This week's Shrine of Secrets, from dbd.tricky.lol's `/api/shrine`, in Fogroll's own shape.
 */
import { Shrine } from "@fogroll/schema";
import { z } from "zod";

/** What upstream sends: perk ids with prices, and Unix times in seconds. */
const RawShrine = z.object({
  perks: z.array(z.object({ id: z.string().min(1), shards: z.number().int().nonnegative() })),
  start: z.number().int().positive(),
  end: z.number().int().positive(),
});

export interface ShrineResult {
  shrine: Shrine | null;
  /** Why some or all of it was left out. */
  warnings: string[];
}

/**
 * Turns upstream's answer into a Shrine. Perks the game data doesn't know (a perk newer than the
 * snapshot) are left out, since the site couldn't name them; with none left, there's no shrine.
 */
export function parseShrine(raw: unknown, knownPerks: ReadonlySet<string>): ShrineResult {
  const parsed = RawShrine.safeParse(raw);
  if (!parsed.success) {
    return { shrine: null, warnings: ["The shrine answer isn't in the expected shape."] };
  }
  const { perks, start, end } = parsed.data;
  const warnings: string[] = [];
  const known = perks.filter((perk) => {
    if (knownPerks.has(perk.id)) return true;
    warnings.push(`Shrine perk ${perk.id} isn't in the game data; left out.`);
    return false;
  });
  if (end <= start)
    return { shrine: null, warnings: [...warnings, "The shrine ends before it starts."] };
  const shrine = Shrine.safeParse({
    perks: known.slice(0, 4).map(({ id, shards }) => ({ id, shards })),
    start: new Date(start * 1000).toISOString(),
    end: new Date(end * 1000).toISOString(),
  });
  if (!shrine.success)
    return { shrine: null, warnings: [...warnings, "No shrine perks are left."] };
  return { shrine: shrine.data, warnings };
}
