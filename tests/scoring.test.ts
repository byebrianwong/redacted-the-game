import { describe, expect, it } from 'vitest'
import { scoreRound, totalRoundsFor } from '@/lib/game/scoring'
import { CHILL_CONFIG, STANDARD_CONFIG } from '@/config/gameConfig'
import type { TamperActionType } from '@/lib/game/types'

const base = {
  config: STANDARD_CONFIG,
  guessingTeam: 'red' as const,
  challenge: null,
  actionTypes: ['swap'] as TamperActionType[],
}

const correctOn = (attemptNumber: number) => [{ correct: true, attemptNumber }]
const missed = [
  { correct: false, attemptNumber: 1 },
  { correct: false, attemptNumber: 2 },
]

describe('scoreRound — guessing outcomes', () => {
  it('awards 3 for a first-guess win', () => {
    const outcome = scoreRound({ ...base, guesses: correctOn(1) })
    expect(outcome.correct).toBe(true)
    expect(outcome.delta).toEqual({ red: 3, blue: 0 })
  })

  it('awards 2 for a second-guess win', () => {
    const outcome = scoreRound({ ...base, guesses: correctOn(2) })
    expect(outcome.delta).toEqual({ red: 2, blue: 0 })
  })

  it('awards the Sabotage Team 3 when the Guesser misses', () => {
    const outcome = scoreRound({ ...base, guesses: missed })
    expect(outcome.correct).toBe(false)
    expect(outcome.delta).toEqual({ red: 0, blue: 3 })
  })

  it('records which attempt landed', () => {
    expect(scoreRound({ ...base, guesses: correctOn(2) }).winningAttempt).toBe(2)
    expect(scoreRound({ ...base, guesses: missed }).winningAttempt).toBeNull()
  })
})

describe('scoreRound — the paranoia bonus', () => {
  it('gives the Sabotage Team +1 extra when they passed and still won', () => {
    const outcome = scoreRound({ ...base, guesses: missed, actionTypes: ['pass'] })
    expect(outcome.delta).toEqual({ red: 0, blue: 4 })
    expect(outcome.awards.map((a) => a.reason)).toContain('pass_paranoia')
  })

  it('gives no bonus when they passed but the Guesser got it anyway', () => {
    const outcome = scoreRound({
      ...base,
      guesses: correctOn(1),
      actionTypes: ['pass'],
    })
    expect(outcome.delta).toEqual({ red: 3, blue: 0 })
  })

  it('gives no bonus when they actually tampered', () => {
    const outcome = scoreRound({ ...base, guesses: missed, actionTypes: ['erase'] })
    expect(outcome.delta).toEqual({ red: 0, blue: 3 })
  })

  it('gives no bonus on a forfeited round — they never got to act', () => {
    const outcome = scoreRound({
      ...base,
      guesses: [],
      actionTypes: [],
      forfeited: true,
    })
    expect(outcome.delta).toEqual({ red: 0, blue: 3 })
    expect(outcome.awards.map((a) => a.reason)).not.toContain('pass_paranoia')
  })
})

describe('scoreRound — challenges', () => {
  it('adds +1 for a successful challenge', () => {
    const outcome = scoreRound({
      ...base,
      guesses: correctOn(1),
      challenge: { successful: true },
    })
    expect(outcome.delta).toEqual({ red: 4, blue: 0 })
  })

  it('subtracts 1 for a failed challenge', () => {
    const outcome = scoreRound({
      ...base,
      guesses: correctOn(1),
      challenge: { successful: false },
    })
    expect(outcome.delta).toEqual({ red: 2, blue: 0 })
  })

  it('applies the failed-challenge penalty even on a lost round', () => {
    const outcome = scoreRound({
      ...base,
      guesses: missed,
      challenge: { successful: false },
    })
    expect(outcome.delta).toEqual({ red: -1, blue: 3 })
  })

  it('honours a preset that refunds failed challenges', () => {
    const outcome = scoreRound({
      ...base,
      config: CHILL_CONFIG,
      guesses: correctOn(1),
      challenge: { successful: false },
    })
    expect(outcome.delta).toEqual({ red: 3, blue: 0 })
    expect(outcome.awards.map((a) => a.reason)).not.toContain('challenge_fail')
  })
})

describe('scoreRound — every number traces to config', () => {
  it('follows a changed point value rather than a hard-coded one', () => {
    const custom = {
      ...STANDARD_CONFIG,
      points: { ...STANDARD_CONFIG.points, correctFirstGuess: 99 },
    }
    const outcome = scoreRound({ ...base, config: custom, guesses: correctOn(1) })
    expect(outcome.delta.red).toBe(99)
  })

  it('scores blue as the guessing team symmetrically', () => {
    const outcome = scoreRound({ ...base, guessingTeam: 'blue', guesses: correctOn(1) })
    expect(outcome.delta).toEqual({ red: 0, blue: 3 })
  })
})

describe('totalRoundsFor', () => {
  it('is 2x the larger team so everyone clue-gives about twice', () => {
    expect(totalRoundsFor({ red: 2, blue: 2 }, STANDARD_CONFIG)).toBe(4)
    expect(totalRoundsFor({ red: 5, blue: 4 }, STANDARD_CONFIG)).toBe(10)
  })

  it('follows the configured multiplier', () => {
    const custom = { ...STANDARD_CONFIG, roundsMultiplier: 3 }
    expect(totalRoundsFor({ red: 3, blue: 3 }, custom)).toBe(9)
  })
})
