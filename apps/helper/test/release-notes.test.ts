import { describe, expect, it } from "vitest";
import { releaseNotes, whatsNew } from "../scripts/release-notes.ts";

const changelog = `# What's new

## Next

- Not out yet.

## 0.3.0

- A change too long for one
  line of the file.
- Another.

## 0.2.10

- Older.
`;

describe("release notes", () => {
  it("say what to download, what's new, and each file's hash", () => {
    const setup = { name: "Fogroll-Setup_0.3.0.exe", sha256: "a1".repeat(32) };
    const installer = { name: "Fogroll-Helper_0.3.0_x64-setup.exe", sha256: "b2".repeat(32) };
    expect(releaseNotes({ version: "0.3.0", changelog, setup, installer })).toBe(`\
Fogroll Helper 0.3.0 for Windows 10 and 11. Download **Fogroll-Setup_0.3.0.exe** and run it. Installed helpers offer this update on their next start.

## What's new

- A change too long for one line of the file.
- Another.

## Files

If the setup window doesn't open, use the plain installer, **Fogroll-Helper_0.3.0_x64-setup.exe**. It installs the same helper.

SHA-256 of the setup: \`${"a1".repeat(32)}\`
SHA-256 of the plain installer: \`${"b2".repeat(32)}\`
`);
  });

  it("can't be made for a version nothing is written about", () => {
    expect(whatsNew(changelog, "0.2.10")).toBe("- Older.");
    expect(() => whatsNew(changelog, "0.3.1")).toThrow("CHANGELOG.md");
    expect(() => whatsNew("## 0.3.1\n\nSoon.\n", "0.3.1")).toThrow("CHANGELOG.md");
  });
});
