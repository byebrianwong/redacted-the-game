'use client'

import { useEffect, useRef, useState } from 'react'
import type { RoomView } from '@/lib/game/view'
import { api, ApiError } from '@/lib/client/api'
import { validateClue } from '@/lib/game/validation'
import { useCountdown } from '@/lib/client/useCountdown'
import { Doc, ErrorNote, RoleHeader, Timer, WaitingRoom } from '../ui'

export function Clues({ view, onDone }: { view: RoomView; onDone: () => void }) {
  const round = view.round!
  const { role } = round

  if (role === 'clue_giver') return <ClueWriter view={view} onDone={onDone} />

  if (role === 'guesser' || role === 'spectating_teammate') {
    return (
      <WaitingRoom
        title="Clues being written"
        body={`${round.clueGiver.name} is writing ${round.slotCount} clues. They will pass through the other team before they reach you.`}
        deadline={round.phaseDeadline}
      />
    )
  }

  return (
    <WaitingRoom
      title="Clue interception in progress"
      body="Nothing to do yet. When the transmission lands you will see every clue before the Guesser does."
      deadline={round.phaseDeadline}
    />
  )
}

function ClueWriter({ view, onDone }: { view: RoomView; onDone: () => void }) {
  const round = view.round!
  const secretWord = round.secretWord ?? ''
  const [values, setValues] = useState<string[]>(() => Array(round.slotCount).fill(''))
  const [serverErrors, setServerErrors] = useState<Record<number, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const { seconds } = useCountdown(round.phaseDeadline)
  const autoSubmitted = useRef(false)

  const submit = async (lenient: boolean) => {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    setServerErrors({})
    try {
      await api.post(`/api/rooms/${view.code}/clues`, { clues: values, lenient }, view.code)
      onDone()
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message)
        if (e.details) setServerErrors(e.details)
      } else {
        setError('Could not send the clues.')
      }
      setSubmitting(false)
    }
  }

  // At the buzzer, send whatever is typed. `lenient` tells the server to drop
  // illegal clues rather than reject the lot — three good clues beat a
  // forfeited round.
  useEffect(() => {
    if (seconds > 0 || autoSubmitted.current || round.cluesSubmitted) return
    autoSubmitted.current = true
    void submit(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, round.cluesSubmitted])

  const localErrors = values.map((value, i) => {
    if (!value.trim()) return null
    const result = validateClue(value, {
      secretWord,
      existing: values.filter((_, j) => j !== i).map((v) => v.trim().toLowerCase()),
    })
    return result.ok ? null : result.message
  })

  const filled = values.filter((v) => v.trim()).length
  const blocked = localErrors.some(Boolean)

  return (
    <div className="space-y-5">
      <RoleHeader
        role="You are the Clue-giver"
        instruction="One word per slot. Letters only. Write clues that still work if one of them turns out to be a lie."
      />

      <Doc
        title={`Secret word — ${round.slotCount} slots`}
        meta={<span className="tabular-nums">{filled}/{round.slotCount}</span>}
      >
        <p className="font-mono text-2xl font-semibold tracking-tight text-typewriter">
          {secretWord}
        </p>
      </Doc>

      <div className="space-y-3">
        {values.map((value, i) => {
          const message = localErrors[i] ?? serverErrors[i]
          return (
            <div key={i}>
              <label className="flex items-center gap-3">
                <span
                  className="w-7 shrink-0 text-center font-mono text-sm text-paper-edge"
                  aria-hidden
                >
                  {String(i + 1).padStart(2, '0')}
                </span>
                <input
                  className="field"
                  value={value}
                  onChange={(e) => {
                    const next = [...values]
                    next[i] = e.target.value
                    setValues(next)
                  }}
                  placeholder="one word"
                  aria-label={`Clue ${i + 1}`}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={20}
                  disabled={submitting}
                />
              </label>
              {message && (
                <p className="mt-1 pl-10 text-xs text-stamp-red" role="alert">
                  {message}
                </p>
              )}
            </div>
          )
        })}
      </div>

      <ErrorNote>{error}</ErrorNote>

      <button
        className="btn btn-primary w-full"
        onClick={() => void submit(false)}
        disabled={submitting || blocked || filled === 0}
      >
        {submitting ? 'Transmitting…' : 'Send clues'}
      </button>

      <p className="text-xs leading-relaxed text-paper-edge">
        Blank slots are forfeited. When the clock runs out whatever you have typed is sent
        automatically.
      </p>

      <Timer deadline={round.phaseDeadline} label="Time" />
    </div>
  )
}
