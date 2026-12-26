/**
 * Writes latest.json, the file the helper's updater reads to learn about a new version, for a
 * release on GitHub. Run by .github/workflows/helper-release.yml after the installer is signed.
 *
 *   node apps/helper/scripts/release-manifest.ts <installer.exe> <tag> <owner/repo> <out.json>
 *
 * The installer's updater signature is read from <installer.exe>.sig, which `tauri signer sign`
 * writes beside it. What's new comes from CHANGELOG.md.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

export interface Manifest {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, { signature: string; url: string }>;
}

/** "helper-v1.2.3" → "1.2.3"; anything else is refused. */
export function versionOf(tag: string): string {
  const match = /^helper-v(\d+\.\d+\.\d+)$/.exec(tag);
  if (!match?.[1]) throw new Error(`Not a helper release tag: ${tag}`);
  return match[1];
}

export function manifest(args: {
  tag: string;
  repo: string;
  installer: string;
  signature: string;
  date: Date;
  /** All of CHANGELOG.md. */
  changelog: string;
}): Manifest {
  const version = versionOf(args.tag);
  if (!/^[\w.-]+\/[\w.-]+$/.test(args.repo)) throw new Error(`Not a repository: ${args.repo}`);
  const name = basename(args.installer);
  if (!/^[\w.-]+\.exe$/.test(name)) throw new Error(`Rename the installer without spaces: ${name}`);
  const signature = args.signature.trim();
  if (!signature) throw new Error("The updater signature is empty.");
  // This version and those before it: a helper that skipped some shows what each of them brought.
  const news = args.changelog.indexOf(`\n## ${version}\n`);
  if (news < 0) throw new Error(`CHANGELOG.md doesn't say what's new in ${version}.`);
  const entry = {
    signature,
    url: `https://github.com/${args.repo}/releases/download/${args.tag}/${name}`,
  };
  return {
    version,
    notes: args.changelog.slice(news).trim(),
    pub_date: args.date.toISOString(),
    // Tauri looks up "<os>-<arch>-<installer>" first, then "<os>-<arch>".
    platforms: { "windows-x86_64-nsis": entry, "windows-x86_64": entry },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [installer, tag, repo, out] = process.argv.slice(2);
  if (!installer || !tag || !repo || !out) {
    console.error("Usage: release-manifest.ts <installer.exe> <tag> <owner/repo> <out.json>");
    process.exit(2);
  }
  const signature = readFileSync(`${installer}.sig`, "utf8");
  const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const result = manifest({ tag, repo, installer, signature, date: new Date(), changelog });
  writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Wrote ${out} for ${result.version}`);
}
