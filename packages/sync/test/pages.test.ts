import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NotFoundError } from "../src/fetch.ts";
import { createPageReader } from "../src/pages.ts";

describe("createPageReader", () => {
  let folder: string;
  let asked: string[];
  let told: string[];
  /** The wiki: a page's words, or down. */
  let wiki: (page: string) => string | null;

  const reader = (online = true) =>
    createPageReader({
      folder,
      online,
      fetchPage: async (page) => {
        asked.push(page);
        const html = wiki(page);
        if (html === null) throw new Error(`${page} answered 503`);
        return html;
      },
      log: (message) => told.push(message),
    });

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "fogroll-pages-"));
    asked = [];
    told = [];
    wiki = (page) => `new ${page}`;
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it("reads a page from the wiki and keeps a copy, also of a page below another", async () => {
    expect(await reader()("Add-ons/Yamaoka%27s_Haunting")).toBe("new Add-ons/Yamaoka%27s_Haunting");
    expect(await readdir(folder)).toEqual(["Add-ons_Yamaoka_27s_Haunting.html"]);
    expect(await reader(false)("Add-ons/Yamaoka%27s_Haunting")).toBe(
      "new Add-ons/Yamaoka%27s_Haunting",
    );
    expect(asked).toHaveLength(1);
  });

  it("asks a wiki that's down once, and takes the copies for all pages", async () => {
    const first = reader();
    await first("Perks");
    await first("Items");
    wiki = () => null;
    asked = [];
    const read = reader();
    expect(await read("Perks")).toBe("new Perks");
    expect(await read("Items")).toBe("new Items");
    expect(await read("Powers")).toBeNull();
    expect(asked).toEqual(["Perks"]);
    expect(told).toHaveLength(1);
    expect(told[0]).toContain("Perks answered 503");
  });

  it("goes on asking after a page the wiki doesn't have", async () => {
    await reader()("Powers");
    asked = [];
    wiki = (page) => {
      if (page === "Powers" || page === "Maps") throw new NotFoundError(`${page} answered 404`);
      return `new ${page}`;
    };
    const read = reader();
    expect(await read("Powers")).toBe("new Powers");
    expect(await read("Maps")).toBeNull();
    expect(await read("Items")).toBe("new Items");
    expect(asked).toEqual(["Powers", "Maps", "Items"]);
    expect(told).toHaveLength(2);
  });

  it("offline, never asks the wiki", async () => {
    expect(await reader(false)("Perks")).toBeNull();
    expect(asked).toEqual([]);
  });
});
