import type { Metadata } from 'next'
import { normalizeRoomCode } from '@/lib/ids'
import { SoloTable } from './SoloTable'

export const metadata: Metadata = { title: 'REDACTED — four seats' }

export default async function SoloPage({
  params,
}: {
  params: Promise<{ code: string }>
}) {
  const { code } = await params
  return <SoloTable code={normalizeRoomCode(code)} />
}
