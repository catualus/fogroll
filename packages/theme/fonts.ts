/**
 * The two font files the first screen draws with, as built URLs, for a page to preload: the
 * display face's bold (headings) and the body face's regular (text). theme.css loads the rest.
 */
import display from "@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2?url";
import body from "@fontsource/spectral/files/spectral-latin-400-normal.woff2?url";

export const PRELOAD_FONTS: readonly string[] = [display, body];
