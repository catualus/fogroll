/**
 * Chat votes: the viewers of a Twitch stream pick the perk that goes, by typing its number in the
 * chat, and the helper rolls it again. The chat is only read while a vote is on (chat.ts), and
 * who voted for what (ballot.ts) is forgotten with it.
 */
import type { CardVote } from "@fogroll/overlay/view.ts";
import type { VoteWish } from "@fogroll/remote";
import { Ballot, winner } from "./ballot.ts";
import { twitchListen } from "./bridge.ts";
import { Chat } from "./chat.ts";
import type { Helper } from "./helper.svelte.ts";
import { nameIn } from "./loadout.ts";
import { DEFAULT_SETTINGS, type VoteSettings } from "./settings.ts";

/** How long votes still count after the end, as viewers see the stream a few seconds late (ms). */
const GRACE = 5_000;
/** How long the card shows what came of it (ms). */
const OUTCOME = 8_000;
/** How long the window and phones do, and whatever else was said last (ms). */
const SAID = 60_000;
/** How long after a vote's end no other is started (ms). */
const AFTER = 2_000;
/**
 * However busy the chat is, the counts on show change no more often than this (ms). Each change is
 * drawn in the window, over the game and in OBS, and read by people.
 */
const STEP = 500;

type Uses = Pick<
  Helper,
  "announcement" | "overlay" | "roller" | "saveSettings" | "shown" | "twitch"
>;

export class ChatVote {
  readonly #helper: Uses;
  settings = $state.raw<VoteSettings>(DEFAULT_SETTINGS.vote);
  /** A vote was asked for, and the chat isn't connected yet. */
  starting = $state(false);
  /** The vote, as the card shows it; null when there's none, or it's still starting. */
  now = $state.raw<CardVote | null>(null);
  /** The chat's connection was lost and is being made again: until then, no votes come. */
  lost = $state(false);
  /** What can be voted for, in the order of the numbers. */
  options = $state.raw<readonly string[]>([]);
  /** What was said last of a vote on this loadout, such as what came of it; empty once it's old. */
  said = $state("");
  /** Whether there's a vote to end or call off. */
  on = $derived(this.starting || (this.now !== null && this.now.state !== "over"));

  #chat: Chat | null = null;
  #ballot: Ballot | null = null;
  /** The slots of the perks voted on, in the same order. */
  #slots: readonly number[] = [];
  /** What the vote does next: it closes, it's over, the card forgets it. */
  #next: ReturnType<typeof setTimeout> | undefined;
  /** The counts changed, and show soon. */
  #step: ReturnType<typeof setTimeout> | undefined;
  /** What was said last gets old. */
  #old: ReturnType<typeof setTimeout> | undefined;
  /** When the last vote ended with an outcome, by `performance.now()`. */
  #ended = -Infinity;

  constructor(helper: Uses) {
    this.#helper = helper;
  }

  setSeconds(seconds: number) {
    this.settings = { seconds };
    this.#helper.saveSettings();
  }

  /**
   * What the button, the hotkey and the phone do: start a vote, or end the one that's on. A phone
   * can show how things were a moment ago, so it says which of the two is `wanted`.
   */
  press(wanted?: VoteWish) {
    if (wanted && (wanted === "end") !== this.on) return;
    if (this.starting) this.callOff();
    else if (this.on) this.finish();
    // Meant to end the vote that just did: another one would take its outcome off the card.
    else if (performance.now() - this.#ended < AFTER) return;
    else if (this.#helper.twitch.available) this.#start();
  }

  /** Why there can't be a vote now; null when there can. */
  #whyNot(): string | null {
    const { shown, twitch } = this.#helper;
    if (!twitch.login) return "Sign in to Twitch on the Overlay page first, for your chat to vote.";
    if (!shown) return "There's no loadout to vote on yet.";
    if (shown.adept) return "Adept's perks come with the character, so there's nothing to vote on.";
    if (shown.perks.length === 0) return "This loadout has no perks to vote on.";
    return null;
  }

  #start() {
    this.drop();
    const { shown } = this.#helper;
    const whyNot = this.#whyNot();
    if (whyNot || !shown) return this.#say(whyNot ?? "");
    this.#slots = shown.perkSlots;
    this.options = [...shown.perks.map((perk) => perk.name), "Keep them all"];
    const ballot = (this.#ballot = new Ballot(this.options.length));
    this.starting = true;
    this.#say("Connecting to your Twitch chat…");
    this.#chat = new Chat({
      listen: twitchListen,
      onReady: () => {
        this.lost = false;
        if (this.starting) this.#open();
      },
      onLost: () => (this.lost = true),
      onMessage: (voter, text) => {
        if (ballot.cast(voter, text)) this.#step ??= setTimeout(() => this.#count(), STEP);
      },
      onEnd: (why) => {
        this.drop();
        this.#say(why);
        // The streamer may have taken the access back, and then what's kept of it has to go now.
        void this.#helper.twitch.check();
      },
    });
  }

  #open() {
    const { seconds } = this.settings;
    this.starting = false;
    const ends = Date.now() + seconds * 1000;
    const counts = this.options.map(() => 0);
    this.now = { state: "open", counts, ends, won: null, out: null };
    this.#next = setTimeout(() => this.#close(), seconds * 1000);
    this.#tell(`Your chat has ${seconds} seconds to vote a perk out.`);
    // The card shows the vote now, which says more than that it's being connected.
    this.#helper.overlay.notice = null;
  }

  #count() {
    this.#step = undefined;
    if (this.now && this.#ballot) this.now = { ...this.now, counts: this.#ballot.counts };
  }

  #close() {
    if (this.now) this.now = { ...this.now, state: "closing" };
    this.#next = setTimeout(() => this.finish(), GRACE);
  }

  /** Ends the vote, and rolls the perk again that had the most votes. */
  finish() {
    if (!this.now || !this.#ballot) return;
    const { ends } = this.now;
    const { counts } = this.#ballot;
    const slots = this.#slots;
    const { lost } = this;
    // Over before the roll, as other perks drop a vote that's on.
    this.drop();
    this.#ended = performance.now();
    const won = winner(counts);
    const all = counts.reduce((sum, count) => sum + count);
    const votes = `${counts[won ?? 0]} of ${all} ${all === 1 ? "vote" : "votes"}`;
    let out: string | null = null;
    let said: string;
    if (won === null) {
      said = lost
        ? "The connection to your Twitch chat was lost, so no votes came in and all perks stay."
        : "Nobody voted, so all perks stay.";
    } else if (won === slots.length) said = `Your chat keeps all perks, with ${votes}.`;
    else {
      const helper = this.#helper;
      const slot = slots[won]!;
      const before = nameIn(helper.shown, slot);
      helper.roller.rerollSlot(slot);
      const after = nameIn(helper.shown, slot);
      said = `Your chat voted out ${before}, with ${votes}.`;
      if (after === before) said += " Nothing else can be rolled there, so it stays.";
      else {
        out = before;
        said += ` Now it's ${after}.`;
      }
    }
    if (won !== null && lost) said += " The chat's connection was lost, so votes may be missing.";
    // The card has its own words for it.
    this.now = { state: "over", counts, ends, won, out, lost };
    this.#next = setTimeout(() => (this.now = null), OUTCOME);
    this.#tell(said);
  }

  /** Stops a vote: everything stays. */
  callOff() {
    this.drop();
    this.#say("The vote is off, so all perks stay.");
  }

  /** Forgets the vote and hangs up, without a word: what was voted on isn't on show any more. */
  drop() {
    this.#chat?.close();
    this.#chat = null;
    this.#ballot = null;
    clearTimeout(this.#next);
    clearTimeout(this.#old);
    clearTimeout(this.#step);
    this.#step = undefined;
    this.starting = false;
    this.lost = false;
    this.now = null;
    this.said = "";
  }

  /** Says it in the window and on phones. */
  #tell(text: string) {
    this.said = text;
    this.#helper.announcement = text;
    clearTimeout(this.#old);
    // That a vote is on is no old news while it is, which can be longer.
    if (!this.on) this.#old = setTimeout(() => (this.said = ""), SAID);
  }

  /** Says it there and on the card over the game. */
  #say(text: string) {
    this.#tell(text);
    this.#helper.overlay.flash(text);
  }
}
