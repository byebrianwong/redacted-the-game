import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, readJson, requireSession } from '@/lib/api'
import { setTeams } from '@/lib/game/engine'
import { autoBalance } from '@/lib/game/rotation'
import { getStore } from '@/lib/store'
import type { Team } from '@/lib/game/types'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params
    const room = await loadRoom(code)
    const playerId = requireSession(request, room)
    const body = await readJson<{
      assignment?: Record<string, Team>
      shuffle?: boolean
    }>(request)

    const assignment = body.shuffle
      ? autoBalance(await getStore().listPlayers(room.id))
      : (body.assignment ?? {})

    for (const team of Object.values(assignment)) {
      if (team !== 'red' && team !== 'blue') {
        return fail(new Error('bad team'))
      }
    }

    await setTeams(deps(), { roomId: room.id, actorId: playerId, assignment })
    return ok({ assignment })
  } catch (error) {
    return fail(error)
  }
}
