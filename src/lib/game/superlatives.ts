/**
 * End-of-game awards.
 *
 * Computed from the round history rather than tracked as counters, so they stay
 * correct through skipped rounds, reassignments and sudden death. Only awards
 * that actually happened are shown — a game where nobody challenged should not
 * crown a Most Paranoid Guesser.
 */

import type { Challenge, Player, Round, TamperAction } from './types'

export interface RoundHistory {
  round: Round
  actions: TamperAction[]
  challenge: Challenge | null
}

export interface Superlative {
  title: string
  playerId: string
  playerName: string
  avatar: string
  detail: string
}

interface Tally {
  failedChallenges: number
  successfulChallenges: number
  clueRoundsWon: number
  clueRoundsPlayed: number
  firstGuessWins: number
  roundsGuessed: number
  sabotageWins: number
  passesThatWorked: number
  erases: number
  swaps: number
  reorders: number
}

function blankTally(): Tally {
  return {
    failedChallenges: 0,
    successfulChallenges: 0,
    clueRoundsWon: 0,
    clueRoundsPlayed: 0,
    firstGuessWins: 0,
    roundsGuessed: 0,
    sabotageWins: 0,
    passesThatWorked: 0,
    erases: 0,
    swaps: 0,
    reorders: 0,
  }
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`

export function computeSuperlatives(
  history: readonly RoundHistory[],
  players: readonly Player[],
): Superlative[] {
  const tallies = new Map<string, Tally>()
  const get = (id: string) => {
    if (!tallies.has(id)) tallies.set(id, blankTally())
    return tallies.get(id)!
  }

  for (const { round, actions, challenge } of history) {
    // Ignore rounds with no result, and rounds the host skipped. A skipped round
    // is stored with `correct: false`, so without this check the Lead Saboteur
    // would get credit for winning it.
    if (!round.outcome || round.outcome.skipped) continue

    const { outcome } = round
    const giver = get(round.clueGiverId)
    const guesser = get(round.guesserId)
    const lead = get(round.leadSaboteurId)

    giver.clueRoundsPlayed += 1
    guesser.roundsGuessed += 1

    if (outcome.correct) {
      giver.clueRoundsWon += 1
      if (outcome.winningAttempt === 1) guesser.firstGuessWins += 1
    } else {
      lead.sabotageWins += 1
      if (actions.every((a) => a.type === 'pass') && !outcome.forfeited) {
        lead.passesThatWorked += 1
      }
    }

    if (challenge) {
      if (challenge.successful) guesser.successfulChallenges += 1
      else guesser.failedChallenges += 1
    }

    for (const action of actions) {
      if (action.type === 'erase') lead.erases += 1
      if (action.type === 'swap') lead.swaps += 1
      if (action.type === 'reorder') lead.reorders += 1
    }
  }

  const byId = new Map(players.map((p) => [p.id, p]))
  const results: Superlative[] = []

  const award = (
    title: string,
    pick: (t: Tally) => number,
    detail: (t: Tally, name: string) => string,
    minimum = 1,
  ) => {
    let bestId: string | null = null
    let bestScore = 0
    for (const [id, tally] of tallies) {
      const score = pick(tally)
      if (score > bestScore && byId.has(id)) {
        bestScore = score
        bestId = id
      }
    }
    if (!bestId || bestScore < minimum) return
    const player = byId.get(bestId)!
    results.push({
      title,
      playerId: bestId,
      playerName: player.name,
      avatar: player.avatar,
      detail: detail(tallies.get(bestId)!, player.name),
    })
  }

  // ORDER MATTERS. Each player takes at most one award (see the filter below),
  // and the first one they qualify for is the one they keep. So these run from
  // most specific and most fun to most generic — "passed and still won" is a
  // better story than "won some rounds as a saboteur", and if one player
  // qualifies for both, they should get the better story.

  award(
    'Won on nerve alone',
    (t) => t.passesThatWorked,
    (t) => `Passed and still won ${plural(t.passesThatWorked, 'round')}`,
  )

  award(
    'Sharpest eye',
    (t) => t.successfulChallenges,
    (t) => `Caught the tampering ${plural(t.successfulChallenges, 'time')}`,
  )

  award(
    'Most paranoid guesser',
    (t) => t.failedChallenges,
    (t) => `Challenged ${plural(t.failedChallenges, 'honest clue')}`,
  )

  award(
    'Ice in their veins',
    (t) => t.firstGuessWins,
    (t) => `${plural(t.firstGuessWins, 'first-guess win')}`,
  )

  award(
    'Best forger',
    (t) => t.swaps,
    (t) => `Planted ${plural(t.swaps, 'fake clue')}`,
    2,
  )

  award(
    'Fondest of the black marker',
    (t) => t.erases,
    (t) => `Erased ${plural(t.erases, 'clue')}`,
    2,
  )

  award(
    'Most ruthless saboteur',
    (t) => t.sabotageWins,
    (t) => `Buried ${plural(t.sabotageWins, 'round')}`,
  )

  award(
    'Wrote clues that survived',
    (t) => t.clueRoundsWon,
    (t) => `${t.clueRoundsWon} of ${t.clueRoundsPlayed} rounds got through intact`,
    2,
  )

  // One award each, so the whole table gets a mention where possible.
  const claimed = new Set<string>()
  return results.filter((s) => {
    if (claimed.has(s.playerId)) return false
    claimed.add(s.playerId)
    return true
  })
}
