/**
 * Converts validated upstream data into Fogroll's snapshot format.
 *
 * This is the only module that knows how dbd.tricky.lol shapes its data. Problems are logged as
 * issues rather than thrown, so one run reports everything that's wrong at once.
 */
import {
  Rarity,
  Role,
  SCHEMA_VERSION,
  type Addon,
  type Character,
  type DisabledEntry,
  type Dlc,
  type GameMap,
  type Item,
  type Offering,
  type Perk,
  type Power,
  type Snapshot,
} from "@fogroll/schema";
import { IssueLog } from "./issues.ts";
import type { Overrides } from "./overrides.ts";
import { cleanName, renderDescription } from "./text.ts";
import { VERSIONED_DATASETS, type RawData } from "./upstream.ts";

export interface NormalizeResult {
  snapshot: Snapshot;
  log: IssueLog;
}

const byNaturalKey = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** Builds a record with keys in a stable order, so snapshots diff cleanly. */
function sortedRecord<T>(entries: Iterable<[string, T]>): Record<string, T> {
  return Object.fromEntries([...entries].sort(([a], [b]) => byNaturalKey(a, b)));
}

/** Compares dotted version strings numerically: 10.3.2 > 10.3.0 > 9.1.2. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return Number.isNaN(diff) ? a.localeCompare(b) : diff;
  }
  return 0;
}

/**
 * The versions of the lists the snapshot is made from. Upstream has more (cosmetics, the rift), and
 * those changing alone is nothing new here.
 */
export function normalizeVersions(raw: RawData["versions"]): Snapshot["upstreamVersions"] {
  return sortedRecord(
    VERSIONED_DATASETS.flatMap((name) => {
      const v = raw[name];
      return v ? [[name, { version: v.version, lastUpdate: v.lastupdate }] as const] : [];
    }),
  );
}

export function normalizeDisabled(raw: RawData["killswitch"]): DisabledEntry[] {
  return raw.map((k) => ({ id: k.item, type: k.type })).sort((a, b) => byNaturalKey(a.id, b.id));
}

export function normalize(
  raw: RawData,
  overrides: Overrides,
  now: Date,
  log: IssueLog = new IssueLog(),
): NormalizeResult {
  const parseRole = (value: string | null, context: string): Role | null => {
    const parsed = Role.safeParse(value);
    if (parsed.success) return parsed.data;
    log.error("role.unknown", `${context}: unknown role "${value}"`);
    return null;
  };
  /**
   * The role and rarity of an add-on, item or offering; null when upstream has a word for one that
   * isn't known here. Nothing else needs that entry, so only it is left out, and the rest of the
   * update goes on. If upstream renames one that many have, the collection shrinks too much to pass
   * the integrity checks.
   */
  const parseKind = (
    { role, rarity }: { role: string | null; rarity: string },
    context: string,
  ): { role: Role | null; rarity: Rarity } | null => {
    const kind = { role: Role.nullable().safeParse(role), rarity: Rarity.safeParse(rarity) };
    if (kind.role.success && kind.rarity.success) {
      return { role: kind.role.data, rarity: kind.rarity.data };
    }
    if (!kind.role.success) log.warn("role.new", `${context}: unknown role "${role}"; left out`);
    if (!kind.rarity.success)
      log.warn("rarity.new", `${context}: unknown rarity "${rarity}"; left out`);
    return null;
  };

  // DLC ids are referenced with inconsistent letter case upstream (e.g. "SUSHI_CHPTR40" vs
  // "Sushi_CHPTR40", "Applepie" vs "ApplePie"), so links resolve case-insensitively.
  const dlcIdByLower = new Map(Object.keys(raw.dlc).map((id) => [id.toLowerCase(), id]));
  const resolveDlc = (id: string | null, context: string): string | null => {
    if (id === null) return null;
    const canonical = dlcIdByLower.get(id.toLowerCase());
    if (canonical === undefined) log.warn("dlc.unknown", `${context}: unknown DLC "${id}"`);
    return canonical ?? null;
  };

  const licensedDlc = new Set(overrides.licensing.licensedDlc.map((id) => id.toLowerCase()));
  const originalDlc = new Set(overrides.licensing.originalDlc.map((id) => id.toLowerCase()));
  const licensedCharacters = new Set(overrides.licensing.licensedCharacters);

  // --- DLC -----------------------------------------------------------------------------------
  const dlc = new Map<string, Dlc>();
  for (const [id, d] of Object.entries(raw.dlc)) {
    const name = cleanName(d.name);
    const lower = id.toLowerCase();
    if (licensedDlc.has(lower) && originalDlc.has(lower)) {
      log.error("licensing.conflict", `DLC "${id}" is listed as both licensed and original`);
    } else if (!licensedDlc.has(lower) && !originalDlc.has(lower)) {
      log.warn(
        "licensing.unreviewed-dlc",
        `DLC "${id}" (${name ?? "no name"}) isn't classified in overrides/licensing.json, so its characters are treated as licensed; add it to licensedDlc or originalDlc`,
      );
    }
    dlc.set(id, {
      id,
      name,
      steamAppId: d.steamid,
      releasedAt: d.time ? new Date(d.time * 1000).toISOString().slice(0, 10) : null,
    });
  }
  for (const listed of [...overrides.licensing.licensedDlc, ...overrides.licensing.originalDlc]) {
    if (!dlcIdByLower.has(listed.toLowerCase())) {
      log.warn("licensing.unknown-dlc", `overrides/licensing.json lists unknown DLC "${listed}"`);
    }
  }

  // --- Characters ----------------------------------------------------------------------------
  const characters = new Map<string, Character>();
  /** Upstream's internal code names (e.g. "Witch" for The Hag), lowercased, to killer ids. */
  const killerByCodename = new Map<string, string>();
  for (const [id, c] of Object.entries(raw.characters)) {
    if (c.role === "killer") killerByCodename.set(c.id.toLowerCase(), id);
  }
  const { names } = overrides.characters;
  for (const listed of Object.keys(names)) {
    if (!Object.hasOwn(raw.characters, listed)) {
      log.warn(
        "character.unknown-listed",
        `overrides/characters.json lists unknown character "${listed}"`,
      );
    }
  }
  for (const [id, c] of Object.entries(raw.characters)) {
    const context = `character ${id} (${c.name ?? c.id})`;
    const role = parseRole(c.role, context);
    const upstreamName = cleanName(c.name);
    const name = upstreamName ?? names[id] ?? null;
    if (name === null) {
      log.error(
        "character.no-name",
        `${context}: no usable name; if it has one in the game, add it to overrides/characters.json`,
      );
    } else if (upstreamName === null) {
      log.warn(
        "character.name-listed",
        `${context}: no name upstream; "${name}" is from overrides/characters.json`,
      );
    }
    if (role === null || name === null) continue;

    const dlcId = resolveDlc(c.dlc, context);
    // Fail safe: a character from any DLC not confirmed as Behaviour's own counts as licensed.
    const fromUnconfirmedDlc = c.dlc !== null && !originalDlc.has((dlcId ?? c.dlc).toLowerCase());
    characters.set(id, {
      id,
      name,
      role,
      difficulty: c.difficulty ?? "none",
      portraitAsset: c.image,
      perkIds: c.perks ?? [],
      powerId: role === "killer" ? c.item : null,
      dlcId,
      licensed: licensedCharacters.has(id) || fromUnconfirmedDlc,
    });
  }

  // --- Perks ---------------------------------------------------------------------------------
  const perks = new Map<string, Perk>();
  const { generalNames, categories } = overrides.perks;
  for (const listed of new Set([...Object.keys(generalNames), ...Object.keys(categories)])) {
    if (!Object.hasOwn(raw.perks, listed)) {
      log.warn("perk.unknown-listed", `overrides/perks.json lists unknown perk "${listed}"`);
    }
  }
  for (const [id, p] of Object.entries(raw.perks)) {
    const context = `perk ${id} (${p.name})`;
    const role = parseRole(p.role, context);
    const name = cleanName(p.name);
    if (name === null) log.error("perk.no-name", `${context}: no usable name`);
    if (role === null || name === null) continue;

    let ownerId: string | null = null;
    if (p.character !== null && p.character >= 0) {
      ownerId = String(p.character);
      if (!(ownerId in raw.characters)) {
        log.error("perk.unknown-owner", `${context}: owner character ${ownerId} doesn't exist`);
      }
    }

    const { html, unresolved } = renderDescription(p.description, p.tunables, overrides.text);
    if (unresolved.length > 0) {
      log.warn(
        "perk.unresolved-placeholder",
        `${context}: no value for ${[...new Set(unresolved)].join(", ")}; shown as "?" until added to overrides/text.json`,
      );
    }

    const sorted = p.categories?.length ? p.categories : (categories[id] ?? []);
    if (sorted.length === 0) {
      log.warn(
        "perk.no-category",
        `${context}: no category, so no themed build has it; add one to overrides/perks.json`,
      );
    }

    const generalName = ownerId === null ? undefined : generalNames[id];
    perks.set(id, {
      id,
      name,
      role,
      ownerId,
      ...(generalName !== undefined && { generalName }),
      categories: sorted,
      teachableLevel: Number.isInteger(p.teachable) ? p.teachable : null,
      descriptionHtml: html,
      iconAsset: p.image,
    });
  }

  // --- Items and powers ----------------------------------------------------------------------
  const killerByPower = new Map(
    [...characters.values()]
      .filter((c) => c.powerId !== null)
      .map((c) => [c.powerId as string, c.id]),
  );
  const items = new Map<string, Item>();
  const powers = new Map<string, Power>();
  for (const [id, i] of Object.entries(raw.items)) {
    const context = `item ${id} (${i.name})`;
    const name = cleanName(i.name);

    if (i.type === "power") {
      if (name === null) {
        log.error("power.no-name", `${context}: no usable name`);
        continue;
      }
      powers.set(id, { id, name, killerId: killerByPower.get(id) ?? null, iconAsset: i.image });
      continue;
    }
    // "none" marks in-match pickups (e.g. turrets, the Lament Configuration). Not loadout items.
    if (i.type !== "item") continue;
    // So do typeless items outside the bloodweb (e.g. the Vaccine, the EMP, event pickups).
    if (i.item_type === null && i.bloodweb === 0) continue;

    if (name === null) {
      log.warn("item.no-name", `${context}: no usable name; left out`);
      continue;
    }
    if (i.item_type === null) {
      log.warn("item.no-type", `${context}: no item type; left out`);
      continue;
    }
    if (i.role !== "survivor") {
      log.warn("item.not-survivor", `${context}: role "${i.role}" for a loadout item; left out`);
      continue;
    }
    const kind = parseKind(i, context);
    if (kind === null) continue;
    items.set(id, {
      id,
      name,
      itemType: i.item_type,
      rarity: kind.rarity,
      inBloodweb: i.bloodweb !== 0,
      event: i.event,
      iconAsset: i.image,
    });
  }

  // --- Add-ons -------------------------------------------------------------------------------
  const addons = new Map<string, Addon>();
  for (const [id, a] of Object.entries(raw.addons)) {
    const context = `add-on ${id} (${a.name})`;
    const name = cleanName(a.name);
    if (name === null) {
      log.warn("addon.no-name", `${context}: no usable name; left out`);
      continue;
    }
    const known = parseKind(a, context);
    if (known === null) continue;
    if (known.role === null) {
      log.warn("addon.no-role", `${context}: no role; left out`);
      continue;
    }

    let kind: Addon["kind"];
    if (a.type === "itemaddon") kind = "item";
    else if (a.type === "poweraddon") kind = "power";
    else {
      log.warn("addon.unknown-type", `${context}: unknown add-on type "${a.type}"; left out`);
      continue;
    }

    addons.set(id, {
      id,
      name,
      role: known.role,
      kind,
      itemType: a.item_type,
      parentIds: a.parents ?? [],
      rarity: known.rarity,
      inBloodweb: a.bloodweb !== 0,
      iconAsset: a.image,
    });
  }

  // --- Offerings -----------------------------------------------------------------------------
  const offerings = new Map<string, Offering>();
  const retired = new Set(overrides.offerings.retired);
  const ofEvent = new Set(overrides.offerings.event);
  const permanent = new Set(overrides.offerings.permanent);
  for (const listed of [...retired, ...ofEvent, ...permanent]) {
    if (!Object.hasOwn(raw.offerings, listed)) {
      log.warn(
        "offering.unknown-listed",
        `overrides/offerings.json lists unknown offering "${listed}"`,
      );
    }
  }
  for (const [id, o] of Object.entries(raw.offerings)) {
    const context = `offering ${id} (${o.name})`;
    const name = cleanName(o.name);
    if (name === null) {
      log.warn("offering.no-name", `${context}: no usable name; left out`);
      continue;
    }
    const kind = parseKind(o, context);
    if (kind === null) continue;
    const role: Offering["role"] = kind.role ?? "both";
    const tags = o.tags ?? [];
    const unavailableFor: string[] = [];
    let unknownKiller = false;
    for (const tag of tags) {
      const codename = /^not_available_for_(.+)$/.exec(tag)?.[1];
      if (codename === undefined) continue;
      const killerId = killerByCodename.get(codename.toLowerCase());
      if (killerId === undefined) {
        unknownKiller = true;
        log.warn(
          "offering.unknown-killer",
          `${context}: tag "${tag}" names no known killer, so it could be rolled for one who can't use it; left out`,
        );
      } else {
        unavailableFor.push(killerId);
      }
    }
    if (unknownKiller) continue;
    // Points for both sides have only ever come with events, but for the permanent ones listed.
    const looksLikeEvent = role === "both" && o.type === "points" && !permanent.has(id);
    if (looksLikeEvent && !ofEvent.has(id) && !retired.has(id)) {
      log.warn(
        "offering.unreviewed",
        `${context}: looks like an event's, so it's treated as one; add it to event or permanent in overrides/offerings.json`,
      );
    }
    offerings.set(id, {
      id,
      name,
      role,
      category: o.type,
      rarity: kind.rarity,
      retired: o.retired !== 0 || retired.has(id),
      event: ofEvent.has(id) || looksLikeEvent,
      tags,
      unavailableFor,
      iconAsset: o.image,
    });
  }

  // --- Maps ----------------------------------------------------------------------------------
  const maps = new Map<string, GameMap>();
  for (const [id, m] of Object.entries(raw.maps)) {
    const context = `map ${id} (${m.name})`;
    const name = cleanName(m.name);
    if (name === null) {
      log.warn("map.no-name", `${context}: no usable name; left out`);
      continue;
    }
    maps.set(id, {
      id,
      name,
      realm: m.realm,
      dlcId: resolveDlc(m.dlc, context),
      iconAsset: m.image,
    });
  }

  // --- Versions and disabled content ---------------------------------------------------------
  const upstreamVersions = normalizeVersions(raw.versions);
  const gameVersions = VERSIONED_DATASETS.flatMap((name) => {
    const v = upstreamVersions[name];
    if (v === undefined) {
      log.error("version.missing", `upstream versions has no entry for "${name}"`);
      return [];
    }
    return [v.version];
  });
  const gameVersion = gameVersions.sort(compareVersions).at(-1) ?? "unknown";

  const snapshot: Snapshot = {
    schemaVersion: SCHEMA_VERSION,
    gameVersion,
    generatedAt: now.toISOString(),
    upstreamVersions,
    disabled: normalizeDisabled(raw.killswitch),
    characters: sortedRecord(characters),
    perks: sortedRecord(perks),
    items: sortedRecord(items),
    powers: sortedRecord(powers),
    addons: sortedRecord(addons),
    offerings: sortedRecord(offerings),
    maps: sortedRecord(maps),
    dlc: sortedRecord(dlc),
  };
  return { snapshot, log };
}
