/**
 * The four-player page: one browser tab, four seats.
 *
 * These tests run the real client code against the real route handlers. `fetch`
 * is replaced with a small stand-in that behaves like one browser: it calls the
 * handler directly, keeps cookies between requests, and sends them back. The
 * cookie matters, because the server falls back to it when a request carries no
 * token, and it belongs to whichever player joined last.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { POST as createRoomRoute } from '@/app/api/rooms/route'
import { POST as joinRoomRoute } from '@/app/api/rooms/join/route'
import { GET as stateRoute } from '@/app/api/rooms/[code]/state/route'
import { POST as startRoute } from '@/app/api/rooms/[code]/start/route'
import { POST as advanceRoute } from '@/app/api/rooms/[code]/advance/route'
import { POST as cluesRoute } from '@/app/api/rooms/[code]/clues/route'
import { POST as sabotageRoute } from '@/app/api/rooms/[code]/sabotage/route'
import { SOLO_PLAYERS } from '@/data/soloPlayers'
import { api } from '@/lib/client/api'
import {
  clearSeat,
  loadSeat,
  loadSoloSeats,
  pinSeat,
  saveSeat,
  saveSoloSeats,
  type Seat,
} from '@/lib/client/session'
import {
  isPanelMessage,
  openSoloTable,
  panelStatus,
  tableSummary,
  type PanelStatus,
} from '@/lib/client/solo'
import { handOffSounds, playStamp, playTick } from '@/lib/client/sound'
import type { RoomView } from '@/lib/game/view'

const BASE = 'http://localhost:3000'

type RoomRoute = (
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
) => Promise<Response>

const ROOM_ROUTES: Record<string, RoomRoute> = {
  state: stateRoute,
  start: startRoute,
  advance: advanceRoute,
  clues: cluesRoute,
  sabotage: sabotageRoute,
}

/** Every request the "browser" made, with the token it carried. */
let sent: { path: string; token: string | null; raw: string }[]

function installBrowser(): void {
  const storage = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  })

  const cookies = new Map<string, string>()
  sent = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    if (cookies.size) {
      headers.set('cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '))
    }
    const request = new NextRequest(`${BASE}${path}`, {
      method: init.method,
      headers,
      body: init.body as string | undefined,
    })

    const response = await (async () => {
      if (path === '/api/rooms') return createRoomRoute(request)
      if (path === '/api/rooms/join') return joinRoomRoute(request)
      const [, code, action] = path.match(/^\/api\/rooms\/([A-Z]{4})\/(\w+)$/)!
      return ROOM_ROUTES[action](request, { params: Promise.resolve({ code }) })
    })()

    const setCookie = response.headers.get('set-cookie')
    if (setCookie) {
      const [name, value] = setCookie.split(';')[0].split('=')
      cookies.set(name, value)
    }
    sent.push({
      path,
      token: headers.get('x-player-token'),
      raw: await response.clone().text(),
    })
    return response
  })
}

/** Do something as one panel. In the browser each panel has its own pin. */
async function asPanel<T>(seat: Seat, action: () => Promise<T>): Promise<T> {
  pinSeat(seat)
  try {
    return await action()
  } finally {
    pinSeat(null)
  }
}

const stateOf = (seat: Seat) =>
  asPanel(seat, () => api.get<RoomView>(`/api/rooms/${seat.code}/state`, seat.code))

const postAs = (seat: Seat, action: string, body: unknown) =>
  asPanel(seat, () => api.post(`/api/rooms/${seat.code}/${action}`, body, seat.code))

beforeEach(installBrowser)

afterEach(() => {
  pinSeat(null)
  handOffSounds(null)
  vi.unstubAllGlobals()
})

describe('seat storage', () => {
  const seat = (name: string, code = 'ABCD'): Seat => ({
    code,
    name,
    playerId: `id-${name}`,
    token: `token-${name}`,
  })

  it('leaves the normal one-seat-per-tab storage as it was', () => {
    expect(loadSeat('ABCD')).toBeNull()
    saveSeat(seat('Zoe'))
    expect(loadSeat('abcd')).toEqual(seat('Zoe'))
    expect(loadSeat()).toEqual(seat('Zoe'))
    expect(loadSeat('WXYZ')).toBeNull()
    clearSeat()
    expect(loadSeat('ABCD')).toBeNull()
  })

  it('keeps the four seats apart from the normal seat, and per room', () => {
    saveSeat(seat('Zoe'))
    saveSoloSeats('ABCD', [seat('Ana'), seat('Ben')])
    saveSoloSeats('WXYZ', [seat('Ana', 'WXYZ')])

    expect(loadSeat('ABCD')?.name).toBe('Zoe')
    expect(loadSoloSeats('abcd')?.map((s) => s.name)).toEqual(['Ana', 'Ben'])
    expect(loadSoloSeats('WXYZ')).toHaveLength(1)
    expect(loadSoloSeats('QQQQ')).toBeNull()
  })

  it('uses the pinned seat instead of the one in storage', () => {
    saveSeat(seat('Zoe'))
    pinSeat(seat('Ben'))
    expect(loadSeat('ABCD')?.name).toBe('Ben')
    // A pinned panel never borrows the tab's normal seat, even for another room.
    expect(loadSeat('WXYZ')).toBeNull()
    pinSeat(null)
    expect(loadSeat('ABCD')?.name).toBe('Zoe')
  })
})

describe('opening the four-player page', () => {
  it('makes a Practice room with four different players, two on each team', async () => {
    const code = await openSoloTable()
    const seats = loadSoloSeats(code)!

    expect(seats.map((s) => s.name)).toEqual(SOLO_PLAYERS.map((p) => p.name))
    expect(new Set(seats.map((s) => s.token)).size).toBe(4)

    const view = await stateOf(seats[0])
    expect(view.preset).toBe('practice')
    expect(view.hostId).toBe(seats[0].playerId)
    // Checked by name, not by position. In a test two players can join in the same
    // millisecond, and then their order in the list is random.
    expect(Object.fromEntries(view.players.map((p) => [p.name, p.team]))).toEqual({
      Ana: 'red',
      Ben: 'blue',
      Cara: 'red',
      Dan: 'blue',
    })
    expect(new Set(view.players.map((p) => p.avatar)).size).toBe(4)
  })

  it('reads every panel back as its own player, despite the shared cookie', async () => {
    const code = await openSoloTable()

    // Proof that the hazard is real: with no token the server answers as Dan,
    // because he joined last and owns the cookie.
    const noToken = await api.get<RoomView>(`/api/rooms/${code}/state`, code)
    expect(sent.at(-1)!.token).toBeNull()
    expect(noToken.me?.name).toBe('Dan')

    // Seats are read from storage again, which is what a page refresh does.
    for (const seat of loadSoloSeats(code)!) {
      const view = await stateOf(seat)
      expect(sent.at(-1)!.token).toBe(seat.token)
      expect(view.me?.id).toBe(seat.playerId)
      expect(view.me?.name).toBe(seat.name)
    }
  })

  it('stores nothing if a player cannot be seated', async () => {
    const working = globalThis.fetch
    let calls = 0
    vi.stubGlobal('fetch', (path: string, init: RequestInit) =>
      ++calls === 3
        ? Promise.resolve(Response.json({ error: 'That room is full.' }, { status: 409 }))
        : working(path, init),
    )
    await expect(openSoloTable()).rejects.toThrow('That room is full.')
    const { code } = JSON.parse(sent[0].raw) as { code: string }
    expect(loadSoloSeats(code)).toBeNull()
  })
})

describe('labels for the four panels', () => {
  it('follows a round and names exactly one player to act', async () => {
    const code = await openSoloTable()
    const seats = loadSoloSeats(code)!

    const look = async () => {
      const views: RoomView[] = []
      for (const seat of seats) views.push(await stateOf(seat))
      const statuses = views.map(panelStatus)
      return { views, statuses, summary: tableSummary(statuses) }
    }

    let table = await look()
    expect(table.statuses.map((s) => s.role)).toEqual(['Host', 'Player', 'Player', 'Player'])
    expect(table.summary).toBe('Ana: Start the game')

    await postAs(seats[0], 'start', {})
    table = await look()
    expect(table.statuses.every((s) => s.action === null)).toBe(true)
    expect(table.summary).toContain('Nobody has to act')

    await postAs(seats[0], 'advance', { force: true })
    table = await look()
    const giver = table.views.findIndex((v) => v.round!.role === 'clue_giver')
    const secret = table.views[giver].round!.secretWord!
    expect(table.statuses[giver].role).toBe('Clue-giver')
    expect(table.summary).toBe(`${seats[giver].name}: Write the clues`)

    // Each panel's raw response, and what it tells the page.
    const lastFour = sent.slice(-4)
    lastFour.forEach(({ raw }, i) => {
      if (i === giver) expect(raw).toContain(secret)
      else expect(raw.toLowerCase()).not.toContain(secret.toLowerCase())
    })
    expect(JSON.stringify(table.statuses)).not.toContain(secret)

    // None of these is in the secret word list, so they are always legal clues.
    await postAs(seats[giver], 'clues', { clues: ['zebra', 'quartz', 'oboe'] })
    table = await look()
    const lead = table.views.findIndex((v) => v.round!.role === 'lead_saboteur')
    expect(table.summary).toBe(`${seats[lead].name}: Tamper or pass`)

    await postAs(seats[lead], 'sabotage', { actions: [{ type: 'pass', payload: null }] })
    table = await look()
    const guesser = table.views.findIndex((v) => v.round!.role === 'guesser')
    expect(table.summary).toBe(`${seats[guesser].name}: Make a guess`)

    await postAs(seats[0], 'advance', { force: true })
    table = await look()
    expect(table.summary).toBe('Ana: Start next round')

    // After the last round, level scores mean another round instead of the end.
    const last = { ...table.views[0], roundNumber: table.views[0].totalRounds }
    expect(panelStatus({ ...last, scores: { red: 2, blue: 2 } }).action).toBe('Start next round')
    expect(panelStatus({ ...last, scores: { red: 3, blue: 2 } }).action).toBe('Show final scores')
  })

  it('has a line for a page that is still loading and for a finished game', () => {
    expect(tableSummary([null, null, null, null])).toBe('Opening four screens…')
    const done: PanelStatus = { team: 'red', role: 'Host', action: null, phase: 'finished' }
    expect(tableSummary([done, done, done, done])).toBe('The game is over.')
  })

  it('ignores messages that did not come from a panel', () => {
    for (const other of [null, 'hello', 42, {}, { type: 'webpackOk' }]) {
      expect(isPanelMessage(other)).toBe(false)
    }
    expect(isPanelMessage({ type: 'redacted.solo', sound: 'tick' })).toBe(true)
  })
})

describe('sound', () => {
  it('hands sounds over instead of playing them, until told to stop', () => {
    const created = vi.fn()
    vi.stubGlobal('window', {
      AudioContext: class {
        constructor() {
          created()
          throw new Error('no audio in tests')
        }
      },
    })
    const heard: string[] = []
    handOffSounds((sound) => heard.push(sound))
    playTick()
    playStamp()
    expect(heard).toEqual(['tick', 'stamp'])
    expect(created).not.toHaveBeenCalled()

    handOffSounds(null)
    playTick()
    expect(heard).toHaveLength(2)
    expect(created).toHaveBeenCalledTimes(1)
  })
})
