/** The "this room changed" signal, from the server to a phone's next fetch. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST as createRoomRoute } from '@/app/api/rooms/route'
import { GET as stateRoute } from '@/app/api/rooms/[code]/state/route'
import { createRefresher } from '@/lib/client/refresher'
import type { RoomView } from '@/lib/game/view'
import { ROOM_CHANGED, roomChannel } from '@/lib/realtime'
import { getStore } from '@/lib/store'
import { getSupabaseStore } from '@/lib/store/supabase'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('channel name', () => {
  it('is the same on the server and on a phone', async () => {
    const created = await createRoomRoute(
      new NextRequest('http://localhost:3000/api/rooms', {
        method: 'POST',
        body: JSON.stringify({ name: 'Ana', avatar: '🕵️' }),
      }),
    )
    const { code, token } = await created.json()
    const response = await stateRoute(
      new NextRequest(`http://localhost:3000/api/rooms/${code}/state`, {
        headers: { 'x-player-token': token },
      }),
      { params: Promise.resolve({ code }) },
    )
    // A phone knows only what is in its view.
    const phoneListensOn = roomChannel(((await response.json()) as RoomView).id)

    // The engine passes the stored room's id to `notify`.
    const room = (await getStore().getRoomByCode(code))!
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(null))
    vi.stubGlobal('fetch', fetchMock)
    await getSupabaseStore().notify!(room.id)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const { messages } = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    expect(messages).toHaveLength(1)
    expect(messages[0].topic).toBe(phoneListensOn)
    expect(messages[0].event).toBe(ROOM_CHANGED)
    // The signal says that something changed, and nothing about what.
    expect(Object.keys(messages[0].payload)).toEqual(['at'])
  })
})

describe('createRefresher', () => {
  /** A fetch that stays open until the test finishes it. */
  function slowFetch() {
    const open: (() => void)[] = []
    const fetchOnce = vi.fn(() => new Promise<void>((resolve) => open.push(resolve)))
    const finish = async () => {
      open.shift()!()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    return { fetchOnce, finish }
  }

  it('skips a regular check while a fetch is running', async () => {
    const { fetchOnce, finish } = slowFetch()
    const { poll } = createRefresher(fetchOnce)
    void poll()
    void poll()
    await finish()
    expect(fetchOnce).toHaveBeenCalledTimes(1)
  })

  it('fetches once more when something changes during a fetch', async () => {
    const { fetchOnce, finish } = slowFetch()
    const { poll, refresh } = createRefresher(fetchOnce)
    void poll()
    void refresh()
    void refresh()
    expect(fetchOnce).toHaveBeenCalledTimes(1)
    await finish()
    expect(fetchOnce).toHaveBeenCalledTimes(2)
    await finish()
    expect(fetchOnce).toHaveBeenCalledTimes(2)

    // It is ready for the next check afterwards.
    void poll()
    expect(fetchOnce).toHaveBeenCalledTimes(3)
    await finish()
  })
})
