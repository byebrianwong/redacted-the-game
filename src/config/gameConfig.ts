/**
 * REDACTED — balance tunables.
 *
 * Every gameplay number lives here. Nothing in `src/lib/game` may hard-code a
 * timer, a point value, a probability, or a limit — it all reads from a
 * `GameConfig`. Rooms store a resolved config snapshot at creation time, so a
 * game in progress is never disturbed by a code deploy that changes defaults.
 *
 * ---------------------------------------------------------------------------
 * BALANCE TARGET: Guessers should correctly guess ~60-70% of rounds.
 *
 * Tampering is seasoning, not the meal. The *threat* of sabotage does most of
 * the work — a Guesser talking themselves out of an honest clue is the point.
 * If playtests come in below ~60%, turn these dials IN THIS ORDER:
 *
 *   1. More clue slots. Shift `slotWeights` toward 4 and 5. This is the
 *      bluntest, safest lever: more honest signal survives any single tamper.
 *   2. Hide clue order from Saboteurs before they REORDER. Sabotaging blind to
 *      order makes REORDER a gamble rather than a scalpel. (Not implemented as
 *      a flag yet — it is the next dial to build if 1 is not enough.)
 *   3. Challenge refunds. Refund the failed-challenge penalty, or grant a
 *      second challenge, so Guessers are not punished for engaging with the
 *      core mechanic.
 *
 * Do NOT reach first for `tamperToolsPerRound`. Raising it above 1 was tested
 * and is far too hard on Guessers — the all-tools version of this game is not
 * fun. It stays available for the Cutthroat preset and nothing else.
 * ---------------------------------------------------------------------------
 */

import type { WordDifficulty } from '@/data/words'

export type TamperTool = 'erase' | 'swap' | 'reorder'

/** Relative weights for how many clue slots a round deals. Need not sum to 1. */
export interface SlotWeights {
  [slotCount: number]: number
}

export interface GameConfig {
  /** Clue slot count distribution. Default 3/4/5 at 25/50/25. */
  slotWeights: SlotWeights

  /**
   * How many tamper actions the Sabotage Team may use in one round.
   * DEFAULT 1. See the balance note above before raising this.
   */
  tamperToolsPerRound: number

  /** Which tamper tools are on the table. PASS is always available. */
  enabledTools: TamperTool[]

  /**
   * Whether Saboteurs are shown the secret word. Default false — keeping them
   * blind makes sabotage a judgment call, and a bad swap can accidentally help.
   */
  saboteursSeeSecretWord: boolean

  /** Guess attempts per round for the Guesser. */
  guessAttempts: number

  /** Challenges ("that clue is TAMPERED") the Guesser may spend per round. */
  challengesPerRound: number

  /** Phase timers in milliseconds. */
  timers: {
    deal: number
    clues: number
    sabotage: number
    guess: number
    /** Reveal auto-advances if the host never clicks through. */
    reveal: number
  }

  points: {
    correctFirstGuess: number
    correctSecondGuess: number
    /** Any correct guess after the second, if guessAttempts is raised. */
    correctLaterGuess: number
    /** Sabotage Team scores this when the Guesser never lands it. */
    sabotageSuccess: number
    challengeSuccess: number
    challengeFail: number
    /** Extra for the Sabotage Team when they PASSED and the Guesser still missed. */
    passParanoiaBonus: number
  }

  /** "volcanos" / "volcanoes" / "volcano" all match "volcano". */
  pluralTolerance: boolean

  /** Total rounds = roundsMultiplier x (players on the larger team). */
  roundsMultiplier: number

  /** Which difficulty tiers the secret words are drawn from. */
  wordPool: WordDifficulty[]

  /** Sudden-death tiebreaker round deals exactly this many slots. */
  tiebreakSlotCount: number

  /**
   * How patient the server is about silence from a player, in milliseconds.
   *
   * These live here rather than as constants because they are a real gameplay
   * dial, not an implementation detail. `beginRound` assigns roles only among
   * connected players, so an over-eager timeout does not merely grey out an
   * avatar — it changes who clue-gives. The Practice preset relaxes both
   * dramatically, because a browser throttles background tabs and every tab
   * but one is in the background when a single person plays every seat.
   */
  presence: {
    /** No heartbeat for this long and the player is shown as "Lost". */
    heartbeatTimeout: number
    /**
     * How long the host must be silent before the room is handed to someone
     * else. Much longer than `heartbeatTimeout` on purpose: promotion is
     * permanent, so a locked screen must never cost somebody the host controls.
     */
    hostGrace: number
  }
}

const SECOND = 1000
const MINUTE = 60 * SECOND

/**
 * Standard — the tuned default. Everything above traces back to these numbers.
 */
export const STANDARD_CONFIG: GameConfig = {
  slotWeights: { 3: 25, 4: 50, 5: 25 },
  tamperToolsPerRound: 1,
  enabledTools: ['erase', 'swap', 'reorder'],
  saboteursSeeSecretWord: false,
  guessAttempts: 2,
  challengesPerRound: 1,
  timers: {
    deal: 6 * SECOND,
    clues: 75 * SECOND,
    sabotage: 60 * SECOND,
    guess: 90 * SECOND,
    reveal: 45 * SECOND,
  },
  points: {
    correctFirstGuess: 3,
    correctSecondGuess: 2,
    correctLaterGuess: 1,
    sabotageSuccess: 3,
    challengeSuccess: 1,
    challengeFail: -1,
    passParanoiaBonus: 1,
  },
  pluralTolerance: true,
  roundsMultiplier: 2,
  wordPool: ['easy', 'medium'],
  tiebreakSlotCount: 3,
  presence: {
    heartbeatTimeout: 45 * SECOND,
    hostGrace: 2 * MINUTE,
  },
}

/**
 * Practice — no clock pressure, and nobody gets dropped for going quiet.
 *
 * Built for two situations: a table learning the rules for the first time, and
 * one person playing every seat across four browser tabs to see what each role
 * actually looks like.
 *
 * The presence numbers are the load-bearing part. Browsers throttle timers in
 * hidden tabs and may freeze them outright after a few minutes, so in solo
 * multi-tab play three of your four seats are always "silent". At the standard
 * 45s timeout they would all be marked Lost, which disables the Start button
 * and — worse — reassigns roles, because `beginRound` only considers connected
 * players. Fifteen minutes of patience makes the whole thing work.
 */
export const PRACTICE_CONFIG: GameConfig = {
  ...STANDARD_CONFIG,
  timers: {
    deal: 1 * MINUTE,
    clues: 10 * MINUTE,
    sabotage: 10 * MINUTE,
    guess: 10 * MINUTE,
    reveal: 10 * MINUTE,
  },
  points: {
    ...STANDARD_CONFIG.points,
    challengeFail: 0, // experiment with the challenge for free while learning
  },
  presence: {
    heartbeatTimeout: 15 * MINUTE,
    hostGrace: 30 * MINUTE,
  },
}

/**
 * Chill — for mixed groups, kids, or a first game. Pulls dial #1 (more slots)
 * and dial #3 (no challenge penalty), plus roomier timers.
 */
export const CHILL_CONFIG: GameConfig = {
  ...STANDARD_CONFIG,
  slotWeights: { 4: 30, 5: 50, 6: 20 },
  timers: {
    deal: 8 * SECOND,
    clues: 100 * SECOND,
    sabotage: 75 * SECOND,
    guess: 120 * SECOND,
    reveal: 60 * SECOND,
  },
  guessAttempts: 3,
  points: {
    ...STANDARD_CONFIG.points,
    challengeFail: 0, // challenge refund — engage with the mechanic for free
  },
  wordPool: ['easy', 'medium'],
}

/**
 * Cutthroat — the only preset that raises `tamperToolsPerRound`. Expect the
 * guess rate to fall well under the 60-70% target. That is the point here.
 */
export const CUTTHROAT_CONFIG: GameConfig = {
  ...STANDARD_CONFIG,
  slotWeights: { 3: 45, 4: 45, 5: 10 },
  tamperToolsPerRound: 2,
  timers: {
    deal: 5 * SECOND,
    clues: 55 * SECOND,
    sabotage: 50 * SECOND,
    guess: 70 * SECOND,
    reveal: 40 * SECOND,
  },
  guessAttempts: 2,
  points: {
    ...STANDARD_CONFIG.points,
    challengeFail: -2,
    sabotageSuccess: 4,
  },
  wordPool: ['easy', 'medium', 'hard'],
}

/** Key order drives the order the lobby renders them in: gentlest first. */
export const PRESETS = {
  practice: PRACTICE_CONFIG,
  chill: CHILL_CONFIG,
  standard: STANDARD_CONFIG,
  cutthroat: CUTTHROAT_CONFIG,
} as const

export type PresetName = keyof typeof PRESETS

export const PRESET_META: Record<
  PresetName,
  { label: string; tagline: string; detail: string }
> = {
  practice: {
    label: 'Practice',
    tagline:
      'No clock pressure. For learning the rules, or playing every seat yourself across browser tabs.',
    detail: '10-minute phases · free challenges · nobody dropped for going quiet',
  },
  chill: {
    label: 'Chill',
    tagline: 'Generous clues, no penalty for guessing wrong about tampering.',
    detail: '4-6 clues · 3 guesses · long timers · free challenges',
  },
  standard: {
    label: 'Standard',
    tagline: 'The tuned default. One tamper tool, two guesses.',
    detail: '3-5 clues · 2 guesses · 75s to write clues',
  },
  cutthroat: {
    label: 'Cutthroat',
    tagline: 'Two tamper tools per round and hard words. Guessers will suffer.',
    detail: '3-5 clues · 2 guesses · fast timers · hard word pool',
  },
}

export const DEFAULT_PRESET: PresetName = 'standard'

/** Rooms persist a config snapshot; this rehydrates & backfills missing keys. */
export function resolveConfig(stored: unknown): GameConfig {
  if (!stored || typeof stored !== 'object') return STANDARD_CONFIG
  const partial = stored as Partial<GameConfig>
  return {
    ...STANDARD_CONFIG,
    ...partial,
    timers: { ...STANDARD_CONFIG.timers, ...(partial.timers ?? {}) },
    points: { ...STANDARD_CONFIG.points, ...(partial.points ?? {}) },
    presence: { ...STANDARD_CONFIG.presence, ...(partial.presence ?? {}) },
    slotWeights: partial.slotWeights ?? STANDARD_CONFIG.slotWeights,
  }
}
