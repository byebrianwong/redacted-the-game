import { describe, expect, it } from 'vitest'
import { assignRoles, canStartGame, pickSlotCount, teamRoster } from '@/lib/game/rotation'
import { STANDARD_CONFIG, CHILL_CONFIG } from '@/config/gameConfig'
import type { Player, Team } from '@/lib/game/types'

function player(id: string, team: Team | null, joinedAt: number): Player {
  return {
    id,
    roomId: 'room',
    name: id,
    avatar: '🕵️',
    team,
    isHost: false,
    connected: true,
    lastSeen: 0,
    joinedAt,
  }
}

const red = [player('r1', 'red', 1), player('r2', 'red', 2), player('r3', 'red', 3)]
const blue = [player('b1', 'blue', 4), player('b2', 'blue', 5)]

describe('teamRoster', () => {
  it('orders by join time so rotation is deterministic', () => {
    const shuffled = [red[2], red[0], red[1]]
    expect(teamRoster(shuffled, 'red').map((p) => p.id)).toEqual(['r1', 'r2', 'r3'])
  })
})

describe('assignRoles', () => {
  it('advances both roles by one seat each turn', () => {
    const turns = [0, 1, 2].map((guessTurn) =>
      assignRoles({ guessers: red, saboteurs: blue, guessTurn, sabotageTurn: 0 }),
    )
    expect(turns.map((t) => t.clueGiverId)).toEqual(['r1', 'r2', 'r3'])
    expect(turns.map((t) => t.guesserId)).toEqual(['r2', 'r3', 'r1'])
  })

  it('gives everyone a turn at Clue-giver over a full cycle', () => {
    const givers = new Set(
      [0, 1, 2].map(
        (t) =>
          assignRoles({ guessers: red, saboteurs: blue, guessTurn: t, sabotageTurn: 0 })
            .clueGiverId,
      ),
    )
    expect(givers).toEqual(new Set(['r1', 'r2', 'r3']))
  })

  it('never makes one player both Clue-giver and Guesser on a real team', () => {
    for (let t = 0; t < 6; t++) {
      const roles = assignRoles({
        guessers: red,
        saboteurs: blue,
        guessTurn: t,
        sabotageTurn: t,
      })
      expect(roles.clueGiverId).not.toBe(roles.guesserId)
    }
  })

  it('rotates the Lead Saboteur independently', () => {
    const leads = [0, 1, 2].map(
      (sabotageTurn) =>
        assignRoles({ guessers: red, saboteurs: blue, guessTurn: 0, sabotageTurn })
          .leadSaboteurId,
    )
    expect(leads).toEqual(['b1', 'b2', 'b1'])
  })

  it('falls back to one player doing both jobs on a team of one', () => {
    const roles = assignRoles({
      guessers: [red[0]],
      saboteurs: blue,
      guessTurn: 0,
      sabotageTurn: 0,
    })
    expect(roles.clueGiverId).toBe('r1')
    expect(roles.guesserId).toBe('r1')
  })

  it('throws rather than dealing an unplayable round', () => {
    expect(() =>
      assignRoles({ guessers: [], saboteurs: blue, guessTurn: 0, sabotageTurn: 0 }),
    ).toThrow()
  })
})

describe('pickSlotCount', () => {
  it('honours the configured weights across the distribution', () => {
    // Standard is 3/4/5 at 25/50/25. Walk the cumulative ranges.
    expect(pickSlotCount(STANDARD_CONFIG, () => 0.0)).toBe(3)
    expect(pickSlotCount(STANDARD_CONFIG, () => 0.2)).toBe(3)
    expect(pickSlotCount(STANDARD_CONFIG, () => 0.4)).toBe(4)
    expect(pickSlotCount(STANDARD_CONFIG, () => 0.7)).toBe(4)
    expect(pickSlotCount(STANDARD_CONFIG, () => 0.9)).toBe(5)
  })

  it('only ever returns a slot count the config declares', () => {
    const allowed = new Set([3, 4, 5])
    for (let i = 0; i < 200; i++) {
      expect(allowed.has(pickSlotCount(STANDARD_CONFIG, Math.random))).toBe(true)
    }
  })

  it('follows a preset that shifts the distribution', () => {
    const allowed = new Set([4, 5, 6])
    for (let i = 0; i < 200; i++) {
      expect(allowed.has(pickSlotCount(CHILL_CONFIG, Math.random))).toBe(true)
    }
  })
})

describe('canStartGame', () => {
  const four = [red[0], red[1], blue[0], blue[1]]

  it('accepts a balanced 2v2', () => {
    expect(canStartGame(four).ok).toBe(true)
  })

  it('rejects fewer than four players', () => {
    expect(canStartGame(four.slice(0, 3)).ok).toBe(false)
  })

  it('rejects a team with only one player', () => {
    expect(canStartGame([red[0], red[1], red[2], blue[0]]).ok).toBe(false)
  })

  it('rejects teams more than one apart', () => {
    const lopsided = [
      ...red,
      player('r4', 'red', 6),
      player('b1', 'blue', 7),
      player('b2', 'blue', 8),
    ]
    expect(canStartGame(lopsided).ok).toBe(false)
  })

  it('ignores disconnected players when counting', () => {
    const withGhost = [...four, { ...player('r9', 'red', 9), connected: false }]
    expect(canStartGame(withGhost).ok).toBe(true)
  })
})
