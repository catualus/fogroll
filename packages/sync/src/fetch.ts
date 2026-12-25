/**
 * A small, polite HTTP client for the sync jobs (dbd.tricky.lol for data, deadbydaylight.wiki.gg
 * for images).
 *
 * Both sites are community-run, so the jobs make as few requests as possible, send them one or a
 * few at a time, and back off on 429 and 5xx answers.
 */
import { setTimeout as sleep } from "node:timers/promises";
import pRetry, { AbortError } from "p-retry";

export interface FetchOptions {
  userAgent: string;
  /** Per-attempt timeout. */
  timeoutMs: number;
  retries: number;
  /** First back-off delay; doubles on each retry. */
  minRetryDelayMs: number;
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
}

/** Longest `Retry-After` the client will honour before giving up on that attempt's wait. */
const MAX_RETRY_AFTER_SECONDS = 60;

/** The site answers, but has nothing at that address (404 or 410). */
export class NotFoundError extends Error {}

/**
 * Fetches `url`, retrying 429 and 5xx answers with exponential back-off. Other 4xx answers and a
 * response whose content type doesn't contain `expectType` fail at once.
 */
async function fetchChecked<T>(
  url: string,
  options: FetchOptions,
  accept: string,
  expectType: string,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const doFetch = options.fetchImpl ?? fetch;

  return pRetry(
    async () => {
      const response = await doFetch(url, {
        headers: { "user-agent": options.userAgent, accept },
        signal: AbortSignal.timeout(options.timeoutMs),
      });

      if (response.status === 429 || response.status >= 500) {
        const retryAfter = Number(response.headers.get("retry-after"));
        if (Number.isFinite(retryAfter) && retryAfter > 0) {
          await sleep(Math.min(retryAfter, MAX_RETRY_AFTER_SECONDS) * 1000);
        }
        throw new Error(`${url} answered ${response.status}`);
      }
      if (!response.ok) {
        // Other 4xx answers will not fix themselves by retrying.
        const message = `${url} answered ${response.status}`;
        const gone = response.status === 404 || response.status === 410;
        throw new AbortError(gone ? new NotFoundError(message) : message);
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes(expectType)) {
        // e.g. a Cloudflare bot challenge answers HTML where JSON or an image was expected.
        throw new AbortError(
          `${url} returned "${contentType || "no content type"}" instead of ${expectType} (a bot challenge page?)`,
        );
      }
      return read(response);
    },
    {
      retries: options.retries,
      minTimeout: options.minRetryDelayMs,
      factor: 2,
      onFailedAttempt: ({ error, attemptNumber, retriesLeft }) => {
        options.log?.(
          `  attempt ${attemptNumber} failed (${error.message}); ${retriesLeft} retries left`,
        );
      },
    },
  );
}

export function fetchJson(url: string, options: FetchOptions): Promise<unknown> {
  return fetchChecked(url, options, "application/json", "json", (r) => r.json());
}

export function fetchText(url: string, options: FetchOptions): Promise<string> {
  return fetchChecked(url, options, "text/html", "text/html", (r) => r.text());
}

export async function fetchBytes(url: string, options: FetchOptions): Promise<Uint8Array> {
  return fetchChecked(
    url,
    options,
    "image/png,image/*",
    "image/",
    async (r) => new Uint8Array(await r.arrayBuffer()),
  );
}
