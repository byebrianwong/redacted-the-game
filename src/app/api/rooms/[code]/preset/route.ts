import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, readJson, requireSession } from '@/lib/api'
import { setPreset } from '@/lib/game/engine'
import { PRESETS, type PresetName } from '@/config/gameConfig'
import { GameError } from '@/lib/game/errors'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params
    const room = await loadRoom(code)
    const playerId = requireSession(request, room)
    const body = await readJson<{ preset?: string }>(request)

    if (!body.preset || !(body.preset in PRESETS)) {
      throw new GameError('invalid_input', 'Unknown preset.')
    }

    await setPreset(deps(), {
      roomId: room.id,
      actorId: playerId,
      preset: body.preset as PresetName,
    })
    return ok({ preset: body.preset })
  } catch (error) {
    return fail(error)
  }
}
