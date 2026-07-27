'use client'

import { useState } from 'react'
import type { RoomView } from '@/lib/game/view'
import { api, ApiError } from '@/lib/client/api'
import { ErrorNote } from './ui'

/**
 * Escape hatch for a round stuck behind someone whose phone died. Collapsed by
 * default — it exists for the one round in twenty that needs it, and should not
 * clutter the other nineteen.
 */
export function HostControls({ view, onChange }: { view: RoomView; onChange: () => void }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const round = view.round
  if (!round || view.me?.id !== view.hostId) return null
  if (round.phase === 'reveal' || round.phase === 'game_over') return null

  const dropped = [round.clueGiver, round.guesser, round.leadSaboteur].filter(
    (p) => !p.connected,
  )

  const run = async (body: unknown) => {
    setBusy(true)
    setError(null)
    try {
      await api.post(`/api/rooms/${view.code}/host`, body, view.code)
      onChange()
      setOpen(false)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That did not work.')
    } finally {
      setBusy(false)
    }
  }

  const replacements = (role: 'clue_giver' | 'guesser' | 'lead_saboteur') => {
    const team = role === 'lead_saboteur' ? round.sabotageTeam : round.guessingTeam
    const taken = new Set(
      role === 'lead_saboteur'
        ? [round.leadSaboteur.id]
        : [round.clueGiver.id, round.guesser.id],
    )
    return view.players.filter((p) => p.team === team && p.connected && !taken.has(p.id))
  }

  return (
    <div className="mt-8 border-t border-ink-line pt-4">
      {dropped.length > 0 && !open && (
        <p className="mb-2 text-xs text-stamp-red">
          {dropped.map((p) => p.name).join(' and ')}{' '}
          {dropped.length === 1 ? 'has' : 'have'} dropped out.
        </p>
      )}

      <button
        className="text-[0.625rem] uppercase tracking-[0.2em] text-paper-edge underline underline-offset-4"
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide host controls' : 'Host controls'}
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <ErrorNote>{error}</ErrorNote>

          {(['clue_giver', 'guesser', 'lead_saboteur'] as const).map((role) => {
            const options = replacements(role)
            if (options.length === 0) return null
            const current =
              role === 'clue_giver'
                ? round.clueGiver
                : role === 'guesser'
                  ? round.guesser
                  : round.leadSaboteur
            return (
              <div key={role}>
                <p className="text-[0.625rem] uppercase tracking-[0.16em] text-paper-edge">
                  Replace {current.name}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {options.map((p) => (
                    <button
                      key={p.id}
                      className="border border-ink-line px-2 py-1 text-xs text-paper"
                      onClick={() => void run({ action: 'reassign', role, playerId: p.id })}
                      disabled={busy}
                    >
                      {p.avatar} {p.name}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}

          <button
            className="btn w-full"
            onClick={() => void run({ action: 'skip' })}
            disabled={busy}
          >
            Skip this round — nobody scores
          </button>
        </div>
      )}
    </div>
  )
}
