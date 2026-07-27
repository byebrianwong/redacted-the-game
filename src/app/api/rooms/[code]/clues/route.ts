import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, readJson, requireSession } from '@/lib/api'
import { submitClues } from '@/lib/game/engine'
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
    const body = await readJson<{ clues?: unknown; lenient?: boolean }>(request)

    if (!Array.isArray(body.clues)) {
      throw new GameError('invalid_input', 'Expected an array of clues.')
    }
    const clues = body.clues.map((c) => (typeof c === 'string' ? c : ''))

    const result = await submitClues(deps(), {
      roomId: room.id,
      playerId,
      clues,
      lenient: body.lenient === true,
    })
    return ok(result)
  } catch (error) {
    return fail(error)
  }
}
