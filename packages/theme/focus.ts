/**
 * Moving the focus as panels, menus and buttons come and go, so the keyboard and screen readers
 * carry on from a place that makes sense. Safari does two things its own way. A clicked button
 * doesn't get the focus there, so for what opens from one the last click tells which it was. And
 * what a page focuses may be drawn with a ring after a click or tap, or without one after a key;
 * here, as in other browsers, that goes by what was used last.
 */
let clicked: HTMLElement | null = null;
/** The mouse or a finger was used last, not a key. */
let pointed = false;

if (typeof document !== "undefined") {
  const first = { capture: true };
  document.addEventListener("pointerdown", () => (pointed = true), first);
  document.addEventListener("keydown", () => (pointed = false), first);
  document.addEventListener(
    "click",
    (event) => {
      clicked = event.target instanceof Element ? event.target.closest("button") : null;
    },
    first,
  );
}

/** Focuses an element, with a ring around it unless the mouse or a finger led here. */
export function focusOn(element: HTMLElement | null | undefined, options?: FocusOptions) {
  element?.focus({ ...options, focusVisible: !pointed });
}

/** Before opening a panel or menu: focuses the button that was clicked for it, if nothing is. */
export function focusOpener() {
  if (document.activeElement && document.activeElement !== document.body) return;
  focusOn(clicked, { preventScroll: true });
}

/** Opens a panel over the page. Its `close` event is for `unring`. */
export function showPanel(panel: HTMLDialogElement | undefined) {
  focusOpener();
  panel?.showModal();
  unring();
}

/** As a panel opens and closes the browser itself moves the focus: no ring after a click or tap. */
export function unring() {
  const now = document.activeElement;
  if (!pointed || !(now instanceof HTMLElement) || !now.matches("button:focus-visible")) return;
  now.blur();
  focusOn(now, { preventScroll: true });
}
