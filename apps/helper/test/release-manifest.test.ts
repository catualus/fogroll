import { describe, expect, it } from "vitest";
import { manifest, versionOf } from "../scripts/release-manifest.ts";

const base = {
  tag: "helper-v0.2.0",
  repo: "catualus/fogroll",
  installer: "out/Fogroll-Helper_0.2.0_x64-setup.exe",
  signature: "dW50cnVzdGVkIGNvbW1lbnQ=\n",
  date: new Date("2026-12-20T12:00:00Z"),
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
