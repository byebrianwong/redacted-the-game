'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RoomView } from '@/lib/game/view'
import { api, ApiError } from './api'

/** Fast enough that a phase change feels instant around a table. */
const POLL_MS = 1200

/**
 * The client's whole view of the game.
 *
 * Polling is the primary sync mechanism, not a fallback, and that is a
 * deliberate choice. The state endpoint is also what advances expired phase
 * timers server-side, so a steady poll doubles as the game clock — no cron, no
 * background worker, and no class of bug where a missed realtime event leaves
 * one player stranded on a dead screen.
 *
 * Supabase Realtime, when configured, is layered on top purely as an
 * accelerator: it carries a contentless "this room changed" nudge that triggers
 * an immediate refetch. No game data travels over the socket, which is what
 * lets the tables stay locked down behind deny-all RLS.
 */
export function useRoom(code: string) {
  const [view, setView] = useState<RoomView | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** No valid seat in this room — the caller should offer a join form. */
  const [needsSeat, setNeedsSeat] = useState(false)
  const [missing, setMissing] = useState(false)
  const inFlight = useRef(false)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      const next = await api.get<RoomView>(`/api/rooms/${code}/state`, code)
      if (mounted.current) {
        setView(next)
        setError(null)
        setNeedsSeat(false)
        setMissing(false)
      }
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
    } finally {
      inFlight.current = false
    }
  }, [code])

  useEffect(() => {
    mounted.current = true
    void refresh()
    const id = setInterval(() => void refresh(), POLL_MS)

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
  }, [refresh])

  // Realtime nudge, only when Supabase is configured.
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !key || !view?.code) return

    let dispose: (() => void) | undefined
    let cancelled = false

    void (async () => {
      try {
        const { createClient } = await import('@supabase/supabase-js')
        if (cancelled) return
        const client = createClient(url, key, { auth: { persistSession: false } })
        const channel = client
          .channel(`redacted:${view.code}`)
          .on('broadcast', { event: 'changed' }, () => void refresh())
          .subscribe()
        dispose = () => void client.removeChannel(channel)
      } catch {
        // Polling already covers us.
      }
    })()

    return () => {
      cancelled = true
      dispose?.()
    }
  }, [view?.code, refresh])

  return { view, error, needsSeat, missing, refresh }
}
