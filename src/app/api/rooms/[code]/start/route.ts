import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, requireSession } from '@/lib/api'
import { startGame } from '@/lib/game/engine'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params
    const room = await loadRoom(code)
    const playerId = requireSession(request, room)
    await startGame(deps(), { roomId: room.id, actorId: playerId })
    return ok({ started: true })
  } catch (error) {
    return fail(error)
  }
}
