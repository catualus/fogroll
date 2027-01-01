import { Snapshot } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { compareVersions, normalize } from "../src/normalize.ts";
import { FIXED_NOW, KILLER_ID, makeOverrides, makeRaw } from "./fixture.ts";

const build = (raw = makeRaw(), overrides = makeOverrides()) =>
  normalize(raw, overrides, FIXED_NOW);
const codes = (log: ReturnType<typeof build>["log"]) => log.issues.map((i) => i.code);

describe("normalize", () => {
  it("produces a snapshot that matches the schema", () => {
    const { snapshot, log } = build();
    expect(() => Snapshot.parse(snapshot)).not.toThrow();
    expect(log.errors).toEqual([]);
    expect(snapshot.generatedAt).toBe(FIXED_NOW.toISOString());
  });

  it("takes the highest game version of the datasets it uses", () => {
    // archives says 11.0.0, but the snapshot doesn't use archives.
    expect(build().snapshot.gameVersion).toBe("10.3.2");
  });

  it("keeps large killer ids as opaque strings and links their power", () => {
    const { snapshot } = build();
    const killer = snapshot.characters[KILLER_ID];
    expect(killer?.role).toBe("killer");
    expect(killer?.powerId).toBe("Item_Slasher_Snare");
    expect(snapshot.powers["Item_Slasher_Snare"]?.killerId).toBe(KILLER_ID);
    expect(snapshot.perks["Snap"]?.ownerId).toBe(KILLER_ID);
  });

  it("treats -1 and null owners as general perks", () => {
    const { snapshot } = build();
    expect(snapshot.perks["Luck"]?.ownerId).toBeNull();
    expect(snapshot.perks["Gloom"]?.ownerId).toBeNull();
  });

  it("resolves DLC ids case-insensitively", () => {
    const { snapshot } = build();
    expect(snapshot.characters["1"]?.dlcId).toBe("Licensed_Pack");
    expect(snapshot.maps["Map_B"]?.dlcId).toBe("OriginalPack");
  });

  it("marks characters from licensed DLC as licensed, and original ones not", () => {
    const { snapshot } = build();
    expect(snapshot.characters["1"]?.licensed).toBe(true);
    expect(snapshot.characters[KILLER_ID]?.licensed).toBe(false);
    expect(snapshot.characters["0"]?.licensed).toBe(false);
  });

  it("treats a character from an unreviewed DLC as licensed and warns", () => {
    const overrides = makeOverrides();
    overrides.licensing.originalDlc = [];
    const { snapshot, log } = build(makeRaw(), overrides);
    expect(snapshot.characters[KILLER_ID]?.licensed).toBe(true);
    expect(log.warnings.some((w) => w.message.includes('"OriginalPack"'))).toBe(true);
  });

  it("honours licensedCharacters for characters without a DLC", () => {
    const overrides = makeOverrides();
    overrides.licensing.licensedCharacters = ["0"];
    expect(build(makeRaw(), overrides).snapshot.characters["0"]?.licensed).toBe(true);
  });

  it("names a character from the overrides only while upstream has no name for it", () => {
    const raw = makeRaw();
    raw.characters[KILLER_ID]!.name = null;
    const without = build(raw);
    expect(codes(without.log)).toContain("character.no-name");
    expect(without.snapshot.characters).not.toHaveProperty(KILLER_ID);

    const overrides = makeOverrides();
    overrides.characters.names = { [KILLER_ID]: "The Snarer", "0": "Somebody Else", "77": "Gone" };
    const { snapshot, log } = build(raw, overrides);
    expect(log.errors).toEqual([]);
    expect(snapshot.characters[KILLER_ID]?.name).toBe("The Snarer");
    expect(snapshot.characters["0"]?.name).toBe("Robin Runner");
    expect(snapshot).toEqual(build().snapshot);
    const named = log.warnings.filter((w) => w.code.startsWith("character."));
    expect(named.map((w) => w.code)).toEqual(["character.unknown-listed", "character.name-listed"]);
    expect(named[0]?.message).toContain('"77"');
  });

  it("errors when a DLC is listed as both licensed and original", () => {
    const overrides = makeOverrides();
    overrides.licensing.originalDlc.push("licensed_pack");
    expect(codes(build(makeRaw(), overrides).log)).toContain("licensing.conflict");
  });

  it("renders perk descriptions and warns about missing values", () => {
    const { snapshot, log } = build();
    expect(snapshot.perks["Sprint"]?.descriptionHtml).toBe(
      "Gain <em>Haste</em> of 150% for 3 seconds. Press <em>Ability 1 button</em>.",
    );
    expect(snapshot.perks["Gloom"]?.descriptionHtml).toBe("Lasts ? seconds.");
    expect(codes(log)).toContain("perk.unresolved-placeholder");
  });

  it("splits items from powers and leaves in-match pickups out", () => {
    const { snapshot } = build();
    expect(Object.keys(snapshot.items)).toEqual(["Item_Toolbox"]);
    expect(Object.keys(snapshot.powers)).toEqual(["Item_Slasher_Snare"]);
  });

  it("classifies add-ons and drops unlocalized ones with a warning", () => {
    const { snapshot, log } = build();
    expect(snapshot.addons["Addon_Toolbox_1"]).toMatchObject({ kind: "item", itemType: "toolbox" });
    expect(snapshot.addons["Addon_Snare_1"]).toMatchObject({
      kind: "power",
      parentIds: ["Item_Slasher_Snare"],
    });
    expect(snapshot.addons["Addon_Unnamed"]).toBeUndefined();
    expect(codes(log)).toContain("addon.no-name");
  });

  it("maps offerings with no role to both, and keeps the retired flag", () => {
    const { snapshot } = build();
    expect(snapshot.offerings["Off_Both"]?.role).toBe("both");
    expect(snapshot.offerings["Off_Killer"]).toMatchObject({ role: "killer", retired: true });
  });

  it("marks the offerings listed as retired or an event's", () => {
    const overrides = makeOverrides();
    expect(build().snapshot.offerings["Off_Both"]).toMatchObject({ retired: false, event: false });
    overrides.offerings = { retired: ["Off_Both"], event: ["Off_Killer"], permanent: ["Gone"] };
    const { snapshot, log } = build(makeRaw(), overrides);
    expect(snapshot.offerings["Off_Both"]?.retired).toBe(true);
    expect(snapshot.offerings["Off_Killer"]?.event).toBe(true);
    expect(codes(log)).toContain("offering.unknown-listed");
    expect(codes(log)).not.toContain("offering.unreviewed");
  });

  it("treats a new points offering for both sides as an event's, and warns", () => {
    const overrides = makeOverrides();
    overrides.offerings.permanent = [];
    const { snapshot, log } = build(makeRaw(), overrides);
    expect(snapshot.offerings["Off_Both"]?.event).toBe(true);
    expect(snapshot.offerings["Off_Killer"]?.event).toBe(false);
    expect(log.warnings.map((w) => w.code)).toContain("offering.unreviewed");
  });

  it("resolves not_available_for_<codename> tags to killer ids", () => {
    const { snapshot } = build();
    expect(snapshot.offerings["Off_Killer"]?.unavailableFor).toEqual([KILLER_ID]);
    expect(snapshot.offerings["Off_Both"]?.unavailableFor).toEqual([]);
  });

  it("leaves out an offering whose tag names an unknown killer, and warns", () => {
    const raw = makeRaw();
    raw.offerings["Off_Both"] = {
      ...raw.offerings["Off_Both"]!,
      tags: ["not_available_for_ghost"],
    };
    const { snapshot, log } = build(raw);
    expect(Object.keys(snapshot.offerings)).toEqual(["Off_Killer"]);
    expect(log.errors).toEqual([]);
    expect(log.warnings.map((w) => w.code)).toContain("offering.unknown-killer");
  });

  it("leaves out only the add-on, item or offering with a rarity or role it doesn't know", () => {
    const raw = makeRaw();
    raw.items["Item_Toolbox"]!.rarity = "mythic";
    raw.addons["Addon_Snare_1"]!.rarity = "mythic";
    raw.addons["Addon_Toolbox_1"]!.role = "spectator";
    raw.offerings["Off_Both"]!.rarity = "mythic";
    raw.offerings["Off_Killer"]!.role = "spectator";
    const { snapshot, log } = build(raw);
    expect([snapshot.items, snapshot.addons, snapshot.offerings]).toEqual([{}, {}, {}]);
    expect(Object.keys(snapshot.perks)).toEqual(Object.keys(build().snapshot.perks));
    expect(log.errors).toEqual([]);
    expect(codes(log).filter((code) => code === "rarity.new")).toHaveLength(3);
    expect(codes(log).filter((code) => code === "role.new")).toHaveLength(2);
  });

  it("gives a perk its general name, unless it's a general one already", () => {
    const overrides = makeOverrides();
    overrides.perks.generalNames = { Borrowed: "On Loan", Luck: "Chance", Gone: "Nothing" };
    const { snapshot, log } = build(makeRaw(), overrides);
    expect(snapshot.perks["Borrowed"]).toMatchObject({ name: "Borrowed", generalName: "On Loan" });
    expect(snapshot.perks["Luck"]).not.toHaveProperty("generalName");
    expect(log.warnings.filter((w) => w.code === "perk.unknown-listed")).toHaveLength(1);
    expect(() => Snapshot.parse(snapshot)).not.toThrow();
  });

  it("takes a perk's categories from the overrides only while upstream has none", () => {
    const raw = makeRaw();
    raw.perks["Hide"]!.categories = null;
    raw.perks["Mend"]!.categories = [];
    const overrides = makeOverrides();
    overrides.perks.categories = { Hide: ["concealment"], Sprint: ["navigation"] };
    const { snapshot, log } = build(raw, overrides);
    expect(snapshot.perks["Hide"]?.categories).toEqual(["concealment"]);
    expect(snapshot.perks["Sprint"]?.categories).toEqual(["support"]);
    expect(snapshot.perks["Mend"]?.categories).toEqual([]);
    const without = log.warnings.filter((w) => w.code === "perk.no-category");
    expect(without.map((w) => w.message)).toEqual([expect.stringContaining("perk Mend")]);
  });

  it("keeps DLC with unlocalized names, with a null name", () => {
    const { snapshot } = build();
    expect(snapshot.dlc["NewPack"]?.name).toBeNull();
    expect(snapshot.dlc["Licensed_Pack"]?.releasedAt).toBe("2020-09-13");
  });

  it("copies the killswitch list", () => {
    expect(build().snapshot.disabled).toEqual([{ id: "Off_Killer", type: "offering" }]);
  });

  it("errors on an unknown role instead of guessing", () => {
    const raw = makeRaw();
    raw.characters["0"]!.role = "spectator";
    const { snapshot, log } = build(raw);
    expect(snapshot.characters["0"]).toBeUndefined();
    expect(codes(log)).toContain("role.unknown");
  });

  it("writes records in a stable, natural order", () => {
    const keys = Object.keys(build().snapshot.characters);
    expect(keys).toEqual(["0", "1", KILLER_ID]);
  });
});

describe("compareVersions", () => {
  it("compares numerically, not as text", () => {
    expect(compareVersions("10.3.2", "9.4.1")).toBeGreaterThan(0);
    expect(compareVersions("10.3.0", "10.3.2")).toBeLessThan(0);
    expect(compareVersions("10.3", "10.3.0")).toBe(0);
  });
});
