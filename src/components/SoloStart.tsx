'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ApiError } from '@/lib/client/api'
import { openSoloTable } from '@/lib/client/solo'
import { primeAudio } from '@/lib/client/sound'
import { ErrorNote } from './ui'

/** One click: make a Practice room, seat four players, show all four screens. */
export function SoloStart() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const start = async () => {
    primeAudio()
    setBusy(true)
    setError(null)
    try {
      router.push(`/solo/${await openSoloTable()}`)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not seat four players.')
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <button className="btn w-full" onClick={() => void start()} disabled={busy}>
        {busy ? 'Seating four players…' : 'Play all four seats'}
      </button>
      <ErrorNote>{error}</ErrorNote>
    </div>
  )
}
