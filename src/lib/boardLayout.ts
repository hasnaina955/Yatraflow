// ============ Board layout rule: the map is a tablet-and-up backdrop (row 02.4) ============
// On a phone the Board shows only the day columns. The map is the heaviest child
// of the Board, so below the breakpoint it is not mounted at all: no component,
// no tile request, no listener. Pure helpers so the rule has one home and tests
// can pin it without a DOM.

/** The phone width, shared with the Board's phone CSS block in
 *  `src/styles/components/board-04.css` (`@media (max-width: 720px)`), the trip
 *  workspace's tab dock and the Timeline's phone sheet. Tablet starts at 721px. */
export const BOARD_PHONE_QUERY = '(max-width: 720px)'

/** True when the viewport matches the phone query. Safe on the server and in
 *  tests, where there is no `window`: the Board then reads as tablet-or-up. */
export function boardIsPhone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.(BOARD_PHONE_QUERY).matches ?? false
}

/** Mount the pinned map (and show its controls) from tablet width up. */
export function showBoardMap(phone: boolean): boolean {
  return !phone
}

/** Map-focus ("peek") mode slides the columns off the map. Without a map there
 *  is nothing to peek at, so a stale request from before a resize is ignored. */
export function boardPeekActive(mapFocus: boolean, phone: boolean): boolean {
  return mapFocus && showBoardMap(phone)
}
