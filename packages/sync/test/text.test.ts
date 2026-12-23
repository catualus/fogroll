import { describe, expect, it } from "vitest";
import {
  cleanName,
  formatTiers,
  humanize,
  renderDescription,
  sanitizeDescription,
} from "../src/text.ts";
import { makeOverrides } from "./fixture.ts";

const text = makeOverrides().text;

describe("formatTiers", () => {
  it.each([
    [[8, 10, 12], "8/10/12"],
    [[5, 5, 5], "5"],
    [[3], "3"],
    [[0.5, 0.75], "0.5/0.75"],
    [[1.23456], "1.23"],
    [[], "?"],
  ])("%j → %s", (values, expected) => {
    expect(formatTiers(values)).toBe(expected);
  });
});

describe("humanize", () => {
  it.each([
    ["DeepWound", "Deep Wound"],
    ["undetectable", "Undetectable"],
    ["UseItem", "Use Item"],
    ["Broken", "Broken"],
  ])("%s → %s", (input, expected) => {
    expect(humanize(input)).toBe(expected);
  });
});

describe("renderDescription", () => {
  it("fills tunables by their last segment, case-insensitively", () => {
    const { html, unresolved } = renderDescription(
      "For {Tunable.S02P03.HasteDuration} seconds.",
      { hasteduration: [2, 3, 4] },
      text,
    );
    expect(html).toBe("For 2/3/4 seconds.");
    expect(unresolved).toEqual([]);
  });

  it("marks keywords and inputs with <em>", () => {
    const { html, unresolved } = renderDescription(
      "Gain {Keyword.DeepWound}, then press {Input.ActivatableButton1}.",
      null,
      text,
    );
    expect(html).toBe("Gain <em>Deep Wound</em>, then press <em>Ability 1 button</em>.");
    expect(unresolved).toEqual([]);
  });

  it('shows "?" for a missing tunable and reports it', () => {
    const { html, unresolved } = renderDescription(
      "Falls from {Tunable.S13P03.RequiredFallHeight}m.",
      { other: [1] },
      text,
    );
    expect(html).toBe("Falls from ?m.");
    expect(unresolved).toEqual(["{Tunable.S13P03.RequiredFallHeight}"]);
  });

  it("handles tunable names with symbols, as upstream has (HemmorhageBoost%)", () => {
    const missing = renderDescription(
      "{Tunable.KG_Sloppy_Butcher.HemmorhageBoost%}% faster",
      null,
      text,
    );
    expect(missing.html).toBe("?% faster");
    const present = renderDescription(
      "{Tunable.KG_Sloppy_Butcher.HemmorhageBoost%}% faster",
      { "hemmorhageboost%": [25] },
      text,
    );
    expect(present.html).toBe("25% faster");
  });

  it("uses a placeholder override before the tunables", () => {
    const overrides = { ...text, placeholders: { "Tunable.S13P02.VaultSpeed": "<b>10</b>" } };
    const { html, unresolved } = renderDescription("{Tunable.S13P02.VaultSpeed}%", null, overrides);
    // Override text is escaped, never trusted as markup.
    expect(html).toBe("&lt;b&gt;10&lt;/b&gt;%");
    expect(unresolved).toEqual([]);
  });

  it("reports an input with no label but still shows something readable", () => {
    const { html, unresolved } = renderDescription("Press {Input.SecretButton}.", null, text);
    expect(html).toBe("Press <em>Secret Button</em>.");
    expect(unresolved).toEqual(["{Input.SecretButton}"]);
  });

  it("reports unknown placeholder kinds", () => {
    const { html, unresolved } = renderDescription("{Mystery.Thing}", null, text);
    expect(html).toBe("?");
    expect(unresolved).toEqual(["{Mystery.Thing}"]);
  });

  it("keeps the allowed structure", () => {
    const { html } = renderDescription("<b>Bold</b><ul><li>One</li></ul>Line<br>", null, text);
    expect(html).toBe("<b>Bold</b><ul><li>One</li></ul>Line<br />");
  });
});

describe("sanitizeDescription", () => {
  it("drops scripts, attributes and unknown tags", () => {
    expect(
      sanitizeDescription(
        '<script>alert(1)</script><b onclick="x()">ok</b><img src=x onerror=y><a href="javascript:z">link</a>',
      ),
    ).toBe("<b>ok</b>link");
  });

  it("lets lines break where upstream has no-break spaces", () => {
    expect(
      sanitizeDescription(
        "<li>You see the\u00a0Killer's&nbsp;Aura for\u202f3s.</li><br />\u00a0<br />",
      ),
    ).toBe("<li>You see the Killer's Aura for 3s.</li><br /> <br />");
  });
});

describe("cleanName", () => {
  it.each([
    ["Dark Fog", "Dark Fog"],
    ["  Padded  ", "Padded"],
    ["Repressed\u00a0Alliance", "Repressed Alliance"],
    ["Bent\u00a0 Nail", "Bent Nail"],
    ["@#DLC_Omelet_SHORT_NAME", null],
    ["Boots of {0}", null],
    ["", null],
    [null, null],
  ])("%j → %j", (input, expected) => {
    expect(cleanName(input)).toBe(expected);
  });
});
