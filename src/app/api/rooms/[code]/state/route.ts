import type { NextRequest } from 'next/server'
import { deps, fail, loadRoom, ok, requireSession } from '@/lib/api'
import { advancePhase, reconcilePresence, heartbeat } from '@/lib/game/engine'
import { getStore } from '@/lib/store'
import { buildRoomView, buildRoundView } from '@/lib/game/view'
import { computeSuperlatives } from '@/lib/game/superlatives'

export const dynamic = 'force-dynamic'

/**
 * The single read endpoint. Everything a client renders comes from here, shaped
 * for that specific player by `buildRoundView`.
 *
 * It also drives the clock. Every poll asks the engine whether the current
 * phase deadline has passed, which is why the game needs no cron and no
 * background worker: as long as one person is looking at the screen, timers
 * advance. The client's countdown hitting zero is a hint, never the authority.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await params
    const room = await loadRoom(code)
    const playerId = requireSession(request, room)
    const d = deps()

    await heartbeat(d, playerId)
    await advancePhase(d, { roomId: room.id })

    // Re-read: the line above may have started a new round.
    const store = getStore()
    const current = (await store.getRoomById(room.id)) ?? room
    const players = await reconcilePresence(d, current)
    const round = await store.getCurrentRound(current.id)

    const roundView =
      round && current.status !== 'lobby'
        ? buildRoundView({
            room: current,
            round,
            clues: await store.listClues(round.id),
            actions: await store.listActions(round.id),
            guesses: await store.listGuesses(round.id),
            challenge: await store.getChallenge(round.id),
            players,
            viewerId: playerId,
          })
        : null

    // Superlatives need the whole round history, so they are built once, at the
    // end, rather than carried as running counters.
    let superlatives
    if (current.status === 'finished') {
      const rounds = await store.listRounds(current.id)
      superlatives = computeSuperlatives(
        await Promise.all(
          rounds.map(async (r) => ({
            round: r,
            actions: await store.listActions(r.id),
            challenge: await store.getChallenge(r.id),
          })),
        ),
        players,
      )
    }

    return ok(
      buildRoomView({
        room: current,
        players,
        viewerId: playerId,
        round: roundView,
        superlatives,
      }),
    )
  } catch (error) {
    return fail(error)
  }
}
