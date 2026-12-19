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

/** key → file. When two files share a key, the first one seen wins. */
export function buildIndex(files: readonly WikiFile[]): Map<string, WikiFile> {
  const index = new Map<string, WikiFile>();
  for (const file of files) {
    const key = iconKey(file.name);
    if (!index.has(key)) index.set(key, file);
  }
  return index;
}

export type IconKind = "perks" | "characters";

export interface IconRequest {
  kind: IconKind;
  id: string;
  name: string;
  /** Null when upstream has no image path; then only the name or an override can match. */
  asset: string | null;
}

export type IconResolution =
  | { request: IconRequest; status: "resolved"; file: WikiFile; via: "asset" | "name" | "override" }
  | { request: IconRequest; status: "missing" };

/** Wiki file names chosen by hand, per kind and entity id. */
export interface ImageOverrides {
  perks: Record<string, string>;
  characters: Record<string, string>;
}

/** Key a perk's display name the way the wiki names perk icons: "IconPerks_<name>.png". */
function nameKey(request: IconRequest): string | null {
  const name = request.name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!name) return null;
  return request.kind === "perks" ? `iconperks${name}` : null;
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
  const byAsset = request.asset === null ? undefined : index.get(iconKey(request.asset));
  if (byAsset) return { request, status: "resolved", file: byAsset, via: "asset" };
  const key = nameKey(request);
  const byName = key ? index.get(key) : undefined;
  if (byName) return { request, status: "resolved", file: byName, via: "name" };
  return { request, status: "missing" };
}
