import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { GameError } from '@/lib/game/errors'
import { defaultDeps, type Deps } from '@/lib/game/engine'
import { getStore } from '@/lib/store'
import { normalizeRoomCode } from '@/lib/ids'
import { cookieName, verifyToken } from '@/lib/session'
import type { Room } from '@/lib/game/types'

export function deps(): Deps {
  return defaultDeps(getStore())
}

export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data as object, init)
}

export function fail(error: unknown): NextResponse {
  if (error instanceof GameError) {
    const details = (error as GameError & { details?: unknown }).details
    return NextResponse.json(
      { error: error.message, code: error.code, ...(details ? { details } : {}) },
      { status: error.status },
    )
  }
  console.error('[redacted] unhandled route error', error)
  return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
}

/** Resolve the room from the URL, or throw a 404-shaped GameError. */
export async function loadRoom(code: string): Promise<Room> {
  const room = await getStore().getRoomByCode(normalizeRoomCode(code))
  if (!room) throw new GameError('room_not_found', 'No room with that code.')
  return room
}

/**
 * Recover the caller's identity from their signed token, and check it actually
 * belongs to this room. Header first so multiple tabs can hold separate seats;
 * cookie second so a refresh or a reconnect still works.
 */
export function requireSession(request: NextRequest, room: Room): string {
  const header = request.headers.get('x-player-token')
  const cookie = request.cookies.get(cookieName(room.code))?.value

  for (const token of [header, cookie]) {
    const session = verifyToken(token)
    if (session && session.roomId === room.id) return session.playerId
  }

  throw new GameError('not_your_role', 'You are not seated in this room.')
}

export async function readJson<T>(request: NextRequest): Promise<T> {
  try {
    return (await request.json()) as T
  } catch {
    throw new GameError('invalid_input', 'Expected a JSON body.')
  }
}

export function requireString(value: unknown, field: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new GameError('invalid_input', `Missing ${field}.`)
  }
  if (value.length > max) {
    throw new GameError('invalid_input', `${field} is too long.`)
  }
  return value
}
