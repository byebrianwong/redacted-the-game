/**
 * Role rotation and per-round randomisation.
 *
 * Rotation is derived from counters on the room (how many times each team has
 * guessed / sabotaged) rather than stored per round, so it stays correct even
 * if a round is skipped after a disconnect.
 */

import type { GameConfig } from '@/config/gameConfig'
import type { Player, Team } from './types'

/** Stable ordering so rotation is deterministic across servers. */
export function teamRoster(players: readonly Player[], team: Team): Player[] {
  return players
    .filter((p) => p.team === team)
    .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id))
}

export interface RoundRoles {
  clueGiverId: string
  guesserId: string
  leadSaboteurId: string
}

/**
 * Pick this round's roles.
 *
 * `guessTurn` is how many times this team has already been the Guessing Team.
 * Advancing the Clue-giver and Guesser together by one seat each turn means a
 * team of N cycles every player through both roles across its turns — and with
 * the default `roundsMultiplier` of 2, everyone clue-gives roughly twice.
 */
export function assignRoles({
  guessers,
  saboteurs,
  guessTurn,
  sabotageTurn,
}: {
  guessers: readonly Player[]
  saboteurs: readonly Player[]
  guessTurn: number
  sabotageTurn: number
}): RoundRoles {
  if (guessers.length === 0 || saboteurs.length === 0) {
    throw new Error('Both teams need at least one player')
  }

  const n = guessers.length
  const clueGiver = guessers[guessTurn % n]
  // With a single-player team, one person does both jobs. The UI handles it.
  const guesser = n === 1 ? guessers[0] : guessers[(guessTurn + 1) % n]

  return {
    clueGiverId: clueGiver.id,
    guesserId: guesser.id,
    leadSaboteurId: saboteurs[sabotageTurn % saboteurs.length].id,
  }
}

/** Weighted pick of how many clue slots this round deals. */
export function pickSlotCount(config: GameConfig, random: () => number): number {
  const entries = Object.entries(config.slotWeights)
    .map(([count, weight]) => ({ count: Number(count), weight }))
    .filter((e) => e.weight > 0)
    .sort((a, b) => a.count - b.count)

  if (entries.length === 0) return 4

  const total = entries.reduce((sum, e) => sum + e.weight, 0)
  let roll = random() * total

  for (const entry of entries) {
    roll -= entry.weight
    if (roll <= 0) return entry.count
  }
  return entries[entries.length - 1].count
}

/** Auto-balance players into two teams. */
export function autoBalance(players: readonly Player[]): Record<string, Team> {
  const ordered = [...players].sort(
    (a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id),
  )
  const assignment: Record<string, Team> = {}
  ordered.forEach((player, i) => {
    assignment[player.id] = i % 2 === 0 ? 'red' : 'blue'
  })
  return assignment
}

/** Both teams need enough bodies for the roles the round will hand out. */
export function canStartGame(players: readonly Player[]): {
  ok: boolean
  message?: string
} {
  const connected = players.filter((p) => p.connected)
  if (connected.length < 4) {
    return { ok: false, message: 'You need at least 4 players.' }
  }
  if (connected.length > 10) {
    return { ok: false, message: 'Ten players max.' }
  }
  const red = connected.filter((p) => p.team === 'red').length
  const blue = connected.filter((p) => p.team === 'blue').length
  if (red < 2 || blue < 2) {
    return { ok: false, message: 'Each team needs at least 2 players.' }
  }
  if (Math.abs(red - blue) > 1) {
    return { ok: false, message: 'Teams must be within one player of each other.' }
  }
  return { ok: true }
}
