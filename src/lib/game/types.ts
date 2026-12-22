import type { GameConfig, PresetName } from '@/config/gameConfig'

export type Team = 'red' | 'blue'

export const TEAMS: Team[] = ['red', 'blue']

export function otherTeam(team: Team): Team {
  return team === 'red' ? 'blue' : 'red'
}

/**
 * Server-authoritative phase machine.
 * lobby -> deal -> clues -> sabotage -> guess -> reveal -> (deal | game_over)
 */
export type Phase =
  | 'lobby'
  | 'deal'
  | 'clues'
  | 'sabotage'
  | 'guess'
  | 'reveal'
  | 'game_over'

export type TamperActionType = 'erase' | 'swap' | 'reorder' | 'pass'

export interface ErasePayload {
  slotIndex: number
}

export interface SwapPayload {
  slotIndex: number
  word: string
}

export interface ReorderPayload {
  /** `order[displayPosition] = slotIndex`. A permutation of all slot indices. */
  order: number[]
}

export type TamperPayload = ErasePayload | SwapPayload | ReorderPayload | null

export interface TamperAction {
  id: string
  roundId: string
  type: TamperActionType
  payload: TamperPayload
  createdAt: number
}

export interface Player {
  id: string
  roomId: string
  name: string
  avatar: string
  team: Team | null
  isHost: boolean
  connected: boolean
  /** epoch ms of last heartbeat */
  lastSeen: number
  joinedAt: number
}

export interface Room {
  id: string
  code: string
  hostId: string
  status: 'lobby' | 'playing' | 'finished'
  preset: PresetName | 'custom'
  config: GameConfig
  createdAt: number
  /** Secret words already used this session — never repeat within a game. */
  usedWords: string[]
  scores: Record<Team, number>
  /** 1-indexed. 0 while in lobby. */
  roundNumber: number
  totalRounds: number
  /** How many times each team has been the Guessing Team (drives role rotation). */
  guessTurns: Record<Team, number>
  /** How many times each team has been the Sabotage Team (drives lead saboteur). */
  sabotageTurns: Record<Team, number>
}

/** A clue as authored by the Clue-giver, before tampering. */
export interface AuthoredClue {
  slotIndex: number
  text: string
}

/** A clue after tampering has been applied. Server-side shape — has secrets. */
export interface Clue {
  id: string
  roundId: string
  /** Position the Clue-giver wrote it in. Stable identity. */
  slotIndex: number
  originalText: string
  /** Position shown to the Guesser. Changed by REORDER. */
  displayIndex: number
  /** What the Guesser sees. `null` means ERASE — renders as a redaction block. */
  displayedText: string | null
  wasErased: boolean
  wasSwapped: boolean
}

export interface Guess {
  id: string
  roundId: string
  text: string
  attemptNumber: number
  correct: boolean
  createdAt: number
}

export interface Challenge {
  id: string
  roundId: string
  /** Slot index of the clue the Guesser flagged. */
  flaggedSlotIndex: number
  successful: boolean
  /** Set when a REORDER challenge lands — the original slot order is revealed. */
  revealedOrder: number[] | null
  /** Set when a SWAP challenge lands — the original word behind the swap. */
  revealedOriginal: string | null
  createdAt: number
}

export interface ScoreAward {
  team: Team
  points: number
  /** Machine-readable so the reveal UI can style each line. */
  reason:
    | 'correct_first'
    | 'correct_second'
    | 'correct_later'
    | 'sabotage_success'
    | 'challenge_success'
    | 'challenge_fail'
    | 'pass_paranoia'
  label: string
}

export interface RoundOutcome {
  guessingTeam: Team
  sabotageTeam: Team
  correct: boolean
  /** 1-indexed attempt that landed, or null if never guessed. */
  winningAttempt: number | null
  /** Clue-giver submitted zero valid clues — round was forfeited at DEAL. */
  forfeited: boolean
  /**
   * The host skipped this round. It scores nothing and does not count toward
   * the end-of-game awards. Missing on rounds that were not skipped.
   */
  skipped?: boolean
  awards: ScoreAward[]
  delta: Record<Team, number>
}

export interface Round {
  id: string
  roomId: string
  roundNumber: number
  guessingTeam: Team
  clueGiverId: string
  guesserId: string
  leadSaboteurId: string
  secretWord: string
  slotCount: number
  phase: Phase
  /** epoch ms. Server compares against this; clients only render a countdown. */
  phaseDeadline: number
  isTiebreak: boolean
  cluesSubmitted: boolean
  sabotageSubmitted: boolean
  outcome: RoundOutcome | null
  createdAt: number
}

/** The role a given player is playing in the current round. */
export type Role =
  | 'clue_giver'
  | 'guesser'
  | 'spectating_teammate'
  | 'lead_saboteur'
  | 'saboteur'
  | 'unassigned'

export function sabotageTeamOf(round: Pick<Round, 'guessingTeam'>): Team {
  return otherTeam(round.guessingTeam)
}
