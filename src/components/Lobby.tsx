'use client'

import { useState } from 'react'
import type { RoomView } from '@/lib/game/view'
import type { Team } from '@/lib/game/types'
import { PRESET_META, type PresetName } from '@/config/gameConfig'
import { api, ApiError } from '@/lib/client/api'
import { Doc, ErrorNote, PlayerChip, Stamp, TeamBadge } from './ui'

export function Lobby({ view, onChange }: { view: RoomView; onChange: () => void }) {
  const isHost = view.me?.id === view.hostId
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      onChange()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That did not work.')
    } finally {
      setBusy(false)
    }
  }

  const move = (playerId: string, team: Team) =>
    run(() =>
      api.post(
        `/api/rooms/${view.code}/teams`,
        { assignment: { [playerId]: team } },
        view.code,
      ),
    )

  const share = async () => {
    const url = `${window.location.origin}/room/${view.code}`
    try {
      if (navigator.share) {
        await navigator.share({ title: 'REDACTED', text: `Room ${view.code}`, url })
        return
      }
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // User dismissed the share sheet, or the clipboard is unavailable.
    }
  }

  const teams: Team[] = ['red', 'blue']
  // Count only connected players — the server does, so counting everyone here
  // would leave the Start button enabled on a lobby the server will refuse.
  const connected = view.players.filter((p) => p.connected)
  const counts = {
    red: connected.filter((p) => p.team === 'red').length,
    blue: connected.filter((p) => p.team === 'blue').length,
  }
  const enough =
    connected.length >= 4 &&
    connected.length <= 10 &&
    counts.red >= 2 &&
    counts.blue >= 2 &&
    Math.abs(counts.red - counts.blue) <= 1

  return (
    <div className="space-y-5">
      <Doc title="Room code" meta={<span>{view.players.length}/10 agents</span>}>
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-5xl font-semibold tracking-[0.16em] text-typewriter">
            {view.code}
          </p>
          <button className="btn btn-paper" onClick={() => void share()}>
            {copied ? 'Copied' : 'Share'}
          </button>
        </div>
        <p className="mt-2 text-xs text-typewriter-soft">
          Others join at this code, on their own phone.
        </p>
      </Doc>

      <div className="grid grid-cols-2 gap-3">
        {teams.map((team) => (
          <div key={team} className="space-y-2">
            <div className="flex items-center justify-between">
              <TeamBadge team={team} />
              <span className="font-mono text-xs text-paper-edge">{counts[team]}</span>
            </div>
            <div className="space-y-1.5">
              {view.players
                .filter((p) => p.team === team)
                .map((player) => (
                  <div key={player.id}>
                    <PlayerChip
                      player={player}
                      note={player.id === view.hostId ? 'Host' : undefined}
                      highlight={player.id === view.me?.id}
                    />
                    {isHost && (
                      <button
                        className="mt-1 w-full border border-ink-line py-1 text-[0.625rem] uppercase tracking-[0.16em] text-paper-edge"
                        onClick={() => void move(player.id, team === 'red' ? 'blue' : 'red')}
                        disabled={busy}
                      >
                        Move to {team === 'red' ? 'Blue' : 'Red'}
                      </button>
                    )}
                  </div>
                ))}
              {counts[team] === 0 && (
                <p className="border border-dashed border-ink-line px-2 py-4 text-center text-xs text-paper-edge">
                  Empty
                </p>
              )}
            </div>
          </div>
        ))}
      </div>

      {isHost && (
        <button
          className="btn w-full"
          onClick={() => void run(() => api.post(`/api/rooms/${view.code}/teams`, { shuffle: true }, view.code))}
          disabled={busy}
        >
          Auto-balance teams
        </button>
      )}

      <div className="space-y-2">
        <p className="text-[0.625rem] uppercase tracking-[0.2em] text-paper-edge">
          House rules
        </p>
        {(Object.keys(PRESET_META) as PresetName[]).map((name) => {
          const meta = PRESET_META[name]
          const active = view.preset === name
          return (
            <button
              key={name}
              aria-label={`${meta.label} rules: ${meta.tagline}`}
              className="block w-full border px-3 py-2.5 text-left transition-colors"
              style={{
                borderColor: active ? 'var(--color-amber)' : 'var(--color-ink-line)',
                backgroundColor: active
                  ? 'rgba(217,160,43,0.08)'
                  : 'var(--color-ink-raised)',
              }}
              onClick={() =>
                isHost &&
                void run(() =>
                  api.post(`/api/rooms/${view.code}/preset`, { preset: name }, view.code),
                )
              }
              disabled={!isHost || busy}
              aria-pressed={active}
            >
              <span className="font-display text-sm font-bold uppercase tracking-[0.12em] text-paper">
                {meta.label}
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-paper-edge">
                {meta.tagline}
              </span>
              <span className="mt-1 block font-mono text-[0.625rem] text-paper-edge opacity-70">
                {meta.detail}
              </span>
            </button>
          )
        })}
      </div>

      <ErrorNote>{error}</ErrorNote>

      {isHost ? (
        <>
          <button
            className="btn btn-primary w-full"
            onClick={() => void run(() => api.post(`/api/rooms/${view.code}/start`, {}, view.code))}
            disabled={busy || !enough}
          >
            Start the game
          </button>
          {!enough && (
            <p className="text-center text-xs text-paper-edge">
              Need 4-10 players, at least 2 per team, teams within one of each other.
            </p>
          )}
        </>
      ) : (
        <div className="text-center">
          <Stamp tone="paper">Awaiting host</Stamp>
        </div>
      )}
    </div>
  )
}
