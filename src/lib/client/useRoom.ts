'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { RoomView } from '@/lib/game/view'
import { ROOM_CHANGED, roomChannel } from '@/lib/realtime'
import { api, ApiError } from './api'
import { createRefresher } from './refresher'

/** The longest a phone can be out of date if the instant signal does not arrive. */
const POLL_MS = 1200

/**
 * The client's whole view of the game.
 *
 * It fetches this player's view every 1.2 seconds. The server also checks the
 * phase timer on each fetch, so this regular check is what moves the game on when
 * time runs out. The game works with the regular check alone.
 *
 * When Supabase is set up, the server also sends a "this room changed" signal
 * after each change, and the phone fetches straight away. The signal carries no
 * game data, so the database tables can stay closed to browsers.
 */
export function useRoom(code: string) {
  const [view, setView] = useState<RoomView | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** No valid seat in this room — the caller should offer a join form. */
  const [needsSeat, setNeedsSeat] = useState(false)
  const [missing, setMissing] = useState(false)
  const mounted = useRef(true)

  const { poll, refresh } = useMemo(
    () =>
      createRefresher(async () => {
        try {
          const next = await api.get<RoomView>(`/api/rooms/${code}/state`, code)
          if (!mounted.current) return
          setView(next)
          setError(null)
          setNeedsSeat(false)
          setMissing(false)
        } catch (e) {
          if (!mounted.current) return
          if (e instanceof ApiError && e.status === 403) {
            setNeedsSeat(true)
            setError(null)
          } else if (e instanceof ApiError && e.code === 'room_not_found') {
            setMissing(true)
            setError(null)
          } else {
            setError(e instanceof Error ? e.message : 'Lost contact with the room.')
          }
        }
      }),
    [code],
  )

  useEffect(() => {
    mounted.current = true
    void refresh()
    const id = setInterval(() => void poll(), POLL_MS)

    // Coming back to a backgrounded phone should feel immediate.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      mounted.current = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [poll, refresh])

  // The instant signal, only when Supabase is set up.
  const roomId = view?.id
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !key || !roomId) return

    let dispose: (() => void) | undefined
    let cancelled = false

    void (async () => {
      try {
        const { createClient } = await import('@supabase/supabase-js')
        if (cancelled) return
        const client = createClient(url, key, { auth: { persistSession: false } })
        const channel = client
          .channel(roomChannel(roomId))
          .on('broadcast', { event: ROOM_CHANGED }, () => void refresh())
          .subscribe()
        dispose = () => void client.removeChannel(channel)
      } catch {
        // The regular check still keeps this phone up to date.
      }
    })()

    return () => {
      cancelled = true
      dispose?.()
    }
  }, [roomId, refresh])

  return { view, error, needsSeat, missing, refresh }
}
