import { goto } from "$app/navigation";
import { navigating } from "$app/state";

/**
 * Whether another page is on its way: a link was followed, or Back or Forward. Derived, so that an
 * effect asking for it runs again when that changes, but not for each address written.
 */
const leaving = $derived(navigating.type === "link" || navigating.type === "popstate");

/**
 * Keeps a page's address in step with what it shows, without a page change or a new entry in the
 * browser's history. To be called in an effect.
 *
 * While another page is on its way the address stays as it is: SvelteKit would give that page up
 * for this, so the tap that asked for it would do nothing. If this page is the one that stays, the
 * effect runs again.
 */
export function keepAddress(address: string) {
  if (leaving) return;
  const { href } = new URL(address, location.href);
  if (href !== location.href) void goto(href, { shallow: true, replace: true });
}
