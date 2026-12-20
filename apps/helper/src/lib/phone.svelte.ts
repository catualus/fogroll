/**
 * Phone control. The helper and a paired phone both connect out to the relay on the website
 * (apps/relay), which passes end-to-end encrypted messages between them (packages/remote): the
 * phone sends the same actions as the hotkeys, and the helper sends back the streak and loadout.
 *
 * Pairing is a secret in the QR code the Phone page shows; "Unpair all phones" makes a new one.
 */
import {
  newSecret,
  parseAction,
  RelayLink,
  ReplayGuard,
  type LinkStatus,
  type Peers,
  type StateMessage,
} from "@fogroll/remote";
import { SITE } from "./data.ts";
import type { Helper } from "./helper.svelte.ts";

/** The relay, on the website (in development, the local preview passes it to `pnpm relay`). */
export const RELAY = `${SITE}/relay`;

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
  #timer: ReturnType<typeof setTimeout> | undefined;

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
    this.#link?.close();
    this.#link = null;
    this.status = "off";
    this.peers = { helper: false, phones: 0 };
  }

  #onMessage(message: unknown) {
    const action = parseAction(message);
    if (!action || !this.#guard.accept(action)) return;
    const helper = this.#helper;
    const before = helper.announced;
    helper.act(action.action);
    const said =
      helper.announced !== before
        ? helper.announcement
        : action.action === "overlay"
          ? `Overlay ${helper.overlay.enabled ? "on" : "off"}.`
          : "Done.";
    this.#reply = { id: action.id, text: said };
    this.update();
  }

  /**
   * Sends the phones the current state, soon: changes that come together go as one message. The
   * relay keeps the last one, so a phone that connects later sees it straight away.
   */
  update() {
    if (!this.#link) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      const link = this.#link;
      if (!link || this.status !== "open") return;
      const { opacity: _opacity, scale: _scale, ...view } = this.#helper.view;
      const message: StateMessage = {
        type: "state",
        view,
        pad: this.#helper.pad,
        reply: this.#reply,
      };
      this.#reply = null;
      void link.send(message);
    }, 80);
  }
}
