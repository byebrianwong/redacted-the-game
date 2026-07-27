import type { NextRequest } from 'next/server'
import { deps, fail, ok, readJson, requireString } from '@/lib/api'
import { createRoom } from '@/lib/game/engine'
import { DEFAULT_AVATAR, isAvatar } from '@/data/avatars'
import { PRESETS, DEFAULT_PRESET, type PresetName } from '@/config/gameConfig'
import { COOKIE_OPTIONS, cookieName, issueToken } from '@/lib/session'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const body = await readJson<{ name?: string; avatar?: string; preset?: string }>(
      request,
    )
    const name = requireString(body.name, 'name', 40)
    const avatar = isAvatar(body.avatar) ? body.avatar : DEFAULT_AVATAR
    const preset: PresetName =
      body.preset && body.preset in PRESETS
        ? (body.preset as PresetName)
        : DEFAULT_PRESET

    const { room, player } = await createRoom(deps(), { name, avatar, preset })
    const token = issueToken(player.id, room.id)

    const response = ok({ code: room.code, playerId: player.id, token })
    response.cookies.set(cookieName(room.code), token, COOKIE_OPTIONS)
    return response
  } catch (error) {
    return fail(error)
  }
}
