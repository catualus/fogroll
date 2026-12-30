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

export const OfferingOverrides = z.looseObject({
  /** Offerings that can't be used anymore. */
  retired: z.array(z.string()),
  /** Offerings that only come with an event. */
  event: z.array(z.string()),
  /** Points offerings for both sides that aren't an event's. */
  permanent: z.array(z.string()),
});
export type OfferingOverrides = z.infer<typeof OfferingOverrides>;

export const PerkOverrides = z.looseObject({
  /** Perk id → its name as a general perk, for those without its character, which left the stores. */
  generalNames: z.record(z.string(), z.string().min(1)),
  /** Perk id → its categories, for those upstream gives none. */
  categories: z.record(z.string(), z.array(z.string().min(1)).min(1)),
});
export type PerkOverrides = z.infer<typeof PerkOverrides>;

/** What the game calls a status effect or a key in one language, for its perk texts. */
export const LanguageWords = z.object({
  /** The mark this language's texts write decimals with. */
  decimal: z.enum([".", ","]),
  /** As in TextOverrides, but every one needs its word here. */
  inputs: z.record(z.string(), z.string().min(1)),
  keywords: z.record(z.string(), z.string().min(1)),
});
export type LanguageWords = z.infer<typeof LanguageWords>;

export const WordOverrides = z.looseObject({
  /** By language code. */
  languages: z.record(z.string(), LanguageWords),
});

export interface Overrides {
  text: TextOverrides;
  licensing: LicensingOverrides;
  offerings: OfferingOverrides;
  perks: PerkOverrides;
  words: Readonly<Record<string, LanguageWords>>;
}

/** The files the data depends on; the sync rebuilds it when one is edited. */
export const OVERRIDE_FILES = [
  "text.json",
  "licensing.json",
  "words.json",
  "offerings.json",
  "perks.json",
] as const;

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

export async function loadOverrides(dir: string): Promise<Overrides> {
  const [text, licensing, words, offerings, perks] = await Promise.all(
    OVERRIDE_FILES.map((file) => readJson(join(dir, file))),
  );
  return {
    text: TextOverrides.parse(text),
    licensing: LicensingOverrides.parse(licensing),
    offerings: OfferingOverrides.parse(offerings),
    perks: PerkOverrides.parse(perks),
    words: WordOverrides.parse(words).languages,
  };
}
