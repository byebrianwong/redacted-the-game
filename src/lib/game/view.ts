/**
 * THE SECRECY BOUNDARY.
 *
 * Every byte a client receives about a round is built here. Nothing else in the
 * app may serialise a `Round`, `Clue`, or `TamperAction` straight to a
 * response. If information is hidden, it is hidden by never being put in the
 * payload — never by a client-side conditional.
 *
 * Three leaks this file exists to prevent, all of them non-obvious:
 *
 *   1. `secretWord` reaching anyone but the Clue-giver before REVEAL.
 *   2. `originalText` / `wasErased` / `wasSwapped` / the tamper action reaching
 *      the Guessing Team before REVEAL. The Guesser must not be able to tell a
 *      PASS from a SWAP.
 *   3. **`slotIndex` reaching the Guessing Team.** This one is subtle: slot
 *      index is the Clue-giver's authoring order. After a REORDER, sorting the
 *      clue list by `slotIndex` reconstructs the original ordering exactly —
 *      which is precisely what a successful REORDER challenge is supposed to
 *      buy. So Guessers address clues by `displayIndex` only, and the server
 *      maps display position back to slot when resolving a challenge.
 */

import type { GameConfig } from '@/config/gameConfig'
import type {
  Challenge,
  Clue,
  Guess,
  Player,
  Role,
  Room,
  Round,
  RoundOutcome,
  TamperAction,
  Team,
} from './types'
import { sabotageTeamOf } from './types'
import { describeTamper } from './sabotage'
import type { Superlative } from './superlatives'

export interface PublicPlayer {
  id: string
  name: string
  avatar: string
  team: Team | null
  isHost: boolean
  connected: boolean
}

export function toPublicPlayer(p: Player): PublicPlayer {
  return {
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    team: p.team,
    isHost: p.isHost,
    connected: p.connected,
  }
}

/** A clue as shown to the Guessing Team. Note the absence of `slotIndex`. */
export interface GuesserClueView {
  displayIndex: number
  /** `null` renders as a redaction block: a clue was here, and it is gone. */
  text: string | null
  /** Set only after a successful SWAP challenge. */
  revealedOriginal?: string
  /** Set only after a successful SWAP challenge — render `text` struck through. */
  exposedAsSwap?: boolean
}

/** A clue as shown to the Saboteurs during SABOTAGE. They target by slot. */
export interface SaboteurClueView {
  slotIndex: number
  text: string
}

export interface ChallengeView {
  spent: boolean
  successful: boolean
  flaggedDisplayIndex: number
  /** Original display order, revealed by a successful REORDER challenge. */
  revealedOrder: string[] | null
}

export interface GuessView {
  text: string
  attemptNumber: number
  correct: boolean
}

export interface RevealView {
  secretWord: string
  /** Clues in the order the Clue-giver wrote them. */
  originalClues: { slotIndex: number; text: string }[]
  /** Clues in the order the Guesser saw them, with what happened to each. */
  finalClues: {
    displayIndex: number
    slotIndex: number
    originalText: string
    displayedText: string | null
    wasErased: boolean
    wasSwapped: boolean
    wasMoved: boolean
  }[]
  actionTypes: string[]
  tamperSummary: string[]
  guesses: GuessView[]
  challenge: (ChallengeView & { flaggedWasHonest: boolean }) | null
  outcome: RoundOutcome | null
}

export interface RoundView {
  roundNumber: number
  totalRounds: number
  phase: Round['phase']
  /** epoch ms. Clients render a countdown; the server is the only judge. */
  phaseDeadline: number
  slotCount: number
  guessingTeam: Team
  sabotageTeam: Team
  isTiebreak: boolean

  /** Who the viewer is this round. Drives which screen they get. */
  role: Role
  clueGiver: PublicPlayer
  guesser: PublicPlayer
  leadSaboteur: PublicPlayer

  /** Clue-giver only, during DEAL and CLUES. Nobody else, ever, until REVEAL. */
  secretWord?: string

  /** Guessing Team during GUESS. */
  clues?: GuesserClueView[]
  /** Sabotage Team during SABOTAGE (and after, so they can watch their work). */
  saboteurClues?: SaboteurClueView[]

  /** Clue-giver's own submitted words, echoed back after they submit. */
  submittedClues?: string[]
  cluesSubmitted: boolean
  sabotageSubmitted: boolean

  guesses: GuessView[]
  guessesRemaining: number
  challenge: ChallengeView | null
  challengesRemaining: number

  /** Sabotage Team only — their own action, which they obviously already know. */
  ownAction?: { type: string; summary: string[] } | null

  reveal?: RevealView
}

export interface RoomView {
  /**
   * Names the channel for the "this room changed" signal. Not a secret: every
   * player's own seat token already contains it.
   */
  id: string
  code: string
  status: Room['status']
  hostId: string
  preset: Room['preset']
  players: PublicPlayer[]
  scores: Record<Team, number>
  roundNumber: number
  totalRounds: number
  /** Only the knobs the UI actually shows. Not the whole config blob. */
  config: {
    guessAttempts: number
    challengesPerRound: number
    tamperToolsPerRound: number
    enabledTools: string[]
    timers: GameConfig['timers']
    slotWeights: GameConfig['slotWeights']
  }
  me: PublicPlayer | null
  round: RoundView | null
  /** Only present once the game is over. */
  superlatives?: Superlative[]
}

export function roleFor(
  round: Pick<Round, 'guessingTeam' | 'clueGiverId' | 'guesserId' | 'leadSaboteurId'>,
  player: Player | undefined,
): Role {
  if (!player || !player.team) return 'unassigned'
  if (player.id === round.clueGiverId) return 'clue_giver'
  if (player.id === round.guesserId) return 'guesser'
  if (player.team === round.guessingTeam) return 'spectating_teammate'
  if (player.id === round.leadSaboteurId) return 'lead_saboteur'
  return 'saboteur'
}

export function isGuessingSide(role: Role): boolean {
  return role === 'clue_giver' || role === 'guesser' || role === 'spectating_teammate'
}

export function isSabotageSide(role: Role): boolean {
  return role === 'lead_saboteur' || role === 'saboteur'
}

export interface BuildRoundViewInput {
  room: Room
  round: Round
  clues: readonly Clue[]
  actions: readonly TamperAction[]
  guesses: readonly Guess[]
  challenge: Challenge | null
  players: readonly Player[]
  viewerId: string
}

export function buildRoundView({
  room,
  round,
  clues,
  actions,
  guesses,
  challenge,
  players,
  viewerId,
}: BuildRoundViewInput): RoundView {
  const byId = new Map(players.map((p) => [p.id, p]))
  const viewer = byId.get(viewerId)
  const role = roleFor(round, viewer)
  const phase = round.phase
  const config = room.config

  const guessViews: GuessView[] = guesses
    .slice()
    .sort((a, b) => a.attemptNumber - b.attemptNumber)
    .map((g) => ({ text: g.text, attemptNumber: g.attemptNumber, correct: g.correct }))

  const publicOf = (id: string): PublicPlayer => {
    const p = byId.get(id)
    return p
      ? toPublicPlayer(p)
      : {
          id,
          name: 'Missing agent',
          avatar: '👤',
          team: null,
          isHost: false,
          connected: false,
        }
  }

  const view: RoundView = {
    roundNumber: round.roundNumber,
    totalRounds: room.totalRounds,
    phase,
    phaseDeadline: round.phaseDeadline,
    slotCount: round.slotCount,
    guessingTeam: round.guessingTeam,
    sabotageTeam: sabotageTeamOf(round),
    isTiebreak: round.isTiebreak,
    role,
    clueGiver: publicOf(round.clueGiverId),
    guesser: publicOf(round.guesserId),
    leadSaboteur: publicOf(round.leadSaboteurId),
    cluesSubmitted: round.cluesSubmitted,
    sabotageSubmitted: round.sabotageSubmitted,
    guesses: [],
    guessesRemaining: Math.max(0, config.guessAttempts - guesses.length),
    challenge: null,
    challengesRemaining: challenge ? 0 : config.challengesPerRound,
  }

  const isReveal = phase === 'reveal' || phase === 'game_over'

  // --- secretWord -----------------------------------------------------------
  // Clue-giver needs it while writing. Saboteurs get it only if the config says
  // so (default false). Everyone gets it at REVEAL. During GUESS the Clue-giver
  // is deliberately *not* re-sent it — they already know, and not rendering it
  // removes the temptation to leave it on screen next to the Guesser.
  if (isReveal) {
    view.secretWord = round.secretWord
  } else if (role === 'clue_giver' && (phase === 'deal' || phase === 'clues')) {
    view.secretWord = round.secretWord
  } else if (
    config.saboteursSeeSecretWord &&
    isSabotageSide(role) &&
    (phase === 'sabotage' || phase === 'guess')
  ) {
    view.secretWord = round.secretWord
  }

  // --- the Clue-giver's own submission --------------------------------------
  if (role === 'clue_giver' && round.cluesSubmitted && !isReveal) {
    view.submittedClues = [...clues]
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((c) => c.originalText)
  }

  // --- Saboteur view of the clues -------------------------------------------
  // Original text, in the Clue-giver's authoring order, addressed by slot.
  if (isSabotageSide(role) && (phase === 'sabotage' || phase === 'guess') && clues.length) {
    view.saboteurClues = [...clues]
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((c) => ({ slotIndex: c.slotIndex, text: c.originalText }))
  }

  // Saboteurs may see their own action once submitted — it is their own info.
  if (isSabotageSide(role) && round.sabotageSubmitted && !isReveal) {
    view.ownAction = {
      type: actions.map((a) => a.type).join('+') || 'pass',
      summary: describeTamper(actions, clues),
    }
  }

  // --- Guessing Team view of the clues --------------------------------------
  // Post-tamper text only, ordered by display position, addressed by display
  // position. No slotIndex, no flags, no ids.
  if (phase === 'guess' && isGuessingSide(role)) {
    const ordered = [...clues].sort((a, b) => a.displayIndex - b.displayIndex)
    view.clues = ordered.map((c) => {
      const item: GuesserClueView = {
        displayIndex: c.displayIndex,
        text: c.displayedText,
      }
      // A landed SWAP challenge exposes that one clue, and only that one.
      if (challenge?.successful && challenge.revealedOriginal && c.wasSwapped) {
        item.revealedOriginal = c.originalText
        item.exposedAsSwap = true
      }
      return item
    })
    view.guesses = guessViews
  }

  if (isSabotageSide(role) && phase === 'guess') {
    view.guesses = guessViews
  }

  // --- challenge ------------------------------------------------------------
  if (challenge && (isGuessingSide(role) || isSabotageSide(role) || isReveal)) {
    view.challenge = {
      spent: true,
      successful: challenge.successful,
      flaggedDisplayIndex: displayIndexOfSlot(clues, challenge.flaggedSlotIndex),
      revealedOrder:
        challenge.successful && challenge.revealedOrder
          ? challenge.revealedOrder.map(
              (slot) =>
                clues.find((c) => c.slotIndex === slot)?.originalText ?? '▓▓▓▓',
            )
          : null,
    }
  }

  // --- REVEAL: everything comes out ----------------------------------------
  if (isReveal) {
    view.guesses = guessViews
    const ordered = [...clues].sort((a, b) => a.displayIndex - b.displayIndex)
    const authoringOrder = [...clues].sort((a, b) => a.slotIndex - b.slotIndex)

    view.reveal = {
      secretWord: round.secretWord,
      originalClues: authoringOrder.map((c) => ({
        slotIndex: c.slotIndex,
        text: c.originalText,
      })),
      finalClues: ordered.map((c) => ({
        displayIndex: c.displayIndex,
        slotIndex: c.slotIndex,
        originalText: c.originalText,
        displayedText: c.displayedText,
        wasErased: c.wasErased,
        wasSwapped: c.wasSwapped,
        wasMoved: c.displayIndex !== authoringOrder.indexOf(c),
      })),
      actionTypes: actions.map((a) => a.type),
      tamperSummary: describeTamper(actions, clues),
      guesses: guessViews,
      challenge: challenge
        ? {
            spent: true,
            successful: challenge.successful,
            flaggedDisplayIndex: displayIndexOfSlot(clues, challenge.flaggedSlotIndex),
            revealedOrder: null,
            flaggedWasHonest: !challenge.successful,
          }
        : null,
      outcome: round.outcome,
    }
  }

  return view
}

function displayIndexOfSlot(clues: readonly Clue[], slotIndex: number): number {
  return clues.find((c) => c.slotIndex === slotIndex)?.displayIndex ?? -1
}

/** Map a Guesser-facing display position back to the authoritative slot index. */
export function slotIndexOfDisplay(
  clues: readonly Clue[],
  displayIndex: number,
): number | null {
  return clues.find((c) => c.displayIndex === displayIndex)?.slotIndex ?? null
}

export function buildRoomView({
  room,
  players,
  viewerId,
  round,
  superlatives,
}: {
  room: Room
  players: readonly Player[]
  viewerId: string
  round: RoundView | null
  superlatives?: Superlative[]
}): RoomView {
  const me = players.find((p) => p.id === viewerId) ?? null
  return {
    id: room.id,
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    preset: room.preset,
    players: players
      .slice()
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map(toPublicPlayer),
    scores: room.scores,
    roundNumber: room.roundNumber,
    totalRounds: room.totalRounds,
    config: {
      guessAttempts: room.config.guessAttempts,
      challengesPerRound: room.config.challengesPerRound,
      tamperToolsPerRound: room.config.tamperToolsPerRound,
      enabledTools: room.config.enabledTools,
      timers: room.config.timers,
      slotWeights: room.config.slotWeights,
    },
    me: me ? toPublicPlayer(me) : null,
    round,
    ...(superlatives?.length ? { superlatives } : {}),
  }
}
