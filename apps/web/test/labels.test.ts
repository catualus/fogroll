import { describe, expect, it } from "vitest";
import { longDate } from "../src/lib/labels.ts";

describe("the date the game data is from", () => {
  it("reads as the browser's own long English date", () => {
    const { format } = new Intl.DateTimeFormat("en", {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    });
    // Every month, with days of one and two digits.
    for (let month = 0; month < 12; month++) {
      for (const day of [1, 9, 10, 28]) {
        const date = new Date(Date.UTC(2026, month, day, 13));
        expect(longDate(date.toISOString())).toBe(format(date));
      }
    }
    expect(longDate("2026-12-24T21:45:00.000Z")).toBe("December 24, 2026");
  });

  it("is the day in UTC, whatever the time", () => {
    expect(longDate("2026-12-31T23:59:59.999Z")).toBe("December 31, 2026");
    expect(longDate("2027-01-01T00:00:00.000Z")).toBe("January 1, 2027");
  });
});
