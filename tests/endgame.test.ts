/**
 * What happens at the end of the last round.
 *
 * Runs real games against the in-memory store and renders the real Reveal
 * screen, so the button label is checked against what the engine does next.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'

import { POST as createRoomRoute } from '@/app/api/rooms/route'
import { POST as joinRoomRoute } from '@/app/api/rooms/join/route'
import { GET as stateRoute } from '@/app/api/rooms/[code]/state/route'
import { POST as startRoute } from '@/app/api/rooms/[code]/start/route'
import { POST as cluesRoute } from '@/app/api/rooms/[code]/clues/route'
import { POST as sabotageRoute } from '@/app/api/rooms/[code]/sabotage/route'
import { POST as guessRoute } from '@/app/api/rooms/[code]/guess/route'
import { POST as advanceRoute } from '@/app/api/rooms/[code]/advance/route'
import { POST as hostRoute } from '@/app/api/rooms/[code]/host/route'
import { Reveal } from '@/components/phases/Reveal'
import type { RoomView } from '@/lib/game/view'

type Handler = (
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
) => Promise<Response>

function request(path: string, token?: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-player-token': token } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

/** Starts a four-player game. Ana is the host. */
async function startGame() {
  const created = await (
    await createRoomRoute(
      request('/api/rooms', undefined, { name: 'Ana', avatar: '🕵️', preset: 'practice' }),
    )
  ).json()
  const code: string = created.code
  const tokens: Record<string, string> = { Ana: created.token }

  for (const name of ['Ben', 'Cara', 'Dan']) {
    const joined = await (
      await joinRoomRoute(request('/api/rooms/join', undefined, { code, name, avatar: '🦊' }))
    ).json()
    tokens[name] = joined.token
  }

  const post = async (route: Handler, path: string, name: string, body: unknown) => {
    const response = await route(request(`/api/rooms/${code}/${path}`, tokens[name], body), {
      params: Promise.resolve({ code }),
    })
    expect(response.status, `${path}: ${await response.clone().text()}`).toBe(200)
  }
  const state = async (name = 'Ana'): Promise<RoomView> => {
    const response = await stateRoute(request(`/api/rooms/${code}/state`, tokens[name]), {
      params: Promise.resolve({ code }),
    })
    return response.json()
  }

  const advance = () => post(advanceRoute, 'advance', 'Ana', { force: true })
  const skip = () => post(hostRoute, 'host', 'Ana', { action: 'skip' })

  /** Plays the current round to a correct first guess, with no tampering. */
  const winRound = async () => {
    await advance() // DEAL -> CLUES
    const round = (await state()).round!
    const { secretWord } = (await state(round.clueGiver.name)).round!
    // Not every word is legal for every secret word, so offer plenty and let
    // `lenient` drop the ones that are not.
    const clues = ['purple', 'quickly', 'sideways', 'jumbled', 'worthy'].slice(0, round.slotCount)
    await post(cluesRoute, 'clues', round.clueGiver.name, { clues, lenient: true })
    await post(sabotageRoute, 'sabotage', round.leadSaboteur.name, {
      actions: [{ type: 'pass', payload: null }],
    })
    await post(guessRoute, 'guess', round.guesser.name, { text: secretWord })
  }

  await post(startRoute, 'start', 'Ana', {})
  return { state, advance, skip, winRound }
}

const revealHtml = (view: RoomView) =>
  renderToStaticMarkup(createElement(Reveal, { view, onDone: () => {} }))

describe('the reveal button after the last round', () => {
  it('says "Next round" when scores are level, because sudden death follows', async () => {
    const game = await startGame()
    let view = await game.state()

    // Skipping every round keeps the score at 0-0.
    for (;;) {
      await game.skip()
      view = await game.state()
      if (view.roundNumber >= view.totalRounds) break
      await game.advance()
    }

    expect(view.round!.phase).toBe('reveal')
    expect(view.scores.red).toBe(view.scores.blue)
    expect(revealHtml(view)).toContain('Next round')
    expect(revealHtml(view)).not.toContain('Final scores')

    await game.advance()
    view = await game.state()
    expect(view.status).toBe('playing')
    expect(view.round!.isTiebreak).toBe(true)

    // Sudden death that settles nothing is followed by more sudden death.
    await game.skip()
    expect(revealHtml(await game.state())).toContain('Next round')

    // Sudden death with a winner ends the game.
    await game.advance()
    await game.winRound()
    expect(revealHtml(await game.state())).toContain('Final scores')
    await game.advance()
    expect((await game.state()).status).toBe('finished')
  })

  it('says "Final scores" only after the last round when one team is ahead', async () => {
    const game = await startGame()
    await game.winRound()
    let view = await game.state()
    expect(view.scores.red).not.toBe(view.scores.blue)
    expect(revealHtml(view)).toContain('Next round')

    while (view.roundNumber < view.totalRounds) {
      await game.advance()
      await game.skip()
      view = await game.state()
    }

    expect(revealHtml(view)).toContain('Final scores')
    await game.advance()
    expect((await game.state()).status).toBe('finished')
  })
})

describe('awards in a game with skipped rounds', () => {
  it('counts only the round that was played', async () => {
    const game = await startGame()
    await game.winRound()
    const played = (await game.state()).round!

    let view = await game.state()
    while (view.roundNumber < view.totalRounds) {
      await game.advance()
      await game.skip()
      view = await game.state()
    }
    await game.advance()

    view = await game.state()
    expect(view.status).toBe('finished')
    // One round played, won on the first guess. That is the only award due.
    expect(view.superlatives?.map((s) => [s.title, s.playerName])).toEqual([
      ['Ice in their veins', played.guesser.name],
    ])
  })
})
