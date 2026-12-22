/**
 * Round scoring. Every value comes from GameConfig — nothing here is a literal.
 * Returns an itemized award list so the REVEAL screen can show the maths
 * line by line rather than just a delta.
 */

import type { GameConfig } from '@/config/gameConfig'
import type {
  Challenge,
  Guess,
  Room,
  RoundOutcome,
  ScoreAward,
  TamperActionType,
  Team,
} from './types'
import { otherTeam } from './types'

export interface ScoreRoundInput {
  config: GameConfig
  guessingTeam: Team
  guesses: readonly Pick<Guess, 'correct' | 'attemptNumber'>[]
  challenge: Pick<Challenge, 'successful'> | null
  /** Every action the Saboteurs took. Empty or all-'pass' means they passed. */
  actionTypes: readonly TamperActionType[]
  /** Clue-giver produced no valid clues — round died at DEAL. */
  forfeited?: boolean
}

export function scoreRound({
  config,
  guessingTeam,
  guesses,
  challenge,
  actionTypes,
  forfeited = false,
}: ScoreRoundInput): RoundOutcome {
  const sabotageTeam = otherTeam(guessingTeam)
  const awards: ScoreAward[] = []
  const { points } = config

  const winning = guesses.find((g) => g.correct) ?? null
  const correct = winning !== null

  if (correct) {
    const attempt = winning.attemptNumber
    if (attempt === 1) {
      awards.push({
        team: guessingTeam,
        points: points.correctFirstGuess,
        reason: 'correct_first',
        label: 'Correct on the first guess',
      })
    } else if (attempt === 2) {
      awards.push({
        team: guessingTeam,
        points: points.correctSecondGuess,
        reason: 'correct_second',
        label: 'Correct on the second guess',
      })
    } else {
      awards.push({
        team: guessingTeam,
        points: points.correctLaterGuess,
        reason: 'correct_later',
        label: `Correct on guess ${attempt}`,
      })
    }
  } else {
    awards.push({
      team: sabotageTeam,
      points: points.sabotageSuccess,
      reason: 'sabotage_success',
      label: forfeited ? 'No clues survived to the Guesser' : 'The Guesser never got it',
    })

    // They won without lifting a finger. Pure paranoia.
    const passed = actionTypes.every((t) => t === 'pass')
    if (passed && !forfeited) {
      awards.push({
        team: sabotageTeam,
        points: points.passParanoiaBonus,
        reason: 'pass_paranoia',
        label: 'Won on paranoia alone — they never touched the clues',
      })
    }
  }

  if (challenge) {
    if (challenge.successful) {
      awards.push({
        team: guessingTeam,
        points: points.challengeSuccess,
        reason: 'challenge_success',
        label: 'Caught the tampering',
      })
    } else if (points.challengeFail !== 0) {
      awards.push({
        team: guessingTeam,
        points: points.challengeFail,
        reason: 'challenge_fail',
        label: 'Challenged an honest clue',
      })
    }
  }

  const delta: Record<Team, number> = { red: 0, blue: 0 }
  for (const award of awards) delta[award.team] += award.points

  return {
    guessingTeam,
    sabotageTeam,
    correct,
    winningAttempt: winning?.attemptNumber ?? null,
    forfeited,
    awards,
    delta,
  }
}

/**
 * Whether the game ends after the current round. It ends once every scheduled
 * round is done and one team is ahead. Level scores lead to sudden death.
 *
 * Only correct once the current round has been scored. The engine and the
 * Reveal button both use this, so the button always matches what happens next.
 */
export function endsAfterThisRound({
  roundNumber,
  totalRounds,
  scores,
}: Pick<Room, 'roundNumber' | 'totalRounds' | 'scores'>): boolean {
  return roundNumber >= totalRounds && scores.red !== scores.blue
}

/** Total rounds for a game: roundsMultiplier x players on the larger team. */
export function totalRoundsFor(
  teamSizes: Record<Team, number>,
  config: GameConfig,
): number {
  const largest = Math.max(teamSizes.red, teamSizes.blue)
  return Math.max(2, largest * config.roundsMultiplier)
}
