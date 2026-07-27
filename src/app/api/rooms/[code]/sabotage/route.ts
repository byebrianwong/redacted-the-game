import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, readJson, requireSession } from '@/lib/api'
import { submitSabotage } from '@/lib/game/engine'
import { GameError } from '@/lib/game/errors'
import type { DraftAction } from '@/lib/game/sabotage'

export const dynamic = 'force-dynamic'

const TYPES = new Set(['erase', 'swap', 'reorder', 'pass'])

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params
    const room = await loadRoom(code)
    const playerId = requireSession(request, room)
    const body = await readJson<{ actions?: unknown }>(request)

    if (!Array.isArray(body.actions)) {
      throw new GameError('invalid_input', 'Expected an array of actions.')
    }

    const actions: DraftAction[] = body.actions.map((raw) => {
      const action = raw as { type?: unknown; payload?: unknown }
      if (typeof action.type !== 'string' || !TYPES.has(action.type)) {
        throw new GameError('invalid_input', 'Unknown tamper action.')
      }
      return { type: action.type as DraftAction['type'], payload: action.payload ?? null }
    })

    await submitSabotage(deps(), { roomId: room.id, playerId, actions })
    return ok({ submitted: true })
  } catch (error) {
    return fail(error)
  }
}
