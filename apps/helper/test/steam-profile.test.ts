import type { Character } from "@fogroll/schema";
import { describe, expect, it } from "vitest";
import { adeptCharacter, parseAchievements, readSteamStats } from "../src/lib/steam-profile.ts";

// Only the fields these read.
const roster = [
  ["jake", "Jake Park"],
  ["feng", "Feng Min"],
  ["bill", 'William "Bill" Overbeck'],
  ["ash", "Ashley J. Williams"],
  ["aestri", "Aestri Yazar"],
  ["yunjin", "Lee Yun-jin"],
  ["trapper", "The Trapper"],
  ["ghostface", "The Ghost Face"],
  ["onryo", "The Onryō"],
  ["ada", "Ada Wong"],
  ["adam", "Adam Francis"],
  ["elodie", "Élodie Rakoto"],
].map(([id, name]) => ({ id, name }) as unknown as Character);

const page = (achievements: [string, boolean][], hours = "1.5") =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><playerstats>
	<privacyState>public</privacyState>
	<stats><hoursPlayed>${hours}</hoursPlayed></stats>
	<achievements>${achievements
    .map(
      ([name, done]) => `
		<achievement closed="${done ? 1 : 0}">
			<name><![CDATA[${name}]]></name>
			<apiname><![CDATA[x]]></apiname>
			${done ? "<unlockTimestamp>1700000000</unlockTimestamp>" : ""}
		</achievement>`,
    )
    .join("")}
	</achievements></playerstats>`;

describe("adeptCharacter", () => {
  it("finds the character by name, a word of it, or a known other name", () => {
    const id = (name: string) => adeptCharacter(name, roster)?.id ?? null;
    expect(id("Adept Jake")).toBe("jake");
    expect(id("Adept Min")).toBe("feng");
    expect(id("Adept Bill")).toBe("bill");
    expect(id("Adept Ash")).toBe("ash");
    expect(id("Adept Troupe")).toBe("aestri");
    expect(id("Adept Yun-jin")).toBe("yunjin");
    expect(id("Adept Trapper")).toBe("trapper");
    expect(id("Adept Ghost Face")).toBe("ghostface");
    expect(id("Adept Onryō")).toBe("onryo");
    expect(id("Adept Ada")).toBe("ada");
    expect(id("Adept Élodie")).toBe("elodie");
  });

  it("finds no one for other achievements, or names that don't fit", () => {
    expect(adeptCharacter("Adept Nobody", roster)).toBeNull();
    expect(adeptCharacter("Head On", roster)).toBeNull();
    expect(adeptCharacter("Adept", roster)).toBeNull();
  });
});

describe("readSteamStats", () => {
  it("counts achievements and earned Adepts, and the hours", () => {
    const read = readSteamStats(
      page([
        ["Adept Jake", true],
        ["Adept Trapper", false],
        ["Adept Nobody", true],
        ["Head On", true],
      ]),
      roster,
    );
    expect(read).toEqual({
      ok: true,
      achievements: {
        earned: 3,
        total: 4,
        adepts: ["jake"],
        adeptsListed: ["jake", "trapper"],
        recentHours: 1.5,
      },
    });
  });

  it("tells a private profile, a missing one and an empty answer apart", () => {
    const reason = (xml: string) => {
      const read = readSteamStats(xml, roster);
      return read.ok ? "ok" : read.reason;
    };
    expect(reason("<playerstats><privacyState>friendsonly</privacyState></playerstats>")).toBe(
      "private",
    );
    expect(
      reason(
        "<response><error><![CDATA[The specified profile could not be found.]]></error></response>",
      ),
    ).toBe("not-found");
    expect(reason("<response><error><![CDATA[Something else]]></error></response>")).toBe(
      "unreadable",
    );
    expect(reason("<playerstats><privacyState>public</privacyState></playerstats>")).toBe(
      "no-game",
    );
    expect(reason("<!DOCTYPE html><html><title>Error</title></html>")).toBe("unreadable");
  });

  it("leaves the hours out when the page has none", () => {
    const read = readSteamStats(page([["Adept Jake", false]], "n/a"), roster);
    expect(read.ok && read.achievements.recentHours).toBeNull();
  });
});

describe("parseAchievements", () => {
  it("takes a saved read back, and nothing else", () => {
    const saved = { earned: 1, total: 2, adepts: ["a"], adeptsListed: ["a"], recentHours: null };
    expect(parseAchievements(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(parseAchievements({ ...saved, adepts: [1] })).toBeNull();
    expect(parseAchievements(null)).toBeNull();
  });
});
