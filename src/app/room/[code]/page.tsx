import { RoomClient } from './RoomClient'
import { normalizeRoomCode } from '@/lib/ids'

export const dynamic = 'force-dynamic'

export default async function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>
}) {
  const { code } = await params
  return <RoomClient code={normalizeRoomCode(code)} />
}
