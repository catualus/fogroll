import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawBuild, type PictureOf } from "./picture.ts";
import { pictureName, pictureWays, Sharing } from "./sharing.svelte.ts";

vi.mock("./picture.ts", () => ({ drawBuild: vi.fn<typeof drawBuild>() }));

const BUILD: PictureOf = {
  role: "killer",
  character: "The Lanternist",
  portrait: null,
  challenge: null,
  perks: [{ name: "Night Watch", icon: null }, null, null, null],
  extras: [],
  lang: "en",
};
const NAME = "fogroll-the-lanternist";

/** What was copied, with its pictures drawn. */
let copied: Record<string, Blob>[];
let write: ReturnType<typeof vi.fn<(items: { data: Record<string, Promise<Blob>> }[]) => unknown>>;
let share: ReturnType<typeof vi.fn<(what: ShareData) => Promise<void>>>;

class ClipboardItem {
  data: Record<string, Promise<Blob>>;
  constructor(data: Record<string, Promise<Blob>>) {
    this.data = data;
  }
}

/** Opens the page on a computer or a phone, in a browser that can do so much. */
function open(on: "computer" | "phone", can: { copy?: boolean; share?: boolean } = {}) {
  const { copy = true, share: shares = true } = can;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)" && on === "phone",
  }));
  vi.stubGlobal("navigator", {
    clipboard: { write, writeText: write },
    ...(shares && {
      share,
      canShare: ({ files }: ShareData) => files?.every((file) => file.type === "image/jpeg"),
    }),
  });
  vi.stubGlobal("ClipboardItem", copy ? ClipboardItem : undefined);
}

/** The next picture is ready after so long. */
const drawn = (after = 0) =>
  vi
    .mocked(drawBuild)
    .mockImplementationOnce(
      (_, type) => new Promise((done) => setTimeout(() => done(new Blob(["."], { type })), after)),
    );
const refuses = (name: string) => () => Promise.reject(new DOMException("No", name));
const later = (time = 0) => vi.advanceTimersByTimeAsync(time);

beforeEach(() => {
  vi.useFakeTimers();
  copied = [];
  write = vi.fn(async (items) => {
    for (const { data } of items) {
      const [type, picture] = Object.entries(data)[0]!;
      // If there's no picture, a browser may fail with an error of its own.
      copied.push({ [type]: await picture.catch(refuses("NotAllowedError")) });
    }
  });
  share = vi.fn(async () => {});
  open("computer");
});
afterEach(() => {
  vi.mocked(drawBuild).mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("how a picture can be passed on", () => {
  it("is by copying it on a computer, even one with a share menu", () => {
    expect(pictureWays()).toEqual(["copy", "save"]);
  });

  it("is with the share menu on a phone, where its browser lets files through", () => {
    open("phone");
    expect(pictureWays()).toEqual(["share", "save"]);
    open("phone", { share: false });
    expect(pictureWays()).toEqual(["copy", "save"]);
  });

  it("is always at least as a file", () => {
    open("computer", { copy: false });
    expect(pictureWays()).toEqual(["save"]);
    open("phone", { copy: false, share: false });
    expect(pictureWays()).toEqual(["save"]);
  });
});

it("names the file after the character, in plain letters", () => {
  expect(pictureName("The Skull Merchant")).toBe("fogroll-the-skull-merchant");
  expect(pictureName('William "Bill" Overbeck')).toBe("fogroll-william-bill-overbeck");
  expect(pictureName("The Onryō")).toBe("fogroll-the-onryo");
  expect(pictureName("Ashley J. Williams")).toBe("fogroll-ashley-j-williams");
});

describe("copying the link", () => {
  const LINK = "https://fogroll.example/roll/?c=lanternist";
  /** What the page shows from now until everything has been done that waits for no timer. */
  const shown = async (sharing: Sharing) => {
    const all = new Set<string>();
    for (let i = 0; i < 20; i++) {
      all.add(sharing.said ?? sharing.problem ?? "nothing");
      await Promise.resolve();
    }
    return [...all];
  };

  it("says so for a moment", async () => {
    const link = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText: link } });
    const sharing = new Sharing();
    void sharing.link(LINK);
    expect(link).toHaveBeenCalledExactlyOnceWith(LINK);
    await later(2499);
    expect(sharing.said).toBe("Link copied");
    await later(1);
    expect(sharing.said).toBeNull();
  });

  it("says it again the next time, which is what makes it read out again", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: async () => {} } });
    const sharing = new Sharing();
    void sharing.link(LINK);
    await later(2000);
    void sharing.link(LINK);
    expect(await shown(sharing)).toEqual(["Link copied", "nothing"]);
    // And for as long as the first time.
    await later(2499);
    expect(sharing.said).toBe("Link copied");
    await later(1);
    expect(sharing.said).toBeNull();
  });

  it("points to the address bar where it can't", async () => {
    const words = "Couldn’t copy the link. Copy it from your browser’s address bar instead.";
    for (const clipboard of [{ writeText: refuses("NotAllowedError") }, undefined]) {
      vi.stubGlobal("navigator", { clipboard });
      const sharing = new Sharing();
      void sharing.link(LINK);
      await later();
      expect([sharing.said, sharing.problem]).toEqual([null, words]);
      void sharing.link(LINK);
      expect(await shown(sharing)).toContain("nothing");
      expect(sharing.problem).toBe(words);
      // It says so until something works.
      await later(60_000);
      expect(sharing.problem).toBe(words);
      vi.stubGlobal("navigator", { clipboard: { writeText: async () => {} } });
      void sharing.link(LINK);
      await later();
      expect([sharing.said, sharing.problem]).toEqual(["Link copied", null]);
    }
  });

  it("is forgotten once another build is on the page", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: async () => {} } });
    const sharing = new Sharing();
    void sharing.link(LINK);
    await later(1000);
    sharing.problem = "Couldn’t copy the picture. Choose “Save picture” instead.";
    sharing.clear();
    expect([sharing.said, sharing.problem]).toEqual([null, null]);
  });
});

describe("copying a picture", () => {
  it("hands it over right in the click, as Safari takes it only then", async () => {
    drawn(200);
    const sharing = new Sharing();
    void sharing.picture("copy", BUILD, NAME);
    // Nothing has been waited for yet.
    expect(write).toHaveBeenCalledOnce();
    await later(199);
    expect([copied, sharing.said]).toEqual([[], null]);
    await later(1);
    expect(drawBuild).toHaveBeenCalledExactlyOnceWith(BUILD, "image/png");
    expect(copied.map(Object.keys)).toEqual([["image/png"]]);
    expect([sharing.said, sharing.problem]).toEqual(["Picture copied", null]);
    await later(200);
    expect(sharing.said).toBe("Picture copied");
  });

  it("points to saving it where that isn't allowed", async () => {
    drawn();
    write.mockImplementation(refuses("NotAllowedError"));
    const sharing = new Sharing();
    void sharing.picture("copy", BUILD, NAME);
    await later();
    expect(sharing.said).toBeNull();
    expect(sharing.problem).toBe("Couldn’t copy the picture. Choose “Save picture” instead.");
  });
});

describe("sharing a picture from a phone", () => {
  beforeEach(() => open("phone"));

  it("gives it alone, as iPhones leave it out beside words or a link", async () => {
    drawn();
    const sharing = new Sharing();
    void sharing.picture("share", BUILD, NAME);
    await later();
    expect(drawBuild).toHaveBeenCalledExactlyOnceWith(BUILD, "image/jpeg");
    expect(share).toHaveBeenCalledOnce();
    const what = share.mock.calls[0]![0];
    expect(Object.keys(what)).toEqual(["files"]);
    expect(what.files!.map(({ name, type }) => [name, type])).toEqual([
      ["fogroll-the-lanternist.jpg", "image/jpeg"],
    ]);
    // The menu has said it all.
    expect([sharing.said, sharing.problem]).toEqual([null, null]);
  });

  it.each(["AbortError", "InvalidStateError"])(
    "is no problem when it's closed (%s)",
    async (why) => {
      drawn();
      share.mockImplementation(refuses(why));
      const sharing = new Sharing();
      void sharing.picture("share", BUILD, NAME);
      await later();
      expect([sharing.said, sharing.problem]).toEqual([null, null]);
    },
  );

  it("keeps one that came too late for the tap, for the next", async () => {
    drawn(6000);
    share.mockImplementationOnce(refuses("NotAllowedError"));
    const sharing = new Sharing();
    void sharing.picture("share", BUILD, NAME);
    await later(6000);
    expect(sharing.problem).toBe(
      "The picture took a while, but it’s ready now. Choose “Share picture” again.",
    );
    // This time it's there at once.
    void sharing.picture("share", { ...BUILD }, NAME);
    await later();
    expect(drawBuild).toHaveBeenCalledOnce();
    expect(share).toHaveBeenCalledTimes(2);
    expect(sharing.problem).toBeNull();
    // It's only good for once.
    drawn();
    void sharing.picture("share", BUILD, NAME);
    await later();
    expect(drawBuild).toHaveBeenCalledTimes(2);
  });

  it("doesn't take that one for another build", async () => {
    drawn(6000);
    share.mockImplementationOnce(refuses("NotAllowedError"));
    const sharing = new Sharing();
    void sharing.picture("share", BUILD, NAME);
    await later(6000);
    drawn();
    void sharing.picture("share", { ...BUILD, character: "The Bellkeeper" }, NAME);
    await later();
    expect(drawBuild).toHaveBeenCalledTimes(2);
  });

  it("points to saving it where it can't be shared at all", async () => {
    const words = "Couldn’t share the picture. Choose “Save picture” instead.";
    const sharing = new Sharing();
    drawn();
    share.mockRejectedValueOnce(new TypeError("No"));
    void sharing.picture("share", BUILD, NAME);
    await later();
    expect(sharing.problem).toBe(words);
    // Nor if it's always too late.
    drawn();
    share.mockImplementation(refuses("NotAllowedError"));
    void sharing.picture("share", BUILD, NAME);
    await later();
    void sharing.picture("share", BUILD, NAME);
    await later();
    expect(sharing.problem).toBe(words);
  });
});

describe("saving a picture", () => {
  it("downloads it, which the browser shows by itself", async () => {
    const click = vi.fn();
    const link = { href: "", download: "", click };
    vi.stubGlobal("document", { createElement: () => link });
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    drawn();
    const sharing = new Sharing();
    sharing.problem = "Couldn’t copy the picture. Choose “Save picture” instead.";
    void sharing.picture("save", BUILD, NAME);
    await later();
    expect(drawBuild).toHaveBeenCalledExactlyOnceWith(BUILD, "image/png");
    expect(click).toHaveBeenCalledOnce();
    expect(link).toMatchObject({
      href: expect.stringMatching(/^blob:/),
      download: "fogroll-the-lanternist.png",
    });
    expect([sharing.said, sharing.problem]).toEqual([null, null]);
    // Some browsers only read it a while later.
    await later(30_000);
    expect(revoke).not.toHaveBeenCalled();
    await later(30_000);
    expect(revoke).toHaveBeenCalledExactlyOnceWith(link.href);
  });
});

describe("a picture that takes long", () => {
  it("says so after a moment, until it's there", async () => {
    drawn(1000);
    const sharing = new Sharing();
    void sharing.picture("copy", BUILD, NAME);
    await later(299);
    expect(sharing.said).toBeNull();
    await later(1);
    expect(sharing.said).toBe("Making the picture…");
    await later(700);
    expect(sharing.said).toBe("Picture copied");

    open("phone");
    drawn(1000);
    void sharing.picture("share", BUILD, NAME);
    await later(999);
    expect(sharing.said).toBe("Making the picture…");
    await later(1);
    expect([share.mock.calls.length, sharing.said]).toEqual([1, null]);
  });

  it("is given up in the end, and when it can't be made", async () => {
    const words = "Couldn’t make the picture. Try again in a moment.";
    for (const way of ["copy", "share", "save"] as const) {
      const sharing = new Sharing();
      vi.mocked(drawBuild).mockReturnValueOnce(new Promise(() => {}));
      void sharing.picture(way, BUILD, NAME);
      await later(11_999);
      expect(sharing.said).toBe("Making the picture…");
      await later(1);
      expect([sharing.said, sharing.problem]).toEqual([null, words]);

      sharing.clear();
      vi.mocked(drawBuild).mockRejectedValueOnce(new Error("No canvas"));
      void sharing.picture(way, BUILD, NAME);
      await later();
      expect([sharing.said, sharing.problem]).toEqual([null, words]);
    }
    expect(copied).toEqual([]);
    expect(share).not.toHaveBeenCalled();
  });
});

it.each(["copy", "share", "save"] as const)(
  "says what to allow in a browser that hides what's drawn from sites (%s)",
  async (way) => {
    const sharing = new Sharing();
    vi.mocked(drawBuild).mockImplementationOnce(refuses("SecurityError"));
    void sharing.picture(way, BUILD, NAME);
    await later();
    expect([sharing.said, sharing.problem]).toEqual([
      null,
      "Your browser keeps sites from making pictures. Allow canvas data for this site, then try again.",
    ]);
    // Once it's allowed, the next try works.
    drawn();
    vi.stubGlobal("document", { createElement: () => ({ click: vi.fn() }) });
    void sharing.picture(way, BUILD, NAME);
    await later();
    expect(sharing.problem).toBeNull();
  },
);
