import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, readJson, requireSession } from '@/lib/api'
import { submitChallenge } from '@/lib/game/engine'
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
    const body = await readJson<{ displayIndex?: unknown }>(request)

    // Guessers address clues by display position, never by slot index — slot
    // index is the Clue-giver's authoring order and would leak a REORDER.
    if (typeof body.displayIndex !== 'number' || !Number.isInteger(body.displayIndex)) {
      throw new GameError('invalid_input', 'Expected a clue position.')
    }

    const challenge = await submitChallenge(deps(), {
      roomId: room.id,
      playerId,
      displayIndex: body.displayIndex,
    })

    return ok({
      successful: challenge.successful,
      revealedOriginal: challenge.revealedOriginal,
    })
  } catch (error) {
    return fail(error)
  }
}
