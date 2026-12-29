/**
 * Phone control. The helper and a paired phone both connect out to the relay on the website
 * (apps/relay), which passes end-to-end encrypted messages between them (packages/remote): the
 * phone sends the same actions as the hotkeys, and the helper sends back the streak and loadout.
 *
 * Pairing is a secret in the QR code the Phone page shows; "Unpair all phones" makes a new one.
 */
import { decodeLoadout } from "@fogroll/engine";
import {
  fit,
  newSecret,
  parseAction,
  RelayLink,
  REMOTE_CHARACTERS,
  ReplayGuard,
  type LinkStatus,
  type Peers,
  type RemoteCharacter,
  type RemoteMatch,
  type RemoteStats,
  type StateMessage,
} from "@fogroll/remote";
import { recentMatches } from "@fogroll/streak";
import { stats, winRate, type CharacterStats } from "@fogroll/streak/stats";
import { iconUrl, SITE } from "./data.ts";
import type { Helper } from "./helper.svelte.ts";
import { detailLabel } from "./labels.ts";
import { withoutPerks } from "./loadout.ts";

/** Three decimals are plenty for a percentage or an average, and keep the message small. */
const round = (value: number | null) => (value === null ? null : Math.round(value * 1000) / 1000);

/** The relay, on the website (in development, the local preview passes it to `pnpm relay`). */
export const RELAY = `${SITE}/relay`;

/** How many answers are kept: phones ask again within minutes, and few are paired. */
const ANSWERS = 20;

/** Changes this close together (ms) go to the phones as one message. */
const TOGETHER = 80;
/** How long until a message that got lost is sent again (ms): twice as long each time, up to this. */
const AGAIN = 2_000;
const AGAIN_MOST = 30_000;

export class Phone {
  /** off: phone control isn't on. */
  status = $state<LinkStatus | "off">("off");
  peers = $state.raw<Peers>({ helper: false, phones: 0 });
  #helper: Helper;
  #link: RelayLink | null = null;
  /** Each connect gets a number, so a slow one that finishes late is thrown away. */
  #attempt = 0;
  #guard = new ReplayGuard();
  #reply: StateMessage["reply"] = null;
  /** The latest answers, by request, for a phone that asks again as it never got one. */
  #answers = new Map<string, string>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether a message is on its way, and whether there's more to say once it's there. */
  #sending = false;
  #more = false;
  /** Messages lost in a row. */
  #lost = 0;

  constructor(helper: Helper) {
    this.#helper = helper;
  }

  /** The address a phone opens: the secret goes after the #, so it never reaches a server. */
  get link(): string | null {
    const secret = this.#helper.phoneSettings.secret;
    return secret ? `${SITE}/remote/#${secret}` : null;
  }

  async turnOn() {
    const secret = this.#helper.phoneSettings.secret ?? newSecret();
    this.#helper.setPhoneSettings({ enabled: true, secret });
    await this.connect();
  }

  turnOff() {
    this.#helper.setPhoneSettings({ ...this.#helper.phoneSettings, enabled: false });
    this.close();
  }

  /** A new secret: every paired phone stops working, and has to scan the new code. */
  async unpairAll() {
    this.#helper.setPhoneSettings({ enabled: true, secret: newSecret() });
    await this.connect();
  }

  async connect() {
    this.close();
    const secret = this.#helper.phoneSettings.secret;
    if (!secret) return;
    const attempt = ++this.#attempt;
    this.status = "connecting";
    const link = await RelayLink.connect({
      relay: RELAY,
      secret,
      role: "helper",
      onMessage: (message) => this.#onMessage(message),
      onChange: (status, peers) => {
        if (attempt !== this.#attempt) return;
        // Send the state when connected, and again when a phone joins.
        const opened = status === "open" && this.status !== "open";
        const joined = peers.phones > this.peers.phones;
        this.status = status;
        this.peers = peers;
        if (status === "open" && (opened || joined)) this.update();
      },
    });
    if (attempt !== this.#attempt) link.close();
    else this.#link = link;
  }

  close() {
    this.#attempt++;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#link?.close();
    this.#link = null;
    this.#sending = this.#more = false;
    this.#lost = 0;
    this.status = "off";
    this.peers = { helper: false, phones: 0 };
  }

  #onMessage(message: unknown) {
    const action = parseAction(message);
    if (!action) return;
    if (!this.#guard.accept(action)) {
      // Done already: only the answer is sent again. Or it was sent too long ago, by the clock of a
      // phone that missed the last state: with a new one it's right when it asks again.
      const text = this.#answers.get(action.id);
      if (text !== undefined) this.#answer(action.id, text);
      else this.update();
      return;
    }
    const helper = this.#helper;
    const before = helper.announced;
    if (action.action === "vote") helper.vote.press(action.vote);
    else helper.act(action.action);
    const said =
      // What there is to say of a vote changes while it's on, and phones are sent it anyway.
      action.action === "vote" && helper.pad.vote
        ? ""
        : helper.announced !== before
          ? withoutPerks(helper.announcement, helper.shown)
          : action.action === "overlay"
            ? `Overlay ${helper.overlay.settings.enabled ? "on" : "off"}.`
            : "Done.";
    this.#answers.set(action.id, said);
    if (this.#answers.size > ANSWERS) {
      this.#answers.delete(this.#answers.keys().next().value!);
    }
    this.#answer(action.id, said);
  }

  #answer(id: string, text: string) {
    this.#reply = { id, text };
    this.update();
  }

  /**
   * Sends the phones the current state, soon: changes that come together go as one message. The
   * relay keeps the last one, for a phone that connects while the helper is away.
   */
  update(after = TOGETHER) {
    if (!this.#link) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.#send();
    }, after);
  }

  /**
   * Sends the state as it is now. One message at a time, so none overtakes the next and leaves the
   * phones with the older one. One that got lost is made up for: nothing else may change for hours.
   */
  async #send() {
    const link = this.#link;
    // With no phone there, nothing is sent: one joining is sent the state then (see onChange).
    if (!link || this.status !== "open" || this.peers.phones === 0) return;
    if (this.#sending) {
      this.#more = true;
      return;
    }
    // The overlay's own: how it looks, and the notice it shows for a few seconds.
    const { opacity: _o, scale: _s, corner: _c, notice: _n, ...view } = this.#helper.view;
    const message: StateMessage = {
      type: "state",
      view,
      pad: this.#helper.pad,
      history: this.#history(),
      stats: this.#stats(),
      reply: this.#reply,
      clock: Date.now(),
    };
    fit(message);
    this.#reply = null;
    this.#more = false;
    this.#sending = true;
    const sent = (await link.send(message).catch(() => "failed")) === "sent";
    // Closed meanwhile, or connected anew.
    if (link !== this.#link) return;
    this.#sending = false;
    if (sent) {
      this.#lost = 0;
      if (this.#more) this.update(0);
      return;
    }
    this.#reply ??= message.reply;
    const wait = Math.min(AGAIN * 2 ** this.#lost++, AGAIN_MOST);
    // Unless something changed just now, which is about to be sent anyway.
    if (this.#timer === undefined) this.update(wait);
  }

  /** The last ten results, as the phone lists them. */
  #history(): RemoteMatch[] {
    const helper = this.#helper;
    return recentMatches(helper.streak, 10).map((m) => {
      const id = m.loadout ? decodeLoadout(m.loadout)?.characterId : null;
      return {
        result: m.result,
        character: helper.characterName(m.loadout),
        portrait: id ? iconUrl(helper.data?.icons.characters[id]) : null,
        detail: m.result === "void" ? "" : detailLabel(m),
        at: m.at,
      };
    });
  }

  /** The History page's stats, across all modes. */
  #stats(): RemoteStats {
    const helper = this.#helper;
    const characters = helper.data?.index.snapshot.characters;
    const s = stats(helper.streak, {
      roleOf: (id) => characters?.[id]?.role ?? null,
      older: helper.file.older,
    });
    const remote = (c: CharacterStats): RemoteCharacter => ({
      name: characters?.[c.id]?.name ?? "Unknown",
      side: c.side,
      matches: c.matches,
      wins: c.wins,
      losses: c.losses,
      draws: c.draws,
      winRate: round(winRate(c)),
      kills: round(c.kills),
      escaped: round(c.escaped),
    });
    const playing = helper.shown?.character.id;
    const current = s.characters.find((c) => c.id === playing);
    return {
      matches: s.all.matches,
      winRate: round(winRate(s.all)),
      best: s.best,
      killer: s.killer.matches
        ? {
            matches: s.killer.matches,
            winRate: round(winRate(s.killer)),
            kills: round(s.killer.kills),
          }
        : null,
      survivor: s.survivor.matches
        ? {
            matches: s.survivor.matches,
            winRate: round(winRate(s.survivor)),
            escaped: round(s.survivor.escaped),
          }
        : null,
      current: current ? remote(current) : null,
      characters: s.characters.slice(0, REMOTE_CHARACTERS).map(remote),
      more: Math.max(0, s.characters.length - REMOTE_CHARACTERS),
    };
  }
}
