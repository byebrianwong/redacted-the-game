'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AVATARS, DEFAULT_AVATAR } from '@/data/avatars'
import { api, ApiError } from '@/lib/client/api'
import { saveSeat } from '@/lib/client/session'
import { primeAudio } from '@/lib/client/sound'
import { normalizeRoomCode } from '@/lib/ids'
import { ErrorNote } from './ui'

interface Created {
  code: string
  playerId: string
  token: string
}

/**
 * Name + avatar, then either create a room or join one. Used on the home
 * screen and again on a room URL when the visitor has no seat yet, so a
 * shared link drops you straight into the right room with one form to fill.
 */
export function JoinPanel({ fixedCode }: { fixedCode?: string }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState<string>(DEFAULT_AVATAR)
  const [code, setCode] = useState(fixedCode ?? '')
  const [mode, setMode] = useState<'create' | 'join'>(fixedCode ? 'join' : 'create')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const go = async () => {
    if (!name.trim() || busy) return
    // First real gesture — unlock audio so timer ticks work later on iOS.
    primeAudio()
    setBusy(true)
    setError(null)

    try {
      const result =
        mode === 'create'
          ? await api.post<Created>('/api/rooms', { name, avatar })
          : await api.post<Created>('/api/rooms/join', {
              code: normalizeRoomCode(code),
              name,
              avatar,
            })

      saveSeat({
        code: result.code,
        playerId: result.playerId,
        token: result.token,
        name: name.trim(),
      })
      router.push(`/room/${result.code}`)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not do that.')
      setBusy(false)
    }
  }

  const joinDisabled = mode === 'join' && normalizeRoomCode(code).length !== 4

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <label
          className="block text-[0.625rem] uppercase tracking-[0.2em] text-paper-edge"
          htmlFor="agent-name"
        >
          Your name
        </label>
        <input
          id="agent-name"
          className="field"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="who are you"
          maxLength={16}
          autoComplete="nickname"
          disabled={busy}
        />
      </div>

      <div className="space-y-2">
        <p className="text-[0.625rem] uppercase tracking-[0.2em] text-paper-edge">
          Your cover
        </p>
        <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Avatar">
          {AVATARS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={avatar === option}
              aria-label={`Avatar ${option}`}
              onClick={() => setAvatar(option)}
              className="flex h-11 items-center justify-center border text-xl"
              style={{
                borderColor:
                  avatar === option ? 'var(--color-amber)' : 'var(--color-ink-line)',
                backgroundColor:
                  avatar === option
                    ? 'rgba(217,160,43,0.14)'
                    : 'var(--color-ink-raised)',
              }}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      {!fixedCode && (
        <div className="grid grid-cols-2 gap-2">
          {(['create', 'join'] as const).map((option) => (
            <button
              key={option}
              type="button"
              className="btn"
              onClick={() => setMode(option)}
              style={
                mode === option
                  ? {
                      borderColor: 'var(--color-amber)',
                      backgroundColor: 'rgba(217,160,43,0.12)',
                    }
                  : undefined
              }
              aria-pressed={mode === option}
            >
              {option === 'create' ? 'New room' : 'Join room'}
            </button>
          ))}
        </div>
      )}

      {mode === 'join' && !fixedCode && (
        <input
          className="field text-center text-2xl tracking-[0.3em] uppercase"
          value={code}
          onChange={(e) => setCode(normalizeRoomCode(e.target.value))}
          placeholder="CODE"
          maxLength={4}
          autoComplete="off"
          autoCapitalize="characters"
          aria-label="Room code"
          disabled={busy}
        />
      )}

      <ErrorNote>{error}</ErrorNote>

      <button
        className="btn btn-primary w-full"
        onClick={() => void go()}
        disabled={busy || !name.trim() || joinDisabled}
      >
        {busy
          ? 'One moment…'
          : mode === 'create'
            ? 'Open a room'
            : fixedCode
              ? `Join room ${fixedCode}`
              : 'Join'}
      </button>
    </div>
  )
}
