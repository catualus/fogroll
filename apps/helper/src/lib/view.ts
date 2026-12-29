/**
 * What's drawn away from the main window, which works it out and sends it over: the card in the
 * overlay and in OBS, and the result buttons on a paired phone.
 */
import type { RemotePad } from "@fogroll/remote";
import { judge, recentMatches, type MatchDetails, type Result } from "@fogroll/streak";
import type { OverlayView } from "./bridge.ts";
import { iconUrl } from "./data.ts";
import type { Helper } from "./helper.svelte.ts";
import { ruleLabel } from "./labels.ts";

type Uses = Pick<
  Helper,
  | "ask"
  | "data"
  | "gatesMatter"
  | "hatchMatters"
  | "hooksNeeded"
  | "ironman"
  | "language"
  | "overlay"
  | "results"
  | "shown"
  | "side"
  | "streak"
  | "summary"
  | "twitch"
  | "vote"
>;

/** Hooks counted, of those the rules need; null when they need none. */
const hooksOf = ({ hooksNeeded, results }: Uses) =>
  hooksNeeded ? { count: results.hooks, need: hooksNeeded } : null;

export function overlayView(helper: Uses): OverlayView {
  const { ironman, overlay, results, shown, side, streak, summary } = helper;
  const icons = helper.data?.icons;
  const lives = streak.rules?.lives ?? 0;
  return {
    current: summary.current,
    best: summary.best,
    mode: streak.mode,
    rule: ruleLabel(streak.rules, side),
    lives: lives > 0 ? { left: summary.livesLeft, max: lives } : null,
    hooks: hooksOf(helper),
    ironman: ironman ? { beaten: ironman.beaten, total: ironman.total } : null,
    character: shown
      ? {
          name: shown.character.name,
          role: shown.character.role,
          portrait: iconUrl(icons?.characters[shown.character.id]),
        }
      : null,
    perks: (shown?.perks ?? []).map((perk) => ({
      name: perk.name,
      icon: iconUrl(icons?.perks[perk.id]),
    })),
    lang: helper.language.shown,
    challenge: shown?.challenge ?? null,
    recent: recentMatches(streak, 6).map((m) => m.result),
    last: results.last,
    notice: overlay.notice,
    opacity: overlay.settings.opacity,
    scale: overlay.settings.scale,
    corner: overlay.settings.corner,
  };
}

/** The result buttons, as a phone draws them. */
export function phonePad(helper: Uses): RemotePad {
  const { ask, overlay, results, side, streak, twitch, vote } = helper;
  const counts: Result[] = [0, 1, 2, 3, 4].map((n) => {
    const details: MatchDetails | null =
      side === "killer"
        ? { side, kills: n, hooks: results.hooks }
        : side === "survivor"
          ? { side, escapes: n }
          : null;
    return (details && judge(streak.rules, details)) ?? "loss";
  });
  return {
    ask,
    counts,
    hatch: helper.hatchMatters,
    overlay: overlay.settings.enabled,
    hooks: hooksOf(helper),
    gates: helper.gatesMatter,
    // Signed out by Twitch, it stays until it has been said why the vote is off.
    ...(twitch.login || vote.said ? { vote: { on: vote.on, said: vote.said } } : {}),
  };
}
