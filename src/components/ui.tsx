'use client'

import { useEffect, useRef } from 'react'
import type { Team } from '@/lib/game/types'
import type { PublicPlayer } from '@/lib/game/view'
import { useCountdown } from '@/lib/client/useCountdown'
import { playTick } from '@/lib/client/sound'

/** Rubber-stamped label. The workhorse of the whole visual language. */
export function Stamp({
  children,
  tone = 'red',
  className = '',
  animate = false,
}: {
  children: React.ReactNode
  /**
   * `ink` is near-black, so use it only on paper-coloured documents. On the
   * dark background use `paper` for a neutral stamp, or `red`, `blue` or
   * `success`.
   */
  tone?: 'red' | 'blue' | 'ink' | 'paper' | 'success'
  className?: string
  animate?: boolean
}) {
  const toneClass =
    tone === 'blue'
      ? 'stamp-blue'
      : tone === 'ink'
        ? 'stamp-ink'
        : tone === 'success'
          ? 'stamp-success'
          : tone === 'paper'
            ? 'stamp-paper'
            : 'stamp-red'
  return (
    <span className={`stamp ${toneClass} ${animate ? 'animate-stamp' : ''} ${className}`}>
      {children}
    </span>
  )
}

export function Doc({
  title,
  meta,
  children,
  className = '',
}: {
  title?: string
  meta?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={`doc ${className}`}>
      {(title || meta) && (
        <header className="doc-header">
          <span>{title}</span>
          {meta}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  )
}

export function TeamBadge({ team, className = '' }: { team: Team; className?: string }) {
  const isRed = team === 'red'
  return (
    <span
      className={`inline-block px-2 py-0.5 text-[0.6875rem] font-semibold uppercase tracking-[0.18em] ${className}`}
      style={{
        backgroundColor: isRed ? 'var(--color-stamp-red)' : 'var(--color-stamp-blue)',
        color: 'var(--color-paper-bright)',
      }}
    >
      {isRed ? 'Red' : 'Blue'}
    </span>
  )
}

/**
 * Draining timer bar. Purely a rendering of the server's deadline — the server
 * re-checks it independently, so a client that pauses or lies gains nothing.
 */
export function Timer({ deadline, label }: { deadline: number; label?: string }) {
  const { seconds, total, urgent } = useCountdown(deadline)
  const lastTick = useRef<number | null>(null)

  // Remember how much time was left the first time we saw this deadline, so
  // the bar drains from full. A player who joins mid-phase gets a bar that
  // starts full and empties on time, which reads better than a stub.
  const span = useRef<{ deadline: number; ms: number } | null>(null)
  if (span.current?.deadline !== deadline) {
    span.current = { deadline, ms: Math.max(total, 1) }
  }

  useEffect(() => {
    if (!urgent) {
      lastTick.current = null
      return
    }
    if (lastTick.current !== seconds) {
      lastTick.current = seconds
      playTick()
    }
  }, [urgent, seconds])

  const pct = Math.max(0, Math.min(100, (total / span.current.ms) * 100))

  return (
    <div className="flex items-center gap-3">
      {label && (
        <span className="text-[0.625rem] uppercase tracking-[0.2em] text-paper-edge">
          {label}
        </span>
      )}
      <div
        className="h-[3px] flex-1 overflow-hidden"
        style={{ backgroundColor: 'var(--color-ink-line)' }}
      >
        <div
          className="h-full transition-[width] duration-300 ease-linear"
          style={{
            width: `${pct}%`,
            backgroundColor: urgent ? 'var(--color-red-text)' : 'var(--color-amber)',
          }}
        />
      </div>
      <span
        className={`w-10 text-right font-mono text-lg font-semibold tabular-nums ${
          urgent ? 'animate-warn' : ''
        }`}
        style={{ color: urgent ? 'var(--color-red-text)' : 'var(--color-amber)' }}
      >
        {seconds}
      </span>
    </div>
  )
}

/** Leads every phase screen: who you are and what you are meant to do. */
export function RoleHeader({
  role,
  instruction,
  tone = 'red',
}: {
  role: string
  instruction: string
  tone?: 'red' | 'blue' | 'ink'
}) {
  return (
    <div className="mb-5">
      <Stamp tone={tone}>{role}</Stamp>
      <p className="mt-3 text-[0.9375rem] leading-relaxed text-paper">{instruction}</p>
    </div>
  )
}

export function PlayerChip({
  player,
  note,
  highlight = false,
}: {
  player: PublicPlayer
  note?: string
  highlight?: boolean
}) {
  // Fade the player, but not the "Lost" label, which has to stay readable.
  const faded = player.connected ? '' : 'opacity-45'
  return (
    <div
      className="flex items-center gap-2.5 border px-2.5 py-2"
      style={{
        borderColor: highlight ? 'var(--color-amber)' : 'var(--color-ink-line)',
        backgroundColor: highlight ? 'rgba(217,160,43,0.08)' : 'var(--color-ink-raised)',
      }}
    >
      <span className={`text-xl leading-none ${faded}`}>{player.avatar}</span>
      <span className={`min-w-0 flex-1 ${faded}`}>
        <span className="block truncate text-sm text-paper">{player.name}</span>
        {note && (
          <span className="block text-[0.625rem] uppercase tracking-[0.16em] text-paper-edge">
            {note}
          </span>
        )}
      </span>
      {!player.connected && (
        <span className="text-[0.625rem] uppercase tracking-[0.14em] text-red-text">
          Lost
        </span>
      )}
    </div>
  )
}

/** Themed holding screen for players with nothing to do this phase. */
export function WaitingRoom({
  title,
  body,
  deadline,
}: {
  title: string
  body: string
  deadline?: number
}) {
  return (
    <div className="space-y-5">
      <Stamp tone="paper">Standby</Stamp>
      <div
        className="relative overflow-hidden border p-6"
        style={{ borderColor: 'var(--color-ink-line)', backgroundColor: 'var(--color-ink-raised)' }}
      >
        <div
          className="animate-sweep absolute inset-y-0 w-1/3"
          style={{
            background:
              'linear-gradient(90deg, transparent, rgba(217,160,43,0.14), transparent)',
          }}
        />
        <h2 className="relative font-display text-xl font-bold uppercase tracking-[0.1em] text-paper">
          {title}
        </h2>
        <p className="relative mt-2 text-sm leading-relaxed text-paper-edge">{body}</p>
      </div>
      {deadline && <Timer deadline={deadline} label="Time" />}
    </div>
  )
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  if (!children) return null
  return (
    <p
      className="border-l-2 py-1 pl-3 text-sm"
      style={{ borderColor: 'var(--color-stamp-red)', color: '#e88b80' }}
      role="alert"
    >
      {children}
    </p>
  )
}
