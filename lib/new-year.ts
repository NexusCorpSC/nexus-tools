/**
 * The new year dress of the site and the app (lamps, dials, countdown): when
 * it is worn, and what the dials show. The same file in nexus-tools (`lib/`)
 * and nexus-app (`src/lib/`): change both, then `npm run shared:update`.
 *
 * To wear it again another year, change the two dates.
 */

/** From 10 December 2026 until the end of 11 January 2027, in Paris. */
export const NEW_YEAR_FROM = Date.UTC(2026, 11, 9, 23);
export const NEW_YEAR_UNTIL = Date.UTC(2027, 0, 11, 23);

/** The game is played 930 years from now. */
const GAME_YEARS_AHEAD = 930;

const MINUTE_MS = 60_000;

export function isNewYearSeason(now: number): boolean {
  return now >= NEW_YEAR_FROM && now < NEW_YEAR_UNTIL;
}

export type NewYearClock = {
  /** The year in the game, four digits. */
  year: number;
  /** The new year has begun: the last dial is lit. */
  begun: boolean;
  /** Left before the player's own midnight; null once the year has begun. */
  left: { hours: number; minutes: number; seconds: number } | null;
};

/**
 * What the dials show at `now` for a player whose clock is
 * `offsetMinutes` behind UTC (`Date#getTimezoneOffset`).
 */
export function newYearClock(now: number, offsetMinutes: number): NewYearClock {
  const local = now - offsetMinutes * MINUTE_MS;
  const date = new Date(local);
  const year = date.getUTCFullYear();
  // The season runs over two years: before January, the new one is ahead.
  if (date.getUTCMonth() < 6) {
    return { year: year + GAME_YEARS_AHEAD, begun: true, left: null };
  }
  const seconds = Math.ceil((Date.UTC(year + 1, 0, 1) - local) / 1000);
  return {
    year: year + GAME_YEARS_AHEAD,
    begun: false,
    left: {
      hours: Math.floor(seconds / 3600),
      minutes: Math.floor((seconds % 3600) / 60),
      seconds: seconds % 60,
    },
  };
}
