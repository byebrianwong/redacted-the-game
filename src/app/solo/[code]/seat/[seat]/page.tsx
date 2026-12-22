import { notFound } from 'next/navigation'
import { SOLO_PLAYERS } from '@/data/soloPlayers'
import { normalizeRoomCode } from '@/lib/ids'
import { SeatPanel } from './SeatPanel'

/** One panel of the four-player page. `seat` is 1 to 4. */
export default async function SeatPage({
  params,
}: {
  params: Promise<{ code: string; seat: string }>
}) {
  const { code, seat } = await params
  const index = SOLO_PLAYERS.findIndex((_, i) => String(i + 1) === seat)
  if (index === -1) notFound()

  return <SeatPanel code={normalizeRoomCode(code)} index={index} />
}
