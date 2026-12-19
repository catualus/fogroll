/**
 * Hand-maintained corrections that live in packages/sync/overrides/. They are the only place a
 * maintainer should need to touch when a new chapter ships.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

export const TextOverrides = z.looseObject({
  /** Full placeholder (without braces) → text, e.g. "Tunable.S13P03.RequiredFallHeight": "4". */
  placeholders: z.record(z.string(), z.string()),
  /** Input name → label, e.g. "ActivatableButton1": "Ability 1 button". */
  inputs: z.record(z.string(), z.string()),
  /** Keyword name → display text, when humanizing the name isn't right. */
  keywords: z.record(z.string(), z.string()),
});
export type TextOverrides = z.infer<typeof TextOverrides>;

export const LicensingOverrides = z.looseObject({
  /** DLC ids whose characters are third-party IP (compared case-insensitively). */
  licensedDlc: z.array(z.string()),
  /** DLC ids reviewed and confirmed as Behaviour's own (original) content. */
  originalDlc: z.array(z.string()),
  /** Character ids that are licensed even though their DLC isn't (or they have none). */
  licensedCharacters: z.array(z.string()),
});
export type LicensingOverrides = z.infer<typeof LicensingOverrides>;

export interface Overrides {
  text: TextOverrides;
  licensing: LicensingOverrides;
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

export async function loadOverrides(dir: string): Promise<Overrides> {
  const [text, licensing] = await Promise.all([
    readJson(join(dir, "text.json")),
    readJson(join(dir, "licensing.json")),
  ]);
  return {
    text: TextOverrides.parse(text),
    licensing: LicensingOverrides.parse(licensing),
  };
}
