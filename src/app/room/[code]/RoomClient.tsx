'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import type { RoomView } from '@/lib/game/view'
import { useRoom } from '@/lib/client/useRoom'
import { JoinPanel } from '@/components/JoinPanel'
import { Lobby } from '@/components/Lobby'
import { GameOver } from '@/components/GameOver'
import { HostControls } from '@/components/HostControls'
import { Deal } from '@/components/phases/Deal'
import { Clues } from '@/components/phases/Clues'
import { Sabotage } from '@/components/phases/Sabotage'
import { Guess } from '@/components/phases/Guess'
import { Reveal } from '@/components/phases/Reveal'
import { ErrorNote, Stamp, TeamBadge } from '@/components/ui'

/**
 * Routes the current (phase, role) pair to a screen. Every phase component is
 * handed the same `RoomView`, which the server already shaped for this specific
 * player — the components never decide what to hide, only how to show what they
 * were given.
 *
 * `onView` is optional. The four-player page passes it to learn each player's
 * role and whether they need to act.
 */
export function RoomClient({
  code,
  onView,
}: {
  code: string
  onView?: (view: RoomView) => void
}) {
  const { view, error, needsSeat, missing, refresh } = useRoom(code)

  useEffect(() => {
    if (view) onView?.(view)
  }, [view, onView])

  if (missing) {
    return (
      <Shell>
        <div className="space-y-4 text-center">
          <Stamp tone="red">No such room</Stamp>
          <p className="text-sm text-paper-edge">
            Room {code} does not exist, or it has been cleared away.
          </p>
          <Link href="/" className="btn btn-primary w-full">
            Start over
          </Link>
        </div>
      </Shell>
    )
  }

  if (needsSeat) {
    return (
      <Shell>
        <header className="mb-6">
          <h1 className="font-display text-3xl font-extrabold uppercase tracking-[-0.01em] text-paper">
            Room {code}
          </h1>
          <p className="mt-2 text-sm text-paper-edge">Pick a name and take a seat.</p>
        </header>
        <JoinPanel fixedCode={code} />
      </Shell>
    )
  }

  if (!view) {
    return (
      <Shell>
        <p className="text-sm text-paper-edge">Opening the file…</p>
        <ErrorNote>{error}</ErrorNote>
      </Shell>
    )
  }

  const round = view.round

  return (
    <Shell>
      <TopBar view={view} />

      {error && (
        <div className="mb-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      {view.status === 'lobby' && <Lobby view={view} onChange={refresh} />}

      {view.status === 'finished' && <GameOver view={view} />}

      {view.status === 'playing' && round && (
        <>
          {round.phase === 'deal' && <Deal view={view} />}
          {round.phase === 'clues' && <Clues view={view} onDone={refresh} />}
          {round.phase === 'sabotage' && <Sabotage view={view} onDone={refresh} />}
          {round.phase === 'guess' && <Guess view={view} onDone={refresh} />}
          {(round.phase === 'reveal' || round.phase === 'game_over') && (
            <Reveal view={view} onDone={refresh} />
          )}
          <HostControls view={view} onChange={refresh} />
        </>
      )}
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="page-column">{children}</main>
}

function TopBar({ view }: { view: ReturnType<typeof useRoom>['view'] }) {
  if (!view) return null
  const round = view.round

  return (
    <div className="mb-6 flex items-center justify-between gap-3 border-b border-ink-line pb-3">
      <div className="flex items-center gap-2">
        <span className="font-display text-sm font-extrabold uppercase tracking-[0.14em] text-paper">
          Redacted
        </span>
        <span className="font-mono text-xs tracking-[0.18em] text-paper-edge">
          {view.code}
        </span>
      </div>

      <div className="flex items-center gap-2.5">
        {view.status === 'playing' && round && (
          <span className="font-mono text-xs text-paper-edge">
            R{round.roundNumber}/{view.totalRounds}
            {round.isTiebreak && ' · SD'}
          </span>
        )}
        <span className="flex items-center gap-1 font-mono text-xs tabular-nums">
          <TeamBadge team="red" className="!px-1.5 !py-0" />
          <span className="text-paper">{view.scores.red}</span>
          <TeamBadge team="blue" className="!px-1.5 !py-0" />
          <span className="text-paper">{view.scores.blue}</span>
        </span>
      </div>
    </div>
  )
}
