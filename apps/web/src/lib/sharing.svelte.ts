import { tick } from "svelte";
import { drawBuild, type PictureOf } from "./picture.ts";
import { fold } from "./search.ts";

/** "share" opens the phone's own menu, with every chat it has. */
export type PictureWay = "share" | "copy" | "save";

/** How a picture can be passed on here, the best way first. */
export function pictureWays(): PictureWay[] {
  const files = [new File([""], "build.jpg", { type: "image/jpeg" })];
  // Computers have such a menu too, but there it's quicker to paste.
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files })) {
    return ["share", "save"];
  }
  return typeof ClipboardItem === "function" && navigator.clipboard ? ["copy", "save"] : ["save"];
}

/** What the file is called, without an ending: "fogroll-the-skull-merchant". */
export const pictureName = (character: string) =>
  `fogroll-${fold(character).replace(/[^a-z\d]+/g, "-")}`;

/** How long it says what it has done. */
const MOMENT = 2500;
/** Most pictures are ready by then. For the others, it says that it's at it. */
const SOON = 300;
/** After this something is wrong, such as an icon that neither comes nor fails. */
const TOO_LONG = 12_000;

const MAKING = "Making the picture…";

/** Passes a build on: its link, or a picture of it. */
export class Sharing {
  /** What was just done, for a moment. */
  said = $state<string | null>(null);
  /** What didn't work, until something does. */
  problem = $state<string | null>(null);
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** A picture that was ready too late for the share menu, which only opens right after a tap. */
  #late: { build: string; picture: Blob } | null = null;

  /** Another build is on the page. */
  clear() {
    clearTimeout(this.#timer);
    this.said = null;
    this.problem = null;
  }

  /** Off, and on once the page has caught up: so the same words are read out again, too. */
  async #say(words: string) {
    this.clear();
    await tick();
    this.said = words;
    this.#timer = setTimeout(() => (this.said = null), MOMENT);
  }

  async #fail(words: string) {
    this.clear();
    await tick();
    this.problem = words;
  }

  async link(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      await this.#say("Link copied");
    } catch {
      await this.#fail("Couldn’t copy the link. Copy it from your browser’s address bar instead.");
    }
  }

  /** To be called right in the click: a moment later, browsers don't let a page copy or share. */
  async picture(way: PictureWay, build: PictureOf, name: string) {
    const type = way === "share" ? "image/jpeg" : "image/png";
    const key = JSON.stringify(build);
    const late = way === "share" && this.#late?.build === key ? this.#late.picture : null;
    this.#late = null;

    const picture = late ? Promise.resolve(late) : inTime(drawBuild(build, type));
    const slow = setTimeout(() => (this.said = MAKING), SOON);
    /** What kept it from being made, if anything did. */
    const unmade = picture
      .then(() => null, nameOf)
      .finally(() => {
        clearTimeout(slow);
        if (this.said === MAKING) this.said = null;
      });

    try {
      if (way === "copy") {
        // Before it's drawn, as Safari only takes it right in the click.
        await navigator.clipboard.write([new ClipboardItem({ [type]: picture })]);
        await this.#say("Picture copied");
      } else if (way === "save") {
        save(await picture, `${name}.png`);
        this.problem = null;
      } else {
        const file = new File([await picture], `${name}.jpg`, { type });
        // Alone: with a link or words beside it, iPhones leave out the picture.
        await navigator.share({ files: [file] });
        this.problem = null;
      }
    } catch (error) {
      const what = nameOf(error);
      const why = await unmade;
      if (why === "SecurityError") {
        await this.#fail(
          "Your browser keeps sites from making pictures. Allow canvas data for this site, then try again.",
        );
      } else if (why) {
        await this.#fail("Couldn’t make the picture. Try again in a moment.");
      } else if (way === "copy") {
        await this.#fail("Couldn’t copy the picture. Choose “Save picture” instead.");
      } else if (what === "AbortError" || what === "InvalidStateError") {
        // Closed without choosing a chat, or still open from the tap before.
        this.problem = null;
      } else if (what === "NotAllowedError" && !late) {
        this.#late = { build: key, picture: await picture };
        await this.#fail(
          "The picture took a while, but it’s ready now. Choose “Share picture” again.",
        );
      } else {
        await this.#fail("Couldn’t share the picture. Choose “Save picture” instead.");
      }
    }
  }
}

/** What browsers call an error, or only "Error" for one that isn't theirs. */
const nameOf = (error: unknown) => (error instanceof DOMException ? error.name : "Error");

/** Fails if it takes too long. */
function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("It took too long")), TOO_LONG);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Downloads it, which the browser shows by itself. */
function save(picture: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(picture);
  link.download = name;
  link.click();
  // Not at once: some browsers only start reading it then.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
