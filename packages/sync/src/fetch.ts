/**
 * A small, polite JSON client for dbd.tricky.lol.
 *
 * The API is rate limited and sends no cache headers, so the sync job makes as few requests as
 * possible (one when nothing changed, nine when it did), sends them one at a time, and backs off
 * on 429 and 5xx answers.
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

export async function fetchJson(url: string, options: FetchOptions): Promise<unknown> {
  const doFetch = options.fetchImpl ?? fetch;

  return pRetry(
    async () => {
      const response = await doFetch(url, {
        headers: { "user-agent": options.userAgent, accept: "application/json" },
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
        throw new AbortError(`${url} answered ${response.status}`);
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("json")) {
        // The site outside /api/ sits behind a Cloudflare challenge that answers HTML.
        throw new AbortError(
          `${url} returned "${contentType || "no content type"}" instead of JSON (a bot challenge page?)`,
        );
      }
      return response.json();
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
