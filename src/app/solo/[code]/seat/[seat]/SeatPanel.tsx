'use client'

import { useCallback, useEffect, useState } from 'react'
import { RoomClient } from '@/app/room/[code]/RoomClient'
import { loadSoloSeats, pinSeat } from '@/lib/client/session'
import { handOffSounds } from '@/lib/client/sound'
import { panelStatus, sendToTable } from '@/lib/client/solo'
import type { RoomView } from '@/lib/game/view'

/**
 * One player's screen on the four-player page. It runs inside an iframe and
 * shows the normal `RoomClient`, so it is the same screen a phone would show.
 *
 * The seat is pinned before `RoomClient` is rendered. `RoomClient` starts making
 * requests as soon as it mounts, and a request without a token would be answered
 * as whichever player joined last.
 */
export function SeatPanel({ code, index }: { code: string; index: number }) {
  const [seat, setSeat] = useState<'loading' | 'pinned' | 'missing'>('loading')

  useEffect(() => {
    const mine = loadSoloSeats(code)?.[index]
    if (!mine) {
      setSeat('missing')
      return
    }
    pinSeat(mine)
    // Only the first panel's sounds are played. The others would be duplicates.
    handOffSounds((sound) => {
      if (index === 0) sendToTable({ sound })
    })
    setSeat('pinned')
    return () => {
      pinSeat(null)
      handOffSounds(null)
    }
  }, [code, index])

  const report = useCallback((view: RoomView) => {
    sendToTable({ status: panelStatus(view) })
  }, [])

  // A link such as "New game" should leave the four-player page. Without this,
  // the home page would open inside one panel.
  const leaveWholePage = (event: React.MouseEvent) => {
    const link = (event.target as Element).closest('a')
    if (!link) return
    event.preventDefault()
    event.stopPropagation()
    ;(window.top ?? window).location.assign(link.href)
  }

  if (seat !== 'pinned') {
    return (
      <main className="page-column">
        <p className="text-sm text-paper-edge">
          {seat === 'loading'
            ? 'Opening the file…'
            : 'This tab does not hold this seat. Open the four-player page from the home screen.'}
        </p>
      </main>
    )
  }

  return (
    <div onClickCapture={leaveWholePage}>
      <RoomClient code={code} onView={report} />
    </div>
  )
}
