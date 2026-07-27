'use client'

import { useEffect, useState } from 'react'

/**
 * Seconds left until `deadline` (epoch ms).
 *
 * Purely cosmetic. The server owns the real clock and re-checks the deadline on
 * every request, so a client with a skewed system time gets a wrong-looking
 * countdown and nothing worse.
 */
export function useCountdown(deadline: number | undefined): {
  seconds: number
  total: number
  urgent: boolean
} {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!deadline) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [deadline])

  if (!deadline) return { seconds: 0, total: 0, urgent: false }

  const remaining = Math.max(0, deadline - now)
  const seconds = Math.ceil(remaining / 1000)
  return { seconds, total: remaining, urgent: seconds <= 10 && seconds > 0 }
}
