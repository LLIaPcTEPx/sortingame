/**
 * The place a racer took in a battle: how it is named, styled and coloured.
 *
 * The first three places get a medal colour — gold, silver, bronze — and every
 * other place is grey.
 *
 * @module places
 */

/** Colours of the places: 1 gold, 2 silver, 3 bronze, 4 (and further) grey. */
export const PLACE_COLORS = Object.freeze({
  1: '#fbbf24',
  2: '#cbd5e1',
  3: '#d97706',
  4: '#8f9bb8',
});

/** The place as a number between 1 and 4 (further places share the grey one). */
export const placeTier = (n) => Math.min(4, Math.max(1, Math.floor(Number(n)) || 1));

/** CSS class of a place: `place-1` … `place-4`. */
export const placeClass = (n) => `place-${placeTier(n)}`;

/** Colour of a place. */
export const placeColor = (n) => PLACE_COLORS[placeTier(n)];

/** Translation key of a place: `place1`, `place2`, `place3`, then `placeN` with `{ n }`. */
export const placeKey = (n) => (n <= 3 ? `place${n}` : 'placeN');
