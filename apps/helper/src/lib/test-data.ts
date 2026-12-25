/** For the tests beside it: the engine tests' made-up game data, as the helper holds it. */
import { createIndex } from "@fogroll/engine";
import type { Translation } from "@fogroll/schema";
import { makeSnapshot } from "../../../../packages/engine/test/fixture.ts";
import type { GameData } from "./data.ts";

const snapshot = makeSnapshot();

/** Three killers that can be rolled (k0, k1 and k2), six survivors and their perks. */
export const DATA: GameData = {
  meta: { snapshotFile: "data/snapshot.0.json", gameVersion: "1.0.0", generatedAt: "" },
  english: snapshot,
  index: createIndex(snapshot),
  icons: { perks: {}, characters: {}, items: {}, addons: {}, offerings: {}, powers: {} },
  source: "cache",
};

/** The same from a site that has the names in German too. */
export const WITH_GERMAN: GameData = {
  ...DATA,
  meta: { ...DATA.meta, languages: [{ code: "de", file: "data/words.de.0a.json" }] },
};
const named = (things: Record<string, unknown>, as: string) =>
  Object.fromEntries(Object.keys(things).map((id) => [id, `${as} ${id}`]));
/** Those names, made up. Some real ones have a full stop or a comma in them too. */
export const GERMAN: Translation = {
  version: 1,
  language: "de",
  names: {
    characters: named(snapshot.characters, "Fräulein Dr."),
    perks: named(snapshot.perks, "K. o., Stufe"),
    items: {},
    powers: {},
    addons: {},
    offerings: {},
    dlc: {},
  },
  texts: {},
};
