import { describe, expect, it } from "vitest";
import {
  isNewYearSeason,
  NEW_YEAR_UNTIL,
  newYearClock,
} from "@/lib/new-year";

const PARIS = -60;

describe("newYearClock", () => {
  it("compte jusqu'au minuit du joueur", () => {
    const now = Date.UTC(2026, 11, 31, 18, 47, 52);
    expect(newYearClock(now, PARIS)).toEqual({
      year: 2956,
      begun: false,
      left: { hours: 4, minutes: 12, seconds: 8 },
    });
    // À New York, il reste six heures de plus.
    expect(newYearClock(now, 300).left?.hours).toBe(10);
  });

  it("passe en 2957 à minuit pile, heure du joueur", () => {
    const midnight = Date.UTC(2026, 11, 31, 23);
    expect(newYearClock(midnight - 1, PARIS).left).toEqual({
      hours: 0,
      minutes: 0,
      seconds: 1,
    });
    expect(newYearClock(midnight, PARIS)).toEqual({
      year: 2957,
      begun: true,
      left: null,
    });
    expect(newYearClock(midnight, 0).begun).toBe(false);
  });
});

describe("isNewYearSeason", () => {
  it("s'arrête à la fin du 11 janvier, heure de Paris", () => {
    expect(isNewYearSeason(Date.UTC(2026, 11, 31))).toBe(true);
    expect(isNewYearSeason(NEW_YEAR_UNTIL - 1)).toBe(true);
    expect(isNewYearSeason(NEW_YEAR_UNTIL)).toBe(false);
  });
});
