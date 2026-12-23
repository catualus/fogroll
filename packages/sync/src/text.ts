/**
 * Turns upstream perk description templates into safe, display-ready HTML.
 *
 * Templates contain three kinds of placeholder:
 *   {Tunable.S02P03.HasteDuration}   a number, looked up in the perk's tunables (per tier)
 *   {Keyword.Haste}                  a status effect, rendered as <em>Haste</em>
 *   {Input.ActivatableButton1}       a key prompt, rendered with a label from overrides/text.json
 *
 * Anything that can't be resolved becomes "?" and is reported, so a maintainer can add the value
 * to overrides/text.json instead of the site showing a raw template.
 */
import sanitizeHtml from "sanitize-html";
import type { TextOverrides } from "./overrides.ts";

const PLACEHOLDER = /\{([A-Za-z]+)\.([^{}]+)\}/g;

/** The only markup a description may carry after rendering. */
export const ALLOWED_TAGS = ["b", "em", "br", "ul", "li"] as const;

export interface RenderResult {
  html: string;
  /** Placeholders that had no value, e.g. `{Tunable.S13P03.RequiredFallHeight}`. */
  unresolved: string[];
}

export function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 100) / 100);
}

/** `[8, 10, 12]` → `8/10/12`; identical tiers collapse to one value. */
export function formatTiers(values: readonly number[]): string {
  const formatted = values.map(formatNumber);
  const first = formatted[0];
  if (first === undefined) return "?";
  return formatted.every((v) => v === first) ? first : formatted.join("/");
}

/** `DeepWound` → `Deep Wound`, `undetectable` → `Undetectable`. */
export function humanize(identifier: string): string {
  const spaced = identifier.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * No-break spaces, wide and narrow. Upstream has them between words here and there, five in a row
 * at times, and a line that can't break there runs out of a narrow card.
 */
const NO_BREAK = /[\u00a0\u202f]/g;

export function sanitizeDescription(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [...ALLOWED_TAGS],
    allowedAttributes: {},
    disallowedTagsMode: "discard",
  })
    .replace(NO_BREAK, " ")
    .trim();
}

export function renderDescription(
  template: string,
  tunables: Readonly<Record<string, readonly number[]>> | null,
  overrides: TextOverrides,
): RenderResult {
  const unresolved: string[] = [];
  const byKey = new Map(
    Object.entries(tunables ?? {}).map(([key, values]) => [key.toLowerCase(), values]),
  );

  const filled = template.replace(PLACEHOLDER, (whole, kind: string, rest: string) => {
    const override = overrides.placeholders[`${kind}.${rest}`];
    if (override !== undefined) return escapeHtml(override);

    switch (kind) {
      case "Tunable": {
        // "S02P03.HasteDuration" → "hasteduration"; the key is always the last segment.
        const key = (rest.split(".").at(-1) ?? rest).toLowerCase();
        const values = byKey.get(key);
        if (!values || values.length === 0) {
          unresolved.push(whole);
          return "?";
        }
        return formatTiers(values);
      }
      case "Keyword":
        return `<em>${escapeHtml(overrides.keywords[rest] ?? humanize(rest))}</em>`;
      case "Input": {
        const label = overrides.inputs[rest];
        if (label === undefined) unresolved.push(whole);
        return `<em>${escapeHtml(label ?? humanize(rest))}</em>`;
      }
      default:
        unresolved.push(whole);
        return "?";
    }
  });

  return { html: sanitizeDescription(filled), unresolved };
}

/**
 * Upstream marks text it couldn't localize with `@#` (e.g. `@#DLC_Omelet_SHORT_NAME`) and
 * sometimes leaves format slots (`Boots of {0}`). Returns null for such names.
 *
 * A few names hold a no-break space ("Repressed\u00a0Alliance"), so they'd run out of a narrow
 * card instead of taking a second line. Any white space becomes one ordinary space.
 */
export function cleanName(name: string | null | undefined): string | null {
  if (name == null) return null;
  const clean = name.replace(/\s+/g, " ").trim();
  if (clean === "" || clean.startsWith("@#") || /\{\d+\}/.test(clean)) return null;
  return clean;
}
