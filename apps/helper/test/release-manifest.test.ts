import { describe, expect, it } from "vitest";
import { manifest, versionOf } from "../scripts/release-manifest.ts";
import { changesBetween } from "../src/lib/changelog.ts";

const base = {
  tag: "helper-v0.2.0",
  repo: "catualus/fogroll",
  installer: "out/Fogroll-Helper_0.2.0_x64-setup.exe",
  signature: "dW50cnVzdGVkIGNvbW1lbnQ=\n",
  date: new Date("2026-12-20T12:00:00Z"),
  changelog: "# What's new\n\n## Next\n\n- Later.\n\n## 0.2.0\n\n- Now.\n\n## 0.1.9\n\n- Before.\n",
};

describe("release manifest", () => {
  it("points the updater at the release's installer", () => {
    const m = manifest(base);
    expect(m.version).toBe("0.2.0");
    expect(m.pub_date).toBe("2026-12-20T12:00:00.000Z");
    expect(m.platforms["windows-x86_64-nsis"]).toEqual({
      signature: "dW50cnVzdGVkIGNvbW1lbnQ=",
      url: "https://github.com/catualus/fogroll/releases/download/helper-v0.2.0/Fogroll-Helper_0.2.0_x64-setup.exe",
    });
    expect(m.platforms["windows-x86_64"]).toEqual(m.platforms["windows-x86_64-nsis"]);
  });

  it("says what's new, in this version and those before it", () => {
    const { notes } = manifest(base);
    expect(notes).toBe("## 0.2.0\n\n- Now.\n\n## 0.1.9\n\n- Before.");
    expect(changesBetween(notes, "0.1.9", "0.2.0")).toEqual(["Now."]);
    expect(changesBetween(notes, "0.1.8", "0.2.0")).toEqual(["Now.", "Before."]);
    // Nothing is written about it, or only about one whose number starts the same way.
    const changelog = base.changelog.replace("## 0.2.0", "## 0.2.01");
    expect(() => manifest({ ...base, changelog })).toThrow("CHANGELOG.md");
  });

  it("refuses tags that aren't helper releases", () => {
    expect(versionOf("helper-v1.10.0")).toBe("1.10.0");
    expect(() => versionOf("v0.2.0")).toThrow();
    expect(() => versionOf("helper-v0.2")).toThrow();
    expect(() => versionOf("helper-v0.2.0-beta")).toThrow();
  });

  it("refuses an installer name GitHub would rewrite, or an empty signature", () => {
    expect(() => manifest({ ...base, installer: "Fogroll Helper_0.2.0_x64-setup.exe" })).toThrow();
    expect(() => manifest({ ...base, signature: " \n" })).toThrow();
  });
});
