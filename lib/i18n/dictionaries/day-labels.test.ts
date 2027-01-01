import { describe, expect, it } from "vitest";
import { en } from "./en";
import { es } from "./es";

// Without an exact payday there's no cycle length to show: "Day 9", never "Day 9 of 15".
describe("day labels without a cycle length", () => {
  const vocab = en.periodVocab.quincenal;

  it("English", () => {
    expect(en.breakdown.sublineRangeDay("Jan 12 –", 9, null)).toBe("Jan 12 – · Day 9");
    expect(en.breakdown.sublineRangeDay("Jan 12–24", 9, 13)).toBe("Jan 12–24 · Day 9 of 13");
    expect(en.breakdown.bannerLive(vocab, 9, null, "$90", "$150")).toBe("Day 9 · $90 spent · on pace for $150");
    expect(en.dashboard.closeMonth.kicker("Jan 12 –", 9, null)).toBe("Jan 12 – · Day 9");
  });

  it("Spanish", () => {
    expect(es.breakdown.sublineRangeDay("12 ene –", 9, null)).toBe("12 ene – · Día 9");
    expect(es.breakdown.sublineRangeDay("12–24 ene", 9, 13)).toBe("12–24 ene · Día 9 de 13");
    expect(es.breakdown.bannerLive(vocab, 9, null, "$90", "$150")).toBe("Día 9 · $90 gastado · en camino a $150");
    expect(es.dashboard.closeMonth.kicker("12 ene –", 9, null)).toBe("12 ene – · Día 9");
  });
});
