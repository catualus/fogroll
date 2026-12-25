/**
 * Maps game asset paths to image files on deadbydaylight.wiki.gg.
 *
 * The wiki's robots.txt disallows its API (api.php) to automated clients, so the file names come
 * from ordinary article pages instead (allowed), which embed every icon as
 * `/images/thumb/<File>.png/...` or `/images/<File>.png`. Names are matched case-insensitively
 * after normalization, because the wiki's capitalization differs from the game's.
 */

/** A wiki file name found on a page, with the cache-busting version from its URL. */
export interface WikiFile {
  name: string;
  /** The `?abc123` query the wiki puts on image URLs; changes when the file changes. */
  version: string;
}

/**
 * Comparable key for an asset path or wiki file name: base name without extension or the newer
 * `T_UI_` prefix, `iconsPerks` folded into `iconPerks`, letters and digits only, lowercase.
 */
export function iconKey(pathOrName: string): string {
  const base = (pathOrName.split("/").pop() ?? pathOrName).replace(/\.(png|webp|jpe?g)$/i, "");
  return base
    .toLowerCase()
    .replace(/^t_ui_/, "")
    .replace(/^iconsperks/, "iconperks")
    .replace(/[^a-z0-9]/g, "");
}

const IMAGE_URL =
  /\/images\/(?:thumb\/)?(?:[0-9a-f]\/[0-9a-f]{2}\/)?([^/?"'\s<>]+\.png)(?:\/[^?"'\s<>]*)?(?:\?([0-9a-z]+))?/gi;

/** Every image file a wiki page's HTML refers to, deduplicated by name. */
export function extractWikiFiles(html: string): WikiFile[] {
  const files = new Map<string, WikiFile>();
  for (const match of html.matchAll(IMAGE_URL)) {
    const name = decodeURIComponent(match[1] ?? "");
    if (!name || name.includes("px-")) continue;
    const existing = files.get(name);
    const version = match[2] ?? "";
    if (!existing || (!existing.version && version)) files.set(name, { name, version });
  }
  return [...files.values()];
}

/** A link to another article, with the section it goes to. Pages like "File:" aren't articles. */
const ARTICLE_LINK = /href="\/wiki\/([^"?#:&\s<>]+)(?:#([^"\s]*))?"/g;

/**
 * The articles a list page was split into, by the links on it: its subpages
 * ("Add-ons/Bear_Trap") and other articles' sections of its name ("Toolboxes#Add-ons"). Written as
 * in the links, so ready for an address.
 */
export function partPages(html: string, page: string): string[] {
  const parts = new Set<string>();
  for (const [, path = "", section] of html.matchAll(ARTICLE_LINK)) {
    if (path.startsWith(`${page}/`) || (section === page && path !== page)) parts.add(path);
  }
  return [...parts];
}

/** key → file. When two files share a key, the first one seen wins. */
export function buildIndex(files: readonly WikiFile[]): Map<string, WikiFile> {
  const index = new Map<string, WikiFile>();
  for (const file of files) {
    const key = iconKey(file.name);
    if (!index.has(key)) index.set(key, file);
  }
  return index;
}

export const ICON_KINDS = [
  "perks",
  "characters",
  "items",
  "addons",
  "offerings",
  "powers",
] as const;
export type IconKind = (typeof ICON_KINDS)[number];

/** Kinds to complete before a release: the report says so, and lists what they lack first. */
export const REQUIRED_KINDS: ReadonlySet<IconKind> = new Set(["perks", "characters"]);

export interface IconRequest {
  kind: IconKind;
  id: string;
  name: string;
  /** Null when upstream has no image path; then only the name or an override can match. */
  asset: string | null;
  /**
   * What the wiki appends to tell apart entries that share a file name: the power's name for a
   * killer add-on (two killers each have a "Pocket Watch"; the Nurse's is
   * `IconAddon_pocketWatchSpencersLastBreath.png`).
   */
  qualifier?: string | null;
  /** Which of this request's keys another request of the same kind also has; see markAmbiguous. */
  shared?: { asset: boolean; name: boolean };
}

export type IconResolution =
  | { request: IconRequest; status: "resolved"; file: WikiFile; via: "asset" | "name" | "override" }
  | { request: IconRequest; status: "missing" };

/** Wiki file names chosen by hand, per kind and entity id. */
export type ImageOverrides = Record<IconKind, Record<string, string>>;

/** How the wiki names each kind's icons, e.g. "IconPerks_<name>.png", "IconFavors_<name>.png". */
const NAME_PREFIX: Partial<Record<IconKind, string>> = {
  perks: "iconperks",
  items: "iconitems",
  addons: "iconaddon",
  offerings: "iconfavors",
  powers: "iconpowers",
};

const alnum = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

function assetKey(request: IconRequest): string | null {
  return request.asset === null ? null : iconKey(request.asset) || null;
}

function nameKey(request: IconRequest): string | null {
  const prefix = NAME_PREFIX[request.kind];
  const name = alnum(request.name);
  return prefix && name ? prefix + name : null;
}

/**
 * Marks keys that can't be trusted alone, within each kind. A key is shared when an entry with a
 * *different* game image has it too (entries using the very same image file, like Hillbilly's and
 * Bubba's "Begrimed Chains", look the same in game, so one wiki file is right for both):
 * - an asset key that is another entry's asset (the Nurse's and Dracula's "Pocket Watch" are both
 *   `iconAddon_pocketWatch`, in different folders) or another entry's name (upstream gives
 *   "Teamwork: Toughen Up" the path `iconPerks_TeamworkThrowDown` and vice versa, while the wiki
 *   names icons after the perk shown in game);
 * - a name key that is another entry's name.
 * resolveIcon skips a shared key unless a qualifier makes it specific.
 */
export function markAmbiguous(requests: readonly IconRequest[]): IconRequest[] {
  /** `<kind>:<asset|name>:<key>` → the images of the entries with that key. */
  const images = new Map<string, Set<string>>();
  const image = (r: IconRequest) => r.asset?.toLowerCase() ?? `no-asset:${r.id}`;
  const add = (r: IconRequest, slot: string, key: string | null) => {
    if (key === null) return;
    const id = `${r.kind}:${slot}:${key}`;
    const set = images.get(id) ?? new Set<string>();
    images.set(id, set.add(image(r)));
  };
  for (const r of requests) {
    add(r, "asset", assetKey(r));
    add(r, "name", nameKey(r));
  }
  const sharedWithOthers = (r: IconRequest, slots: string[], key: string | null) =>
    key !== null &&
    slots.some((slot) =>
      [...(images.get(`${r.kind}:${slot}:${key}`) ?? [])].some((other) => other !== image(r)),
    );
  return requests.map((r) => ({
    ...r,
    shared: {
      asset: sharedWithOthers(r, ["asset", "name"], assetKey(r)),
      name: sharedWithOthers(r, ["name"], nameKey(r)),
    },
  }));
}

export function resolveIcon(
  request: IconRequest,
  index: ReadonlyMap<string, WikiFile>,
  overrides: ImageOverrides,
): IconResolution {
  const override = overrides[request.kind][request.id];
  if (override) {
    const known = index.get(iconKey(override));
    // An override names the file exactly; trust it even if no index page mentions it.
    const file = known?.name === override ? known : { name: override, version: "" };
    return { request, status: "resolved", file, via: "override" };
  }
  const byAsset = assetKey(request);
  const byName = nameKey(request);
  const qualifier = request.qualifier ? alnum(request.qualifier) : "";
  const candidates: { key: string | null; via: "asset" | "name" }[] = [
    // Most specific first. Unqualified keys are skipped when they're shared.
    { key: qualifier && byAsset && byAsset + qualifier, via: "asset" },
    { key: qualifier && byName && byName + qualifier, via: "name" },
    { key: request.shared?.asset ? null : byAsset, via: "asset" },
    { key: request.shared?.name ? null : byName, via: "name" },
  ];
  for (const { key, via } of candidates) {
    const file = key ? index.get(key) : undefined;
    if (file) return { request, status: "resolved", file, via };
  }
  return { request, status: "missing" };
}
