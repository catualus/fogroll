import { describe, expect, it, vi } from "vitest";
import {
  fetchBytes,
  fetchJson,
  fetchText,
  NotFoundError,
  type FetchOptions,
} from "../src/fetch.ts";

function jsonResponse(status: number, body: unknown = {}, contentType = "application/json") {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": contentType } });
}

function options(fetchImpl: FetchOptions["fetchImpl"]): FetchOptions {
  return { userAgent: "test", timeoutMs: 1000, retries: 3, minRetryDelayMs: 1, fetchImpl };
}

describe("fetchJson", () => {
  it("returns the parsed body and sends the user agent", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => jsonResponse(200, { ok: true }));
    await expect(fetchJson("https://example.test/a", options(fetchImpl))).resolves.toEqual({
      ok: true,
    });
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(new Headers(init?.headers).get("user-agent")).toBe("test");
  });

  it("retries on 503 and 429, then succeeds", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503))
      .mockResolvedValueOnce(jsonResponse(429))
      .mockResolvedValueOnce(jsonResponse(200, [1]));
    await expect(fetchJson("https://example.test/a", options(fetchImpl))).resolves.toEqual([1]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("gives up after the retry budget", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(500));
    await expect(fetchJson("https://example.test/a", options(fetchImpl))).rejects.toThrow("500");
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("doesn't retry a 404", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(404));
    await expect(fetchJson("https://example.test/a", options(fetchImpl))).rejects.toThrow("404");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("tells a page that isn't there from one it isn't let at", async () => {
    const answer = (status: number) =>
      fetchJson(
        "https://example.test/a",
        options(async () => jsonResponse(status)),
      );
    await expect(answer(404)).rejects.toBeInstanceOf(NotFoundError);
    await expect(answer(410)).rejects.toBeInstanceOf(NotFoundError);
    await expect(answer(403)).rejects.not.toBeInstanceOf(NotFoundError);
  });

  it("refuses an HTML page (such as a bot challenge) without retrying", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, "<html>", "text/html"));
    await expect(fetchJson("https://example.test/a", options(fetchImpl))).rejects.toThrow(
      "instead of json",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("fetchBytes", () => {
  it("returns the image bytes", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
    );
    const bytes = await fetchBytes("https://example.test/a.png", options(fetchImpl));
    expect([...bytes]).toEqual([137, 80, 78, 71]);
  });

  it("refuses an HTML page where an image was expected", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, "<html>", "text/html"));
    await expect(fetchBytes("https://example.test/a.png", options(fetchImpl))).rejects.toThrow(
      "instead of image/",
    );
  });
});

describe("fetchText", () => {
  it("returns an HTML page's text", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response("<p>hi</p>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    );
    await expect(fetchText("https://example.test/", options(fetchImpl))).resolves.toBe("<p>hi</p>");
  });
});
