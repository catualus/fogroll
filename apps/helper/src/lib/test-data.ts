/** For the tests beside it: the engine tests' made-up game data, as the helper holds it. */
import { createIndex } from "@fogroll/engine";
import { makeSnapshot } from "../../../../packages/engine/test/fixture.ts";
import type { GameData } from "./data.ts";

/** Three killers that can be rolled (k0, k1 and k2), six survivors and their perks. */
export const DATA: GameData = {
  meta: { snapshotFile: "data/snapshot.0.json", gameVersion: "1.0.0", generatedAt: "" },
  index: createIndex(makeSnapshot()),
  icons: { perks: {}, characters: {}, items: {}, addons: {}, offerings: {}, powers: {} },
  source: "cache",
};
