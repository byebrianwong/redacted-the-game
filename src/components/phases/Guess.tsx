'use client'

import { useState } from 'react'
import type { GuesserClueView, RoomView } from '@/lib/game/view'
import { api, ApiError } from '@/lib/client/api'
import { Doc, ErrorNote, RoleHeader, Stamp, Timer } from '../ui'

export function Guess({ view, onDone }: { view: RoomView; onDone: () => void }) {
  const round = view.round!
  const { role } = round

  if (role === 'lead_saboteur' || role === 'saboteur') {
    return <SaboteurWatch view={view} />
  }

  return <GuessDesk view={view} onDone={onDone} />
}

function ClueList({
  clues,
  onFlag,
  flagging,
  flaggedIndex,
}: {
  clues: readonly GuesserClueView[]
  onFlag?: (displayIndex: number) => void
  flagging?: boolean
  flaggedIndex?: number
}) {
  return (
    <ol className="space-y-2">
      {clues.map((clue) => {
        const isFlagged = flaggedIndex === clue.displayIndex
        const body = (
          <>
            <span className="w-7 shrink-0 text-center font-mono text-xs text-typewriter-soft">
              {String(clue.displayIndex + 1).padStart(2, '0')}
            </span>
            <span className="flex-1">
              {clue.text === null ? (
                <span className="redaction block h-7" aria-label="This clue was erased" />
              ) : (
                <span className="block font-mono text-xl tracking-wide text-typewriter">
                  <span className={clue.exposedAsSwap ? 'line-through opacity-50' : ''}>
                    {clue.text}
                  </span>
                  {clue.revealedOriginal && (
                    <span className="ml-2 text-stamp-red">{clue.revealedOriginal}</span>
                  )}
                </span>
              )}
            </span>
            {clue.exposedAsSwap && (
              <Stamp tone="red" className="!text-[0.5625rem]">
                Forged
              </Stamp>
            )}
          </>
        )

        return (
          <li key={clue.displayIndex}>
            {flagging && onFlag ? (
              <button
                type="button"
                onClick={() => onFlag(clue.displayIndex)}
                aria-label={`Flag clue ${clue.displayIndex + 1}${
                  clue.text ? `, ${clue.text}` : ', erased'
                }, as tampered`}
                className="flex w-full items-center gap-2 border-2 border-dashed px-2 py-2.5 text-left"
                style={{ borderColor: 'var(--color-stamp-red)' }}
              >
                {body}
              </button>
            ) : (
              <div
                className="flex items-center gap-2 border px-2 py-2.5"
                style={{
                  borderColor: isFlagged
                    ? 'var(--color-stamp-red)'
                    : 'var(--color-paper-edge)',
                }}
              >
                {body}
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function GuessDesk({ view, onDone }: { view: RoomView; onDone: () => void }) {
  const round = view.round!
  const isGuesser = round.role === 'guesser'
  const clues = round.clues ?? []

  const [text, setText] = useState('')
  const [flagging, setFlagging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submitGuess = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      await api.post(`/api/rooms/${view.code}/guess`, { text }, view.code)
      setText('')
      onDone()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not send that guess.')
    } finally {
      setBusy(false)
    }
  }

  const submitChallenge = async (displayIndex: number) => {
    setBusy(true)
    setError(null)
    try {
      await api.post(`/api/rooms/${view.code}/challenge`, { displayIndex }, view.code)
      setFlagging(false)
      onDone()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not send that challenge.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <RoleHeader
        role={isGuesser ? 'You are the Guesser' : 'You are backup'}
        instruction={
          isGuesser
            ? 'The other team may have tampered with these. They may also have done nothing at all. You will not be told which.'
            : `Talk it through with ${round.guesser.name} — they submit.`
        }
      />

      <Doc
        title="Received transmission"
        meta={
          <span className="tabular-nums">
            {round.guessesRemaining} guess{round.guessesRemaining === 1 ? '' : 'es'} left
          </span>
        }
      >
        <ClueList
          clues={clues}
          onFlag={submitChallenge}
          flagging={flagging && isGuesser}
          flaggedIndex={round.challenge?.flaggedDisplayIndex}
        />

        {clues.some((c) => c.text === null) && (
          <p className="mt-3 border-t border-paper-edge pt-3 text-xs text-typewriter-soft">
            A clue was written there. It is gone. That is all you get.
          </p>
        )}
      </Doc>

      {round.challenge?.spent && (
        <ChallengeResult
          successful={round.challenge.successful}
          revealedOrder={round.challenge.revealedOrder}
        />
      )}

      {round.guesses.length > 0 && (
        <div className="space-y-1.5">
          {round.guesses.map((g) => (
            <div
              key={g.attemptNumber}
              className="flex items-center gap-3 border border-ink-line bg-ink-raised px-3 py-2"
            >
              <span className="font-mono text-xs text-paper-edge">
                {String(g.attemptNumber).padStart(2, '0')}
              </span>
              <span className="flex-1 font-mono text-base text-paper">{g.text}</span>
              <span
                className="text-xs uppercase tracking-[0.16em]"
                style={{ color: g.correct ? '#5fa877' : 'var(--color-stamp-red)' }}
              >
                {g.correct ? 'Correct' : 'No'}
              </span>
            </div>
          ))}
        </div>
      )}

      <ErrorNote>{error}</ErrorNote>

      {isGuesser ? (
        <div className="space-y-2">
          <input
            className="field"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void submitGuess()}
            placeholder="your guess"
            aria-label="Your guess"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={40}
            disabled={busy}
          />
          <button
            className="btn btn-primary w-full"
            onClick={() => void submitGuess()}
            disabled={busy || !text.trim()}
          >
            Submit guess
          </button>

          {round.challengesRemaining > 0 && (
            <button
              className="btn w-full"
              onClick={() => setFlagging(!flagging)}
              disabled={busy}
            >
              {flagging ? 'Cancel' : 'Flag a clue as tampered'}
            </button>
          )}
          {flagging && (
            <p className="text-sm text-amber">
              Tap the clue you think they touched. One shot. Getting it wrong costs you.
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-paper-edge">
          Only {round.guesser.name} can submit. Say it out loud instead.
        </p>
      )}

      <Timer deadline={round.phaseDeadline} label="Time" />
    </div>
  )
}

function ChallengeResult({
  successful,
  revealedOrder,
}: {
  successful: boolean
  revealedOrder: string[] | null
}) {
  if (successful) {
    return (
      <div
        className="border-l-2 px-3 py-4"
        style={{ borderColor: '#5fa877', backgroundColor: 'rgba(95,168,119,0.08)' }}
      >
        <Stamp tone="success" animate className="!text-[0.6875rem]">
          Tampering confirmed
        </Stamp>
        {revealedOrder && (
          // Extra top margin: the stamp is rotated, so its visual box overhangs
          // its layout box and would otherwise sit on top of this line.
          <p className="mt-4 font-mono text-sm text-paper">
            Original order: {revealedOrder.join(' · ')}
          </p>
        )}
      </div>
    )
  }

  return (
    <div
      className="border-l-2 px-3 py-4"
      style={{ borderColor: 'var(--color-stamp-red)', backgroundColor: 'rgba(168,30,18,0.08)' }}
    >
      <Stamp tone="red" animate className="!text-[0.6875rem]">
        Challenge failed
      </Stamp>
      <p className="mt-4 text-sm text-paper-edge">
        That clue was honest. Which tells you something.
      </p>
    </div>
  )
}

function SaboteurWatch({ view }: { view: RoomView }) {
  const round = view.round!
  return (
    <div className="space-y-5">
      <RoleHeader
        tone="blue"
        role="Your work is done"
        instruction={`${round.guesser.name} is guessing now. Watch it land.`}
      />

      {round.ownAction && (
        <Doc title="What you did">
          <ul className="space-y-1">
            {round.ownAction.summary.map((line, i) => (
              <li key={i} className="font-mono text-sm text-typewriter">
                {line}
              </li>
            ))}
          </ul>
        </Doc>
      )}

      <div className="space-y-1.5">
        {round.guesses.length === 0 ? (
          <p className="text-sm text-paper-edge">No guesses yet.</p>
        ) : (
          round.guesses.map((g) => (
            <div
              key={g.attemptNumber}
              className="flex items-center gap-3 border border-ink-line bg-ink-raised px-3 py-2"
            >
              <span className="font-mono text-xs text-paper-edge">
                {String(g.attemptNumber).padStart(2, '0')}
              </span>
              <span className="flex-1 font-mono text-base text-paper">{g.text}</span>
              <span
                className="text-xs uppercase tracking-[0.16em]"
                style={{ color: g.correct ? '#5fa877' : 'var(--color-stamp-red)' }}
              >
                {g.correct ? 'Correct' : 'No'}
              </span>
            </div>
          ))
        )}
      </div>

      <Timer deadline={round.phaseDeadline} label="Time" />
    </div>
  )
}
