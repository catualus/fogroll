/** What an open page asks the site for, and what can come of it. */
import type { BeforeNavigate } from "$app/navigation";

/** How long the site may take to say that a page is there, before it counts as out of reach. */
const PATIENCE = 10_000;

/**
 * The site answered, but won't give what was asked for. Asking again doesn't change that: the page
 * may have been open for so long that updates have replaced its files, or Cloudflare wants to check
 * first whether the visitor is human.
 */
export class Refused extends Error {}

/** How many of the site's files the open page is waiting for. */
let awaited = 0;

/** Whether it's waiting for any. */
export const waiting = () => awaited > 0;

/**
 * The content of one of the site's JSON files. When it gets lost on the way it's asked for once
 * more, at once and quietly: a phone that changes from Wi-Fi to mobile data loses what's under way,
 * and has the next one within a moment.
 */
export async function siteFile<T>(url: string): Promise<T> {
  const ask = async () => {
    const response = await fetch(url);
    return { status: response.status, content: response.ok && ((await response.json()) as T) };
  };
  awaited++;
  const { status, content } = await ask()
    .catch(ask)
    .finally(() => awaited--);
  if (content) return content;
  const problem = `${url} didn't load (HTTP ${status}).`;
  throw status < 500 ? new Refused(problem) : new Error(problem);
}

/** Whether the open page is being loaded again. */
let reloading = false;

/**
 * Loads the open page again, whole. Nothing else helps one whose scripts didn't all load: while it
 * stays open, its browser remembers which it couldn't get, and every link that needs one of them
 * fails. That's done only once the site answers: without a connection it would end on the browser's
 * own error page, which the site added to a phone's home screen has no button to leave.
 */
export async function wholePage(): Promise<() => void> {
  // From the site itself, not from the browser's cache.
  const { status } = await fetch(location.href, {
    method: "HEAD",
    cache: "no-store",
    // Missing in Safari before 16, as on iPhones that stay on iOS 15.
    signal: AbortSignal.timeout?.(PATIENCE),
  });
  // Any other answer is for the visitor to see, as Cloudflare's check is.
  if (status >= 500) throw new Error(`The site is in trouble (HTTP ${status}).`);
  return () => {
    reloading = true;
    location.reload();
  };
}

/**
 * A page that's being loaded again can still be used until the new one is here, and a link tapped
 * by then would lead to the wrong page: the new one takes the place of whatever opened in the old
 * one. Loaded whole as well, the page the link leads to comes instead.
 */
export function overtake({ type, to, willUnload, cancel }: BeforeNavigate) {
  if (!reloading || willUnload) return;
  if (type === "link" && to) {
    cancel();
    location.href = to.url.href;
  }
  // Going back, the address is already that page's.
  if (type === "popstate") location.reload();
}
