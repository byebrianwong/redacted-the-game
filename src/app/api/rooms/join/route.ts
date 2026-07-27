import type { NextRequest } from 'next/server'
import { deps, fail, ok, readJson, requireString } from '@/lib/api'
import { joinRoom } from '@/lib/game/engine'
import { DEFAULT_AVATAR, isAvatar } from '@/data/avatars'
import { normalizeRoomCode } from '@/lib/ids'
import { COOKIE_OPTIONS, cookieName, issueToken } from '@/lib/session'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const body = await readJson<{ code?: string; name?: string; avatar?: string }>(request)
    const code = normalizeRoomCode(requireString(body.code, 'code', 8))
    const name = requireString(body.name, 'name', 40)
    const avatar = isAvatar(body.avatar) ? body.avatar : DEFAULT_AVATAR

    const { room, player } = await joinRoom(deps(), { code, name, avatar })
    const token = issueToken(player.id, room.id)

    const response = ok({ code: room.code, playerId: player.id, token })
    response.cookies.set(cookieName(room.code), token, COOKIE_OPTIONS)
    return response
  } catch (error) {
    return fail(error)
  }
}
