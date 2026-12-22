'use client'

/**
 * Client-side seat storage.
 *
 * sessionStorage, not localStorage, and that is deliberate: sessionStorage is
 * per-tab, so you can open four tabs on one laptop and be four different
 * players. That is how you playtest a 4-player game without four phones. The
 * server also sets an httpOnly cookie, which is what restores your seat if you
 * close the tab and come back.
 */

const KEY = 'redacted.seat'

export interface Seat {
  code: string
  playerId: string
  token: string
  name: string
}

export function saveSeat(seat: Seat): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(seat))
  } catch {
    // Private browsing with storage disabled. The cookie still carries us.
  }
}

export function loadSeat(code?: string): Seat | null {
  if (pinnedSeat) return matchesCode(pinnedSeat, code) ? pinnedSeat : null
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const seat = JSON.parse(raw) as Seat
    return matchesCode(seat, code) ? seat : null
  } catch {
    return null
  }
}

export function clearSeat(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}

function matchesCode(seat: Seat, code?: string): boolean {
  return !code || seat.code.toUpperCase() === code.toUpperCase()
}

/* --- playing four seats in one tab ---------------------------------------- */

/**
 * The `/solo/CODE` page shows four iframes, one per player. All four share this
 * tab's sessionStorage, so the single `redacted.seat` entry above cannot tell
 * them apart. Two things fix that:
 *
 *   - The four seats are saved together under their own key, one key per room.
 *   - Each iframe pins one of those seats when it loads. Every iframe has its
 *     own copy of this module, so a pin affects that panel and nothing else.
 *
 * `loadSeat` returns the pinned seat before it looks at storage. Every API call
 * gets its token from `loadSeat`, so a pinned panel always sends its own token.
 * That matters because a request with no token falls back to the room cookie,
 * and the cookie belongs to whichever player joined last.
 */
let pinnedSeat: Seat | null = null

export function pinSeat(seat: Seat | null): void {
  pinnedSeat = seat
}

const soloKey = (code: string) => `redacted.solo.${code.toUpperCase()}`

/** Throws if storage is unavailable. The four-player page cannot work without it. */
export function saveSoloSeats(code: string, seats: readonly Seat[]): void {
  sessionStorage.setItem(soloKey(code), JSON.stringify(seats))
}

export function loadSoloSeats(code: string): Seat[] | null {
  try {
    const raw = sessionStorage.getItem(soloKey(code))
    return raw ? (JSON.parse(raw) as Seat[]) : null
  } catch {
    return null
  }
}
