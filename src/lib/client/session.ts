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
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const seat = JSON.parse(raw) as Seat
    if (code && seat.code.toUpperCase() !== code.toUpperCase()) return null
    return seat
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
