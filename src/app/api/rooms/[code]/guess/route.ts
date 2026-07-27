import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, readJson, requireSession, requireString } from '@/lib/api'
import { submitGuess } from '@/lib/game/engine'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params
    const room = await loadRoom(code)
    const playerId = requireSession(request, room)
    const body = await readJson<{ text?: string }>(request)
    const text = requireString(body.text, 'guess', 60)

    const result = await submitGuess(deps(), { roomId: room.id, playerId, text })
    return ok(result)
  } catch (error) {
    return fail(error)
  }
}
