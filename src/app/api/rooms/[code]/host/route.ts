import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, readJson, requireSession } from '@/lib/api'
import { reassignRole, skipRound } from '@/lib/game/engine'
import { GameError } from '@/lib/game/errors'

export const dynamic = 'force-dynamic'

const ROLES = new Set(['clue_giver', 'guesser', 'lead_saboteur'])

/** Host recovery controls for a round stuck behind a dropped player. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params
    const room = await loadRoom(code)
    const playerId = requireSession(request, room)
    const body = await readJson<{
      action?: string
      role?: string
      playerId?: string
    }>(request)

    if (body.action === 'skip') {
      await skipRound(deps(), { roomId: room.id, actorId: playerId })
      return ok({ skipped: true })
    }

    if (body.action === 'reassign') {
      if (!body.role || !ROLES.has(body.role)) {
        throw new GameError('invalid_input', 'Unknown role.')
      }
      if (!body.playerId) {
        throw new GameError('invalid_input', 'Missing player.')
      }
      await reassignRole(deps(), {
        roomId: room.id,
        actorId: playerId,
        role: body.role as 'clue_giver' | 'guesser' | 'lead_saboteur',
        playerId: body.playerId,
      })
      return ok({ reassigned: true })
    }

    throw new GameError('invalid_input', 'Unknown host action.')
  } catch (error) {
    return fail(error)
  }
}
