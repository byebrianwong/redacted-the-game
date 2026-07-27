/**
 * Drives a complete 4-player round through the actual route handlers — the same
 * code paths a phone hits — with no database and no UI.
 *
 * Beyond "does the round work", this is where the secrecy guarantee is checked:
 * the raw JSON body sent to each player is searched for information they are
 * not entitled to. Testing the serialized payload rather than a shaped object
 * is the point; it is the bytes on the wire that leak.
 */

import { beforeAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'

import { POST as createRoomRoute } from '@/app/api/rooms/route'
import { POST as joinRoomRoute } from '@/app/api/rooms/join/route'
import { GET as stateRoute } from '@/app/api/rooms/[code]/state/route'
import { POST as startRoute } from '@/app/api/rooms/[code]/start/route'
import { POST as cluesRoute } from '@/app/api/rooms/[code]/clues/route'
import { POST as sabotageRoute } from '@/app/api/rooms/[code]/sabotage/route'
import { POST as guessRoute } from '@/app/api/rooms/[code]/guess/route'
import { POST as challengeRoute } from '@/app/api/rooms/[code]/challenge/route'
import { POST as advanceRoute } from '@/app/api/rooms/[code]/advance/route'
import type { RoomView } from '@/lib/game/view'

interface Seat {
  name: string
  playerId: string
  token: string
}

const BASE = 'http://localhost:3000'

function post(path: string, body: unknown, token?: string): NextRequest {
  return new NextRequest(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-player-token': token } : {}),
    },
    body: JSON.stringify(body),
  })
}

function get(path: string, token: string): NextRequest {
  return new NextRequest(`${BASE}${path}`, {
    method: 'GET',
    headers: { 'x-player-token': token },
  })
}

const params = (code: string) => ({ params: Promise.resolve({ code }) })

/** Returns the parsed body *and* the raw text, so we can grep the wire format. */
async function readBoth(response: Response): Promise<{ body: any; raw: string }> {
  const raw = await response.text()
  return { body: raw ? JSON.parse(raw) : null, raw }
}

describe('a full round, end to end', () => {
  let code: string
  let seats: Record<string, Seat>
  let secretWord: string
  let clueGiver: Seat
  let guesser: Seat
  let leadSaboteur: Seat
  /** Guessing-team player who is neither Clue-giver nor Guesser. */
  let spectator: Seat
  /** Sabotage-team player who is not the Lead Saboteur. */
  let otherSaboteur: Seat
  let originalClues: string[]

  async function stateFor(seat: Seat) {
    const response = await stateRoute(get(`/api/rooms/${code}/state`, seat.token), params(code))
    expect(response.status).toBe(200)
    const { body, raw } = await readBoth(response)
    return { view: body as RoomView, raw }
  }

  beforeAll(async () => {
    // --- create + join -----------------------------------------------------
    const created = await createRoomRoute(
      post('/api/rooms', { name: 'Ana', avatar: '🕵️', preset: 'standard' }),
    )
    const createdBody = (await readBoth(created)).body
    code = createdBody.code
    seats = { Ana: { name: 'Ana', playerId: createdBody.playerId, token: createdBody.token } }

    // Six players, so the guessing team has a genuine spectating teammate and
    // the sabotage team has a saboteur who is not the Lead. A 2v2 game cannot
    // exercise either role.
    for (const name of ['Ben', 'Cara', 'Dan', 'Eve', 'Finn']) {
      const joined = await joinRoomRoute(post('/api/rooms/join', { code, name, avatar: '🦊' }))
      expect(joined.status).toBe(200)
      const body = (await readBoth(joined)).body
      seats[name] = { name, playerId: body.playerId, token: body.token }
    }

    // --- start -------------------------------------------------------------
    const started = await startRoute(post(`/api/rooms/${code}/start`, {}, seats.Ana.token), params(code))
    expect(started.status).toBe(200)

    // Host forces DEAL -> CLUES rather than sleeping out the timer.
    await advanceRoute(post(`/api/rooms/${code}/advance`, { force: true }, seats.Ana.token), params(code))

    const { view } = await stateFor(seats.Ana)
    const round = view.round!
    clueGiver = seats[round.clueGiver.name]
    guesser = seats[round.guesser.name]
    leadSaboteur = seats[round.leadSaboteur.name]

    const teamOf = new Map(view.players.map((p) => [p.name, p.team]))
    const named = (predicate: (name: string) => boolean) =>
      Object.values(seats).find((s) => predicate(s.name))!

    spectator = named(
      (name) =>
        teamOf.get(name) === round.guessingTeam &&
        name !== clueGiver.name &&
        name !== guesser.name,
    )
    otherSaboteur = named(
      (name) => teamOf.get(name) === round.sabotageTeam && name !== leadSaboteur.name,
    )

    expect(spectator).toBeDefined()
    expect(otherSaboteur).toBeDefined()
  })

  it('gives the secret word to the Clue-giver and to nobody else', async () => {
    const giver = await stateFor(clueGiver)
    secretWord = giver.view.round!.secretWord!
    expect(secretWord).toBeTruthy()

    for (const seat of [guesser, leadSaboteur, spectator, otherSaboteur]) {
      const other = await stateFor(seat)
      expect(other.view.round!.secretWord).toBeUndefined()
      expect(other.raw.toLowerCase()).not.toContain(secretWord.toLowerCase())
    }
  })

  it('accepts clues and moves to SABOTAGE', async () => {
    const { view } = await stateFor(clueGiver)
    const slotCount = view.round!.slotCount
    expect(slotCount).toBeGreaterThanOrEqual(3)

    // Deterministic filler words, none of which can collide with the secret.
    originalClues = ['zephyrus', 'quibble', 'nimbus', 'lacquer', 'obelisk', 'tumbrel'].slice(
      0,
      slotCount,
    )

    const response = await cluesRoute(
      post(`/api/rooms/${code}/clues`, { clues: originalClues }, clueGiver.token),
      params(code),
    )
    expect(response.status).toBe(200)

    const after = await stateFor(clueGiver)
    expect(after.view.round!.phase).toBe('sabotage')
  })

  it('shows the clues to Saboteurs but never the secret word', async () => {
    const { view, raw } = await stateFor(leadSaboteur)
    expect(view.round!.saboteurClues!.map((c) => c.text)).toEqual(originalClues)
    expect(view.round!.secretWord).toBeUndefined()
    expect(raw.toLowerCase()).not.toContain(secretWord.toLowerCase())
  })

  it('shows the Guessing Team nothing at all during SABOTAGE', async () => {
    const { view, raw } = await stateFor(guesser)
    expect(view.round!.clues).toBeUndefined()
    expect(view.round!.saboteurClues).toBeUndefined()
    for (const clue of originalClues) {
      expect(raw).not.toContain(clue)
    }
  })

  it('shows every Saboteur the clues, not just the Lead', async () => {
    const { view } = await stateFor(otherSaboteur)
    expect(view.round!.saboteurClues!.map((c) => c.text)).toEqual(originalClues)
    expect(view.round!.role).toBe('saboteur')
  })

  it('lets only the Lead Saboteur submit the tamper action', async () => {
    const response = await sabotageRoute(
      post(
        `/api/rooms/${code}/sabotage`,
        { actions: [{ type: 'erase', payload: { slotIndex: 0 } }] },
        otherSaboteur.token,
      ),
      params(code),
    )
    expect(response.status).toBe(403)
  })

  it('applies a SWAP and moves to GUESS', async () => {
    const response = await sabotageRoute(
      post(
        `/api/rooms/${code}/sabotage`,
        { actions: [{ type: 'swap', payload: { slotIndex: 0, word: 'mongoose' } }] },
        leadSaboteur.token,
      ),
      params(code),
    )
    expect(response.status).toBe(200)

    const { view } = await stateFor(guesser)
    expect(view.round!.phase).toBe('guess')
  })

  it('hands the Guesser the tampered list with no tell of what happened', async () => {
    const { view, raw } = await stateFor(guesser)
    const clues = view.round!.clues!

    expect(clues.map((c) => c.text)).toEqual(['mongoose', ...originalClues.slice(1)])

    // The swapped-out word must not be anywhere in the payload.
    expect(raw).not.toContain(originalClues[0])
    // Nor the secret word, nor any flag describing what was done.
    expect(raw.toLowerCase()).not.toContain(secretWord.toLowerCase())
    expect(raw).not.toContain('wasSwapped')
    expect(raw).not.toContain('wasErased')
    expect(raw).not.toContain('originalText')
    expect(raw).not.toContain('slotIndex')

    // A swapped clue is indistinguishable from an honest one.
    const swapped = clues[0]
    expect(Object.keys(swapped).sort()).toEqual(['displayIndex', 'text'])
  })

  it('lets a spectating teammate see exactly what the Guesser sees', async () => {
    const { view, raw } = await stateFor(spectator)
    expect(view.round!.clues!.map((c) => c.text)).toEqual([
      'mongoose',
      ...originalClues.slice(1),
    ])
    expect(raw.toLowerCase()).not.toContain(secretWord.toLowerCase())
  })

  it('rejects a guess from anyone but the Guesser', async () => {
    const response = await guessRoute(
      post(`/api/rooms/${code}/guess`, { text: secretWord }, spectator.token),
      params(code),
    )
    expect(response.status).toBe(403)
  })

  it('pays out a successful challenge and reveals the original clue', async () => {
    const response = await challengeRoute(
      post(`/api/rooms/${code}/challenge`, { displayIndex: 0 }, guesser.token),
      params(code),
    )
    const { body } = await readBoth(response)
    expect(body.successful).toBe(true)
    expect(body.revealedOriginal).toBe(originalClues[0])

    const { view } = await stateFor(guesser)
    expect(view.round!.clues![0].exposedAsSwap).toBe(true)
    expect(view.round!.clues![0].revealedOriginal).toBe(originalClues[0])
  })

  it('refuses a second challenge', async () => {
    const response = await challengeRoute(
      post(`/api/rooms/${code}/challenge`, { displayIndex: 1 }, guesser.token),
      params(code),
    )
    expect(response.status).toBe(409)
  })

  it('accepts a correct guess, ends the phase, and scores it', async () => {
    const response = await guessRoute(
      post(`/api/rooms/${code}/guess`, { text: secretWord }, guesser.token),
      params(code),
    )
    const { body } = await readBoth(response)
    expect(body.correct).toBe(true)
    expect(body.attemptNumber).toBe(1)

    const { view } = await stateFor(guesser)
    expect(view.round!.phase).toBe('reveal')

    // +3 first guess, +1 successful challenge.
    const guessingTeam = view.round!.guessingTeam
    expect(view.scores[guessingTeam]).toBe(4)
    expect(view.scores[guessingTeam === 'red' ? 'blue' : 'red']).toBe(0)
  })

  it('opens everything up at REVEAL, for every player', async () => {
    for (const seat of [clueGiver, guesser, leadSaboteur, spectator]) {
      const { view } = await stateFor(seat)
      const reveal = view.round!.reveal!
      expect(reveal.secretWord).toBe(secretWord)
      expect(reveal.originalClues.map((c) => c.text)).toEqual(originalClues)
      expect(reveal.actionTypes).toEqual(['swap'])
      expect(reveal.tamperSummary[0]).toContain('SWAPPED')
      expect(reveal.outcome!.correct).toBe(true)
    }
  })
})

describe('idempotency and phase checks', () => {
  let code: string
  let host: Seat
  let seats: Record<string, Seat>

  beforeAll(async () => {
    const created = await createRoomRoute(post('/api/rooms', { name: 'Ana', avatar: '🕵️' }))
    const body = (await readBoth(created)).body
    code = body.code
    host = { name: 'Ana', playerId: body.playerId, token: body.token }
    seats = { Ana: host }

    for (const name of ['Ben', 'Cara', 'Dan']) {
      const joined = await joinRoomRoute(post('/api/rooms/join', { code, name, avatar: '🦊' }))
      const joinBody = (await readBoth(joined)).body
      seats[name] = { name, playerId: joinBody.playerId, token: joinBody.token }
    }
    await startRoute(post(`/api/rooms/${code}/start`, {}, host.token), params(code))
    await advanceRoute(post(`/api/rooms/${code}/advance`, { force: true }, host.token), params(code))
  })

  it('rejects a request with no session token', async () => {
    const response = await stateRoute(
      new NextRequest(`${BASE}/api/rooms/${code}/state`),
      params(code),
    )
    expect(response.status).toBe(403)
  })

  it('rejects a session token issued for a different room', async () => {
    const other = await createRoomRoute(post('/api/rooms', { name: 'Eve', avatar: '🦊' }))
    const otherBody = (await readBoth(other)).body
    const response = await stateRoute(
      get(`/api/rooms/${code}/state`, otherBody.token),
      params(code),
    )
    expect(response.status).toBe(403)
  })

  it('rejects a forged token', async () => {
    const response = await stateRoute(
      get(`/api/rooms/${code}/state`, 'someone.else.forged'),
      params(code),
    )
    expect(response.status).toBe(403)
  })

  it('rejects clues from a player who is not the Clue-giver', async () => {
    const stateResponse = await stateRoute(get(`/api/rooms/${code}/state`, host.token), params(code))
    const view = (await readBoth(stateResponse)).body as RoomView
    const notGiver = Object.values(seats).find((s) => s.name !== view.round!.clueGiver.name)!

    const response = await cluesRoute(
      post(`/api/rooms/${code}/clues`, { clues: ['alpha', 'bravo', 'charlie'] }, notGiver.token),
      params(code),
    )
    expect(response.status).toBe(403)
  })

  it('rejects a second clue submission from the Clue-giver', async () => {
    const stateResponse = await stateRoute(get(`/api/rooms/${code}/state`, host.token), params(code))
    const view = (await readBoth(stateResponse)).body as RoomView
    const giver = seats[view.round!.clueGiver.name]
    const clues = ['alpha', 'bravo', 'charlie', 'delta', 'echo'].slice(
      0,
      view.round!.slotCount,
    )

    const first = await cluesRoute(
      post(`/api/rooms/${code}/clues`, { clues }, giver.token),
      params(code),
    )
    expect(first.status).toBe(200)

    const second = await cluesRoute(
      post(`/api/rooms/${code}/clues`, { clues }, giver.token),
      params(code),
    )
    expect(second.status).toBe(409)
  })

  it('rejects sabotage once the phase has moved on', async () => {
    const stateResponse = await stateRoute(get(`/api/rooms/${code}/state`, host.token), params(code))
    const view = (await readBoth(stateResponse)).body as RoomView
    const lead = seats[view.round!.leadSaboteur.name]

    const first = await sabotageRoute(
      post(`/api/rooms/${code}/sabotage`, { actions: [{ type: 'pass' }] }, lead.token),
      params(code),
    )
    expect(first.status).toBe(200)

    const second = await sabotageRoute(
      post(
        `/api/rooms/${code}/sabotage`,
        { actions: [{ type: 'erase', payload: { slotIndex: 0 } }] },
        lead.token,
      ),
      params(code),
    )
    expect(second.status).toBe(409)
  })

  it('scores the paranoia bonus when a PASS survives two wrong guesses', async () => {
    const stateResponse = await stateRoute(get(`/api/rooms/${code}/state`, host.token), params(code))
    const view = (await readBoth(stateResponse)).body as RoomView
    const guesser = seats[view.round!.guesser.name]
    const guessingTeam = view.round!.guessingTeam
    const sabotageTeam = guessingTeam === 'red' ? 'blue' : 'red'

    for (const wrong of ['wrongone', 'wrongtwo']) {
      await guessRoute(
        post(`/api/rooms/${code}/guess`, { text: wrong }, guesser.token),
        params(code),
      )
    }

    const after = await stateRoute(get(`/api/rooms/${code}/state`, host.token), params(code))
    const final = (await readBoth(after)).body as RoomView
    expect(final.round!.phase).toBe('reveal')
    // sabotageSuccess 3 + passParanoiaBonus 1
    expect(final.scores[sabotageTeam]).toBe(4)
    expect(final.scores[guessingTeam]).toBe(0)
  })
})
