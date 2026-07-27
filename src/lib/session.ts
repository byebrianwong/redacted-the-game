import 'server-only'
import { createHmac, timingSafeEqual } from 'crypto'

/**
 * Player identity.
 *
 * The client is never trusted to say who it is. On create/join the server
 * issues a signed token binding a player id to a room id; every later request
 * carries that token and the server recovers the identity from the signature.
 * A player id on its own is not enough to act as that player.
 *
 * The token travels two ways, on purpose:
 *   - an httpOnly cookie, so closing the tab and coming back restores the seat
 *   - the `x-player-token` header, which the client keeps in sessionStorage so
 *     two tabs on one machine can be two different players (how you playtest
 *     without four phones)
 */

const SEPARATOR = '.'

function secret(): string {
  const configured =
    process.env.REDACTED_SESSION_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  if (configured) return configured

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Set REDACTED_SESSION_SECRET (or SUPABASE_SERVICE_ROLE_KEY) in production',
    )
  }
  // Local dev with no backend configured. Fine here, never in production.
  return 'redacted-dev-secret-do-not-use-in-production'
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url')
}

export function issueToken(playerId: string, roomId: string): string {
  const payload = `${playerId}${SEPARATOR}${roomId}`
  return `${payload}${SEPARATOR}${sign(payload)}`
}

export interface Session {
  playerId: string
  roomId: string
}

export function verifyToken(token: string | null | undefined): Session | null {
  if (!token) return null
  const parts = token.split(SEPARATOR)
  if (parts.length !== 3) return null

  const [playerId, roomId, signature] = parts
  const expected = sign(`${playerId}${SEPARATOR}${roomId}`)

  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null

  return { playerId, roomId }
}

/** Cookies are scoped per room code so one browser can hold several seats. */
export function cookieName(roomCode: string): string {
  return `redacted_session_${roomCode.toUpperCase()}`
}

export const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
  maxAge: 60 * 60 * 6,
  secure: process.env.NODE_ENV === 'production',
}
