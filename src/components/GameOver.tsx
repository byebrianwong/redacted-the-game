'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import type { RoomView } from '@/lib/game/view'
import { playStamp } from '@/lib/client/sound'
import { Doc, Stamp, TeamBadge } from './ui'
import { ScoreLine } from './phases/Reveal'

export function GameOver({ view }: { view: RoomView }) {
  useEffect(() => {
    playStamp()
  }, [])

  const winner =
    view.scores.red === view.scores.blue
      ? null
      : view.scores.red > view.scores.blue
        ? 'red'
        : 'blue'

  return (
    <div className="space-y-6">
      <div className="text-center">
        <Stamp tone={winner === 'blue' ? 'blue' : 'red'} animate className="!text-lg">
          Case closed
        </Stamp>
      </div>

      {winner && (
        <div className="text-center">
          <TeamBadge team={winner} className="!text-sm !px-3 !py-1" />
          <p className="mt-2 font-display text-2xl font-extrabold uppercase tracking-[0.08em] text-paper">
            wins
          </p>
        </div>
      )}

      <ScoreLine view={view} />

      {view.superlatives && view.superlatives.length > 0 && (
        <Doc title="Personnel file">
          <ul className="space-y-3">
            {view.superlatives.map((s) => (
              <li key={s.playerId} className="flex items-start gap-3">
                <span className="text-2xl leading-none">{s.avatar}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.625rem] uppercase tracking-[0.18em] text-typewriter-soft">
                    {s.title}
                  </span>
                  <span className="block font-display text-base font-bold text-typewriter">
                    {s.playerName}
                  </span>
                  <span className="block font-mono text-xs text-typewriter-soft">
                    {s.detail}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Doc>
      )}

      <Doc title="Final roster">
        <ul className="space-y-1.5">
          {view.players.map((p) => (
            <li key={p.id} className="flex items-center gap-2.5">
              <span className="text-lg leading-none">{p.avatar}</span>
              <span className="flex-1 text-sm text-typewriter">{p.name}</span>
              {p.team && <TeamBadge team={p.team} />}
            </li>
          ))}
        </ul>
      </Doc>

      <Link href="/" className="btn btn-primary w-full">
        New game
      </Link>
    </div>
  )
}
