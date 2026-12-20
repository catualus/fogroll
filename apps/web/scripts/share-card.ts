/**
 * Renders the link preview card (scripts/share-card.html) to static/share.png, using a local
 * Chrome or Edge in headless mode. Run it after changing the card:
 *
 *   pnpm --filter @fogroll/web share-card
 *
 * Set CHROME_PATH to pick the browser. The PNG is committed, so builds never need a browser.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const card = new URL("share-card.html", import.meta.url).href;
const out = fileURLToPath(new URL("../static/share.png", import.meta.url));

const browser = [
  process.env.CHROME_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/microsoft-edge",
].find((path) => path && existsSync(path));
if (!browser) {
  console.error("No Chrome or Edge found. Set CHROME_PATH to one.");
  process.exit(1);
}

// A throwaway profile, so this never touches (or waits on) the browser you have open.
const profile = mkdtempSync(join(tmpdir(), "fogroll-card-"));
try {
  execFileSync(
    browser,
    [
      "--headless=new",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      // The card loads its fonts from node_modules, which file:// pages may not do by default.
      "--allow-file-access-from-files",
      "--window-size=1200,630",
      // Lets the fonts load before the shot.
      "--virtual-time-budget=4000",
      `--user-data-dir=${profile}`,
      `--screenshot=${out}`,
      card,
    ],
    { stdio: "ignore" },
  );
} finally {
  rmSync(profile, { recursive: true, force: true });
}
console.log(`Wrote ${out} (${Math.round(statSync(out).size / 1024)} KB)`);
