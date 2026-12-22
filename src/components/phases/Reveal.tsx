'use client'

import { useEffect, useState } from 'react'
import { endsAfterThisRound } from '@/lib/game/scoring'
import type { RoomView } from '@/lib/game/view'
import { api } from '@/lib/client/api'
import { playStamp } from '@/lib/client/sound'
import { Doc, Stamp, TeamBadge, Timer } from '../ui'

/**
 * The payoff. Everything comes out at once: the word, what was really written,
 * what the Saboteurs did to it, and what it cost.
 *
 * The clue slots flip in one at a time on a stagger, because the joke only
 * lands if the table gets to see each substitution arrive separately.
 */
export function Reveal({ view, onDone }: { view: RoomView; onDone: () => void }) {
  const round = view.round!
  const reveal = round.reveal
  const [advancing, setAdvancing] = useState(false)

  useEffect(() => {
    playStamp()
  }, [])

  if (!reveal) return null

  const outcome = reveal.outcome
  const isHost = view.me?.id === view.hostId
  const gameEnds = endsAfterThisRound(view)

  const next = async () => {
    setAdvancing(true)
    try {
      await api.post(`/api/rooms/${view.code}/advance`, { force: true }, view.code)
      onDone()
    } finally {
      setAdvancing(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="text-center">
        <Stamp tone={outcome?.correct ? 'success' : 'red'} animate className="!text-base">
          {outcome?.forfeited
            ? 'Round forfeited'
            : outcome?.correct
              ? 'Guesser got it'
              : 'Guesser missed'}
        </Stamp>
      </div>

      <Doc title="Declassified" meta={<span>Round {round.roundNumber}</span>}>
        <p className="text-[0.6875rem] uppercase tracking-[0.2em] text-typewriter-soft">
          The word was
        </p>
        <p className="mt-1 font-mono text-4xl font-semibold tracking-tight break-words text-typewriter">
          {reveal.secretWord}
        </p>
      </Doc>

      <Doc title="What was written vs what they saw">
        <ol className="space-y-2.5">
          {reveal.finalClues.map((clue, i) => {
            const tampered = clue.wasErased || clue.wasSwapped || clue.wasMoved
            return (
              <li
                key={clue.slotIndex}
                className="animate-flip-in border px-2.5 py-2"
                style={{
                  animationDelay: `${i * 160}ms`,
                  borderColor: tampered
                    ? 'var(--color-stamp-red)'
                    : 'var(--color-paper-edge)',
                  backgroundColor: tampered ? 'rgba(168,30,18,0.06)' : 'transparent',
                }}
              >
                <div className="flex items-center gap-2">
                  <span className="w-7 shrink-0 text-center font-mono text-xs text-typewriter-soft">
                    {String(clue.displayIndex + 1).padStart(2, '0')}
                  </span>

                  <span className="flex-1 font-mono text-lg tracking-wide">
                    {clue.wasErased ? (
                      <>
                        <span className="text-typewriter line-through opacity-45">
                          {clue.originalText}
                        </span>
                        <span className="ml-2 text-xs uppercase tracking-[0.16em] text-stamp-red">
                          erased
                        </span>
                      </>
                    ) : clue.wasSwapped ? (
                      <>
                        <span className="text-typewriter line-through opacity-45">
                          {clue.originalText}
                        </span>
                        <span className="mx-2 text-typewriter-soft">→</span>
                        <span className="text-stamp-red">{clue.displayedText}</span>
                      </>
                    ) : (
                      <span className="text-typewriter">{clue.originalText}</span>
                    )}
                  </span>

                  {clue.wasMoved && !clue.wasErased && !clue.wasSwapped && (
                    <span className="text-[0.625rem] uppercase tracking-[0.16em] text-stamp-red">
                      moved
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ol>

        <div
          className="mt-4 border-t border-paper-edge pt-3"
          style={{ animationDelay: `${reveal.finalClues.length * 160}ms` }}
        >
          <p className="text-[0.6875rem] uppercase tracking-[0.2em] text-typewriter-soft">
            {round.sabotageTeam === 'red' ? 'Red' : 'Blue'} team
          </p>
          <ul className="mt-1 space-y-0.5">
            {reveal.tamperSummary.map((line, i) => (
              <li key={i} className="font-mono text-sm text-typewriter">
                {line}
              </li>
            ))}
          </ul>
        </div>
      </Doc>

      {reveal.guesses.length > 0 && (
        <Doc title="Guesses">
          <ol className="space-y-1">
            {reveal.guesses.map((g) => (
              <li key={g.attemptNumber} className="flex items-center gap-3">
                <span className="font-mono text-xs text-typewriter-soft">
                  {String(g.attemptNumber).padStart(2, '0')}
                </span>
                <span className="flex-1 font-mono text-base text-typewriter">{g.text}</span>
                <span
                  className="text-xs uppercase tracking-[0.16em]"
                  style={{
                    color: g.correct ? '#2f6b4f' : 'var(--color-stamp-red)',
                  }}
                >
                  {g.correct ? 'Correct' : 'No'}
                </span>
              </li>
            ))}
          </ol>
          {reveal.challenge && (
            <p className="mt-3 border-t border-paper-edge pt-2 text-sm text-typewriter-soft">
              Challenged clue {reveal.challenge.flaggedDisplayIndex + 1} —{' '}
              {reveal.challenge.successful ? 'and was right.' : 'which was honest.'}
            </p>
          )}
        </Doc>
      )}

      {outcome && outcome.awards.length > 0 && (
        <Doc title="Scoring">
          <ul className="space-y-1.5">
            {outcome.awards.map((award, i) => (
              <li key={i} className="flex items-baseline gap-3">
                <TeamBadge team={award.team} />
                <span className="flex-1 text-sm text-typewriter">{award.label}</span>
                <span className="font-mono text-base font-semibold tabular-nums text-typewriter">
                  {award.points > 0 ? `+${award.points}` : award.points}
                </span>
              </li>
            ))}
          </ul>
        </Doc>
      )}

      <ScoreLine view={view} />

      {isHost ? (
        <button className="btn btn-primary w-full" onClick={() => void next()} disabled={advancing}>
          {advancing ? '…' : gameEnds ? 'Final scores' : 'Next round'}
        </button>
      ) : (
        <p className="text-center text-sm text-paper-edge">
          Waiting for {view.players.find((p) => p.id === view.hostId)?.name ?? 'the host'}…
        </p>
      )}

      <Timer deadline={round.phaseDeadline} label="Auto" />
    </div>
  )
}

export function ScoreLine({ view }: { view: RoomView }) {
  return (
    <div className="flex items-stretch gap-2">
      {(['red', 'blue'] as const).map((team) => (
        <div
          key={team}
          className="flex-1 border px-3 py-2.5"
          style={{
            borderColor:
              team === 'red' ? 'var(--color-stamp-red)' : 'var(--color-stamp-blue)',
            backgroundColor:
              team === 'red' ? 'rgba(168,30,18,0.1)' : 'rgba(20,80,126,0.1)',
          }}
        >
          <TeamBadge team={team} />
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-paper">
            {view.scores[team]}
          </p>
        </div>
      ))}
    </div>
  )
}
