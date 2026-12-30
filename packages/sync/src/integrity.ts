/**
 * Checks a freshly built snapshot before it may replace the previous one.
 *
 * Errors here mean the randomizer would misbehave (a character without its perks, a killer
 * without a power) or that upstream probably broke (a collection suddenly shrank), so the sync
 * keeps the last good snapshot instead.
 */
import { COLLECTIONS, Snapshot, type Role } from "@fogroll/schema";
import type { IssueLog } from "./issues.ts";

/** A collection may shrink by at most this fraction between snapshots before the sync refuses it. */
export const MAX_SHRINK = 0.05;
export const PERKS_PER_CHARACTER = 3;
/** A loadout needs four distinct perks, so each role needs at least that many. */
export const MIN_PERKS_PER_ROLE = 4;

/** How many entries each collection has. */
export function countEntries(snapshot: Snapshot): Record<string, number> {
  return Object.fromEntries(COLLECTIONS.map((name) => [name, Object.keys(snapshot[name]).length]));
}

/** `before` is how many entries each collection had, or null when nothing says. */
export function checkIntegrity(
  snapshot: Snapshot,
  before: Readonly<Record<string, number>> | null,
  log: IssueLog,
): void {
  const parsed = Snapshot.safeParse(snapshot);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 50)) {
      log.error("schema.invalid", `${issue.path.join(".")}: ${issue.message}`);
    }
    return;
  }

  const { characters, perks, powers, addons, items } = snapshot;

  for (const c of Object.values(characters)) {
    const context = `${c.role} ${c.name} (${c.id})`;
    if (c.perkIds.length !== PERKS_PER_CHARACTER || new Set(c.perkIds).size !== c.perkIds.length) {
      log.error(
        "character.perk-count",
        `${context}: expected ${PERKS_PER_CHARACTER} unique perks, found [${c.perkIds.join(", ")}]`,
      );
    }
    for (const perkId of c.perkIds) {
      const perk = perks[perkId];
      if (perk === undefined) {
        log.error("character.missing-perk", `${context}: perk "${perkId}" doesn't exist`);
      } else if (perk.ownerId !== c.id) {
        log.error(
          "character.perk-owner",
          `${context}: perk ${perk.name} belongs to "${perk.ownerId ?? "nobody"}"`,
        );
      } else if (perk.role !== c.role) {
        log.error("character.perk-role", `${context}: perk ${perk.name} is a ${perk.role} perk`);
      }
    }
    if (c.role === "killer") {
      if (c.powerId === null || powers[c.powerId] === undefined) {
        log.error("killer.missing-power", `${context}: power "${c.powerId}" doesn't exist`);
      }
    }
  }

  for (const p of Object.values(perks)) {
    if (p.ownerId === null) continue;
    const owner = characters[p.ownerId];
    if (owner === undefined) {
      log.error("perk.unknown-owner", `perk ${p.name} (${p.id}): owner ${p.ownerId} doesn't exist`);
    } else if (!owner.perkIds.includes(p.id)) {
      log.error(
        "perk.not-listed",
        `perk ${p.name} (${p.id}): owner ${owner.name} doesn't list it among their perks`,
      );
    }
  }

  for (const role of ["survivor", "killer"] satisfies Role[]) {
    const perkCount = Object.values(perks).filter((p) => p.role === role).length;
    if (perkCount < MIN_PERKS_PER_ROLE) {
      log.error(
        "pool.perks",
        `only ${perkCount} ${role} perks; a loadout needs ${MIN_PERKS_PER_ROLE}`,
      );
    }
    if (!Object.values(characters).some((c) => c.role === role)) {
      log.error("pool.characters", `no ${role} characters`);
    }
  }

  const itemTypes = new Set(Object.values(items).map((i) => i.itemType));
  const addonsPerPower = new Map<string, number>();
  for (const a of Object.values(addons)) {
    const context = `add-on ${a.name} (${a.id})`;
    if (a.kind === "power") {
      const known = a.parentIds.filter((id) => powers[id] !== undefined);
      for (const id of a.parentIds) {
        if (powers[id] === undefined) {
          log.warn("addon.unknown-power", `${context}: attaches to unknown power "${id}"`);
        }
      }
      for (const id of known) addonsPerPower.set(id, (addonsPerPower.get(id) ?? 0) + 1);
    } else if (a.itemType === null || !itemTypes.has(a.itemType)) {
      log.warn("addon.unknown-item-type", `${context}: no item of type "${a.itemType}"`);
    }
  }
  for (const p of Object.values(powers)) {
    if (p.killerId === null) {
      log.warn("power.no-killer", `power ${p.name} (${p.id}) isn't used by any killer`);
    } else if (!addonsPerPower.has(p.id)) {
      log.warn("power.no-addons", `power ${p.name} (${p.id}) has no add-ons`);
    }
  }

  const allIds = new Set(COLLECTIONS.flatMap((name) => Object.keys(snapshot[name])));
  for (const d of snapshot.disabled) {
    if (!allIds.has(d.id)) {
      log.warn("disabled.unknown", `disabled ${d.type} "${d.id}" isn't in the snapshot`);
    }
  }

  if (before !== null) {
    for (const [name, now] of Object.entries(countEntries(snapshot))) {
      const last = before[name] ?? 0;
      if (now < last * (1 - MAX_SHRINK)) {
        log.error(
          "count.drop",
          `${name} shrank from ${last} to ${now} (more than ${MAX_SHRINK * 100}%); upstream may be broken`,
        );
      }
    }
  }
}
