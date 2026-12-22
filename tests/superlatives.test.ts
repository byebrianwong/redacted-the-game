import { describe, expect, it } from 'vitest'
import { computeSuperlatives, type RoundHistory } from '@/lib/game/superlatives'
import type { Player, Round, RoundOutcome, TamperActionType } from '@/lib/game/types'

function player(id: string, name: string): Player {
  return {
    id,
    roomId: 'room',
    name,
    avatar: '🕵️',
    team: 'red',
    isHost: false,
    connected: true,
    lastSeen: 0,
    joinedAt: 0,
  }
}

const players = [
  player('p1', 'Ana'),
  player('p2', 'Ben'),
  player('p3', 'Cara'),
  player('p4', 'Dan'),
]

function history({
  clueGiverId = 'p1',
  guesserId = 'p2',
  leadSaboteurId = 'p3',
  correct = true,
  winningAttempt = 1 as number | null,
  actionTypes = ['swap'] as TamperActionType[],
  challenge = null as { successful: boolean } | null,
  forfeited = false,
  skipped = undefined as boolean | undefined,
}): RoundHistory {
  const outcome: RoundOutcome = {
    guessingTeam: 'red',
    sabotageTeam: 'blue',
    correct,
    winningAttempt: correct ? winningAttempt : null,
    forfeited,
    skipped,
    awards: [],
    delta: { red: 0, blue: 0 },
  }
  return {
    round: {
      id: 'r',
      roomId: 'room',
      roundNumber: 1,
      guessingTeam: 'red',
      clueGiverId,
      guesserId,
      leadSaboteurId,
      secretWord: 'volcano',
      slotCount: 3,
      phase: 'reveal',
      phaseDeadline: 0,
      isTiebreak: false,
      cluesSubmitted: true,
      sabotageSubmitted: true,
      outcome,
      createdAt: 0,
    } as Round,
    actions: actionTypes.map((type, i) => ({
      id: `a${i}`,
      roundId: 'r',
      type,
      payload: null,
      createdAt: 0,
    })),
    challenge: challenge
      ? {
          id: 'c',
          roundId: 'r',
          flaggedSlotIndex: 0,
          successful: challenge.successful,
          revealedOrder: null,
          revealedOriginal: null,
          createdAt: 0,
        }
      : null,
  }
}

describe('computeSuperlatives', () => {
  it('names the most paranoid guesser from failed challenges', () => {
    const awards = computeSuperlatives(
      [
        history({ guesserId: 'p2', challenge: { successful: false } }),
        history({ guesserId: 'p2', challenge: { successful: false } }),
        history({ guesserId: 'p4', challenge: { successful: false } }),
      ],
      players,
    )
    const paranoid = awards.find((a) => a.title === 'Most paranoid guesser')
    expect(paranoid?.playerName).toBe('Ben')
    expect(paranoid?.detail).toBe('Challenged 2 honest clues')
  })

  it('pluralises a single occurrence correctly', () => {
    const awards = computeSuperlatives(
      [history({ guesserId: 'p2', challenge: { successful: false } })],
      players,
    )
    expect(awards.find((a) => a.title === 'Most paranoid guesser')?.detail).toBe(
      'Challenged 1 honest clue',
    )
  })

  it('credits a saboteur who passed and still won', () => {
    const awards = computeSuperlatives(
      [history({ leadSaboteurId: 'p3', correct: false, actionTypes: ['pass'] })],
      players,
    )
    expect(awards.find((a) => a.title === 'Won on nerve alone')?.playerName).toBe('Cara')
  })

  it('does not credit nerve when the round was forfeited', () => {
    const awards = computeSuperlatives(
      [
        history({
          leadSaboteurId: 'p3',
          correct: false,
          actionTypes: [],
          forfeited: true,
        }),
      ],
      players,
    )
    expect(awards.find((a) => a.title === 'Won on nerve alone')).toBeUndefined()
  })

  it('awards nothing for a category that never happened', () => {
    const awards = computeSuperlatives([history({})], players)
    expect(awards.find((a) => a.title === 'Most paranoid guesser')).toBeUndefined()
    expect(awards.find((a) => a.title === 'Sharpest eye')).toBeUndefined()
  })

  it('ignores rounds that have no outcome', () => {
    const unfinished = history({ guesserId: 'p2', challenge: { successful: false } })
    unfinished.round.outcome = null
    expect(computeSuperlatives([unfinished], players)).toEqual([])
  })

  it('gives nobody an award for a round the host skipped', () => {
    // Skipped late in the round, after a tamper and a failed challenge.
    const skipped = history({
      correct: false,
      forfeited: true,
      skipped: true,
      actionTypes: ['swap', 'erase'],
      challenge: { successful: false },
    })
    expect(computeSuperlatives([skipped, skipped, skipped], players)).toEqual([])
  })

  it('still credits the saboteur for a real forfeit', () => {
    const forfeit = history({
      leadSaboteurId: 'p3',
      correct: false,
      forfeited: true,
      actionTypes: [],
    })
    expect(computeSuperlatives([forfeit], players).map((a) => [a.title, a.playerName])).toEqual([
      ['Most ruthless saboteur', 'Cara'],
    ])
  })

  it('gives each player at most one award so the table shares the spotlight', () => {
    const rounds = [
      history({ guesserId: 'p2', challenge: { successful: false } }),
      history({ guesserId: 'p2', winningAttempt: 1 }),
      history({ guesserId: 'p2', challenge: { successful: true } }),
    ]
    const awards = computeSuperlatives(rounds, players)
    const ids = awards.map((a) => a.playerId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('returns nothing at all for a game with no history', () => {
    expect(computeSuperlatives([], players)).toEqual([])
  })
})
