'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { SoloStart } from '@/components/SoloStart'
import { Stamp, TeamBadge } from '@/components/ui'
import { SOLO_PLAYERS } from '@/data/soloPlayers'
import { loadSoloSeats } from '@/lib/client/session'
import { isPanelMessage, tableSummary, type PanelStatus } from '@/lib/client/solo'
import { playStamp, playTick } from '@/lib/client/sound'

/**
 * Four players on one page. Each panel is an iframe holding one player's real
 * game screen, so it lays itself out for the panel's width like a phone would.
 *
 * All four iframes stay mounted at every screen size. On a narrow screen the
 * unselected ones are only made invisible, so switching players keeps whatever
 * was typed.
 */
export function SoloTable({ code }: { code: string }) {
  const frames = useRef<(HTMLIFrameElement | null)[]>([])
  const [seated, setSeated] = useState<boolean | null>(null)
  const [selected, setSelected] = useState(0)
  const [statuses, setStatuses] = useState<(PanelStatus | null)[]>(() =>
    SOLO_PLAYERS.map(() => null),
  )

  useEffect(() => {
    // sessionStorage does not exist on the server, so this waits for the browser.
    setSeated(loadSoloSeats(code) !== null)
  }, [code])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !isPanelMessage(event.data)) return
      const index = frames.current.findIndex((f) => f?.contentWindow === event.source)
      if (index === -1) return

      const { sound, status } = event.data
      if (sound === 'tick') playTick()
      if (sound === 'stamp') playStamp()
      if (status) {
        setStatuses((current) => current.map((s, i) => (i === index ? status : s)))
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  if (seated === null) return null
  if (!seated) return <NoSeats code={code} />

  return (
    <main className="flex h-dvh flex-col">
      <header className="flex items-center gap-3 border-b border-ink-line px-3 py-2">
        <h1 className="flex shrink-0 items-center gap-2">
          <span className="hidden font-display text-sm font-extrabold uppercase tracking-[0.14em] text-paper min-[64rem]:inline">
            Redacted
          </span>
          <span className="font-mono text-xs tracking-[0.18em] text-paper-edge">{code}</span>
        </h1>
        <p className="min-w-0 flex-1 text-sm text-paper" role="status">
          {tableSummary(statuses)}
        </p>
        <Link
          href="/"
          className="shrink-0 text-xs text-paper-edge underline underline-offset-4"
        >
          Leave
        </Link>
      </header>

      <nav
        aria-label="Switch player"
        className="grid grid-cols-4 border-b border-ink-line min-[64rem]:hidden"
      >
        {SOLO_PLAYERS.map((player, i) => {
          const acting = Boolean(statuses[i]?.action)
          return (
            <button
              key={player.name}
              type="button"
              aria-pressed={selected === i}
              aria-label={acting ? `${player.name}, needs to act` : player.name}
              onClick={() => setSelected(i)}
              className="flex min-h-12 flex-col items-center justify-center border-b-2 text-xs text-paper"
              style={{
                borderColor: selected === i ? 'var(--color-paper)' : 'transparent',
                backgroundColor: acting ? 'rgba(217,160,43,0.22)' : undefined,
              }}
            >
              <span>
                {player.avatar} {player.name}
              </span>
              <span
                className={`h-4 max-w-full truncate text-[0.6875rem] ${
                  acting ? 'font-semibold text-amber' : 'text-paper-edge'
                }`}
              >
                {acting ? 'Act now' : statuses[i]?.role}
              </span>
            </button>
          )
        })}
      </nav>

      <div className="grid min-h-0 flex-1 grid-cols-1 min-[64rem]:grid-cols-4 min-[64rem]:gap-2 min-[64rem]:p-2">
        {SOLO_PLAYERS.map((player, i) => {
          const status = statuses[i]
          return (
            <section
              key={player.name}
              aria-label={`${player.name}'s screen`}
              className={`col-start-1 row-start-1 flex min-h-0 min-w-0 flex-col border-2 min-[64rem]:visible min-[64rem]:col-start-auto min-[64rem]:row-start-auto ${
                selected === i ? '' : 'invisible'
              }`}
              style={{
                borderColor: status?.action ? 'var(--color-amber)' : 'var(--color-ink-line)',
              }}
            >
              <PanelHeader player={player} status={status} />
              <div className="relative min-h-0 flex-1 overflow-hidden">
                <iframe
                  ref={(el) => {
                    frames.current[i] = el
                  }}
                  src={`/solo/${code}/seat/${i + 1}`}
                  title={`${player.name}'s game screen`}
                  className="solo-frame"
                />
              </div>
            </section>
          )
        })}
      </div>
    </main>
  )
}

function PanelHeader({
  player,
  status,
}: {
  player: (typeof SOLO_PLAYERS)[number]
  status: PanelStatus | null
}) {
  const acting = Boolean(status?.action)
  const idle = status?.phase === 'finished' ? 'Game over' : 'Waiting'
  return (
    <header
      className="flex items-center gap-2 px-2.5 py-1.5"
      style={{
        backgroundColor: acting ? 'var(--color-amber)' : 'var(--color-ink-raised)',
        color: acting ? 'var(--color-ink)' : 'var(--color-paper)',
      }}
    >
      <span className="text-xl leading-none">{player.avatar}</span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-sm font-bold">
          {player.name}
          {status && <span className="font-semibold"> · {status.role}</span>}
        </span>
        <span className="block truncate text-xs">
          {status ? (status.action ?? idle) : 'Opening…'}
        </span>
      </span>
      {status?.team && <TeamBadge team={status.team} />}
    </header>
  )
}

function NoSeats({ code }: { code: string }) {
  return (
    <main className="page-column space-y-5">
      <Stamp tone="red">No seats here</Stamp>
      <p className="text-sm leading-relaxed text-paper-edge">
        This tab does not hold the four seats for room {code}. They stay in the tab that
        opened them, and they are gone once that tab is closed. You can start again with four
        new players.
      </p>
      <SoloStart />
      <Link href="/" className="btn w-full">
        Home
      </Link>
    </main>
  )
}
