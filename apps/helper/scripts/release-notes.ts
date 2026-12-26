/**
 * Prints the text of a version's release page: what to download, what's new (from CHANGELOG.md)
 * and the files' hashes. Run by .github/workflows/helper-release.yml:
 *
 *   node apps/helper/scripts/release-notes.ts <version> <setup.exe> <installer.exe>
 *
 * It fails when CHANGELOG.md doesn't say what's new. With the version alone it only sees to that,
 * and prints the list.
 */
import { hash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { parseChangelog } from "../src/lib/changelog.ts";

/** What's new in `version`, as a list: a line for each change, as the page breaks lines anywhere. */
export function whatsNew(changelog: string, version: string): string {
  const release = parseChangelog(changelog).find((r) => r.version === version);
  if (!release?.changes.length) {
    throw new Error(`CHANGELOG.md doesn't say what's new in ${version}.`);
  }
  return release.changes.map((change) => `- ${change}`).join("\n");
}

/** A file of the release: its name, and its SHA-256. */
export interface Asset {
  name: string;
  sha256: string;
}

export const releaseNotes = (args: {
  version: string;
  changelog: string;
  setup: Asset;
  installer: Asset;
}): string => `\
Fogroll Helper ${args.version} for Windows 10 and 11. Download **${args.setup.name}** and run it. Installed helpers offer this update on their next start.

## What's new

${whatsNew(args.changelog, args.version)}

## Files

If the setup window doesn't open, use the plain installer, **${args.installer.name}**. It installs the same helper.

SHA-256 of the setup: \`${args.setup.sha256}\`
SHA-256 of the plain installer: \`${args.installer.sha256}\`
`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, setup, installer] = process.argv.slice(2);
  if (!version || (setup && !installer)) {
    console.error("Usage: release-notes.ts <version> [<setup.exe> <installer.exe>]");
    process.exit(2);
  }
  const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const asset = (file: string): Asset => ({
    name: basename(file),
    sha256: hash("sha256", readFileSync(file)),
  });
  process.stdout.write(
    setup && installer
      ? releaseNotes({ version, changelog, setup: asset(setup), installer: asset(installer) })
      : `${whatsNew(changelog, version)}\n`,
  );
}
