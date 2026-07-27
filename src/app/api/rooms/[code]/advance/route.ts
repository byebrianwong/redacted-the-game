import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, readJson, requireSession } from '@/lib/api'
import { advancePhase } from '@/lib/game/engine'

export const dynamic = 'force-dynamic'

/**
 * "The deadline passed" ping, plus the host's manual advance out of REVEAL.
 *
 * A plain ping is not trusted: the engine re-checks `phase_deadline` against
 * the server clock and does nothing if the phase is not genuinely due. Only the
 * host may `force`, and only to move a reveal along early.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params
    const room = await loadRoom(code)
    const playerId = requireSession(request, room)
    const body = await readJson<{ force?: boolean }>(request).catch(() => ({
      force: false,
    }))

    const force = body.force === true && playerId === room.hostId
    await advancePhase(deps(), { roomId: room.id, force })
    return ok({ advanced: true })
  } catch (error) {
    return fail(error)
  }
}
