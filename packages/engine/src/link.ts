/**
 * Share links carry the loadout itself, not the seed, so a link keeps showing the same loadout
 * after a game update changes what can be rolled:
 *
 *   ?c=<character>&p=<perk>.<perk>.<perk>.<perk>&i=<item or none>&a=<add-on>.<add-on>&o=<offering>
 *
 * Game ids are letters, digits and underscores, so the URL needs no escaping. An empty add-on or
 * perk slot is an empty string (`a=.Addon_x`). Opening a link rolls with every slot it names
 * locked; the slots it leaves out, or names with ids the game no longer has, are rolled fresh.
 *
 * A loadout rolled under a challenge adds `x=`: `themed.<category>`, `adept`, `general` or
 * `fewer.<count>`, so the link comes back with the same theme and empty slots.
 */
import {
  ADDON_SLOTS,
  NO_ITEM,
  PERK_SLOTS,
  type Loadout,
  type Locks,
  type RolledChallenge,
} from "./roll.ts";

const ID = /^[A-Za-z0-9_]{1,64}$/;

function encodeChallenge(rolled: RolledChallenge): string {
  switch (rolled.kind) {
    case "themed":
      return `themed.${rolled.category}`;
    case "fewer":
      return `fewer.${rolled.count}`;
    default:
      return rolled.kind;
  }
}

function decodeChallenge(value: string | null): RolledChallenge | null {
  const [kind, detail] = (value ?? "").split(".");
  if (kind === "adept" || kind === "general") return { kind };
  if (kind === "themed" && detail && ID.test(detail)) return { kind, category: detail };
  if (kind === "fewer" && detail && /^[0-4]$/.test(detail)) return { kind, count: Number(detail) };
  return null;
}

/** The query string (without `?`) for a loadout. */
export function encodeLoadout(loadout: Loadout): string {
  const params = new URLSearchParams();
  params.set("c", loadout.characterId);
  params.set("p", loadout.perkIds.map((id) => id ?? "").join("."));
  if (loadout.challenge) params.set("x", encodeChallenge(loadout.challenge));
  if (loadout.role === "survivor") params.set("i", loadout.itemId ?? NO_ITEM);
  if (loadout.addonIds.some((id) => id !== null)) {
    params.set("a", loadout.addonIds.map((id) => id ?? "").join("."));
  }
  if (loadout.offeringId !== null) params.set("o", loadout.offeringId);
  return params.toString();
}

/** The locks a link asks for, or null when the query isn't a loadout link. */
export function decodeLoadout(query: string | URLSearchParams): Locks | null {
  const params = typeof query === "string" ? new URLSearchParams(query) : query;
  const id = (value: string | null | undefined) => (value && ID.test(value) ? value : null);
  const list = (value: string | null, length: number) =>
    (value ?? "").split(".").slice(0, length).map(id);

  const characterId = id(params.get("c"));
  if (characterId === null) return null;
  return {
    characterId,
    perkIds: list(params.get("p"), PERK_SLOTS),
    challenge: decodeChallenge(params.get("x")),
    itemId: id(params.get("i")),
    addonIds: list(params.get("a"), ADDON_SLOTS),
    offeringId: id(params.get("o")),
  };
}

/** True when a query string holds a loadout link. */
export function isLoadoutLink(query: string | URLSearchParams): boolean {
  return decodeLoadout(query) !== null;
}
