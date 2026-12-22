'use client'

/**
 * Support for `/solo/CODE`, where one person plays four seats in one tab.
 *
 * The page shows four iframes. Each iframe is one player's real game screen,
 * with its own seat token. This file creates the four seats, and defines the
 * messages an iframe sends up to the page.
 */

import { SOLO_PLAYERS } from '@/data/soloPlayers'
import type { Role, Team } from '@/lib/game/types'
import type { RoomView } from '@/lib/game/view'
import { api } from './api'
import { saveSoloSeats, type Seat } from './session'
import type { Sound } from './sound'

interface Joined {
  code: string
  playerId: string
  token: string
}

/** Create a Practice room, seat all four players, and return the room code. */
export async function openSoloTable(): Promise<string> {
  const [host, ...others] = SOLO_PLAYERS
  const created = await api.post<Joined>('/api/rooms', { ...host, preset: 'practice' })
  const seats: Seat[] = [{ ...created, name: host.name }]

  // One at a time. The server picks each player's team from who is already in
  // the room, so joins sent together could all land on the same team.
  for (const player of others) {
    const joined = await api.post<Joined>('/api/rooms/join', {
      code: created.code,
      ...player,
    })
    seats.push({ ...joined, name: player.name })
  }

  saveSoloSeats(created.code, seats)
  return created.code
}

/**
 * What the page needs to label one panel. It carries no clues and no secret
 * word, so the page never holds more than each player's public details.
 */
export interface PanelStatus {
  team: Team | null
  role: string
  /** What this player has to do now, or null if they are waiting. */
  action: string | null
  phase: 'lobby' | 'finished' | NonNullable<RoomView['round']>['phase']
}

const ROLE_LABELS: Record<Role, string> = {
  clue_giver: 'Clue-giver',
  guesser: 'Guesser',
  spectating_teammate: 'Backup',
  lead_saboteur: 'Lead Saboteur',
  saboteur: 'Saboteur',
  unassigned: 'No role',
}

export function panelStatus(view: RoomView): PanelStatus {
  const { round, status } = view
  const isHost = view.me?.id === view.hostId
  const playing = status === 'playing' && round !== null

  return {
    team: view.me?.team ?? null,
    role: playing ? ROLE_LABELS[round.role] : isHost ? 'Host' : 'Player',
    action: actionFor(view, isHost),
    phase: playing ? round.phase : status === 'finished' ? 'finished' : 'lobby',
  }
}

function actionFor(view: RoomView, isHost: boolean) {
  const { status, round, roundNumber, totalRounds, scores } = view
  if (status === 'lobby') return isHost ? 'Start the game' : null
  if (status !== 'playing' || !round) return null

  switch (round.phase) {
    case 'clues':
      return round.role === 'clue_giver' && !round.cluesSubmitted ? 'Write the clues' : null
    case 'sabotage':
      return round.role === 'lead_saboteur' && !round.sabotageSubmitted
        ? 'Tamper or pass'
        : null
    case 'guess':
      return round.role === 'guesser' ? 'Make a guess' : null
    case 'reveal':
      if (!isHost) return null
      // Level scores after the last round lead to another round, not the end.
      return roundNumber >= totalRounds && scores.red !== scores.blue
        ? 'Show final scores'
        : 'Start next round'
    default:
      return null
  }
}

/** One line for the top of the page: whose move it is, or why nobody has one. */
export function tableSummary(statuses: readonly (PanelStatus | null)[]): string {
  const moves = statuses.flatMap((status, i) =>
    status?.action ? [`${SOLO_PLAYERS[i].name}: ${status.action}`] : [],
  )
  if (moves.length) return moves.join(' · ')

  const phase = statuses.find((status) => status)?.phase
  if (!phase) return 'Opening four screens…'
  if (phase === 'deal') return 'Nobody has to act. Clue writing starts when the timer ends.'
  if (phase === 'finished') return 'The game is over.'
  return 'One moment…'
}

/* --- messages from a panel to the page ------------------------------------ */

const MESSAGE_TYPE = 'redacted.solo'

export type PanelMessage =
  | { type: typeof MESSAGE_TYPE; status: PanelStatus; sound?: undefined }
  | { type: typeof MESSAGE_TYPE; sound: Sound; status?: undefined }

export function sendToTable(message: { status: PanelStatus } | { sound: Sound }): void {
  window.parent.postMessage({ type: MESSAGE_TYPE, ...message }, window.location.origin)
}

/** Browser extensions and dev tools also post messages. Ignore those. */
export function isPanelMessage(data: unknown): data is PanelMessage {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { type?: unknown }).type === MESSAGE_TYPE
  )
}
