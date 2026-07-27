import type {
  Challenge,
  Clue,
  Guess,
  Player,
  Room,
  Round,
  TamperAction,
} from '@/lib/game/types'

/** Fields a compare-and-set may be conditioned on. */
export interface RoundGuard {
  phase?: Round['phase']
  cluesSubmitted?: boolean
  sabotageSubmitted?: boolean
}

/**
 * Storage contract for the round engine.
 *
 * Two implementations: `MemoryStore` (dev + tests, single process) and
 * `SupabaseStore` (production). The engine never touches either directly — it
 * only ever sees this interface, which is what lets the whole state machine be
 * driven by an integration test with no database running.
 *
 * Concurrency: phase transitions go through `updateRound` with `expectPhase`,
 * a compare-and-set. If the phase has already moved on, the update returns
 * `null` and the caller treats its request as a no-op. That is what makes
 * duplicate timer-expiry pings and double-taps harmless.
 */
export interface GameStore {
  createRoom(room: Room): Promise<Room>
  getRoomByCode(code: string): Promise<Room | null>
  getRoomById(id: string): Promise<Room | null>
  updateRoom(id: string, patch: Partial<Room>): Promise<Room>

  addPlayer(player: Player): Promise<Player>
  getPlayer(id: string): Promise<Player | null>
  listPlayers(roomId: string): Promise<Player[]>
  updatePlayer(id: string, patch: Partial<Player>): Promise<Player>
  removePlayer(id: string): Promise<void>

  createRound(round: Round): Promise<Round>
  getRound(id: string): Promise<Round | null>
  getCurrentRound(roomId: string): Promise<Round | null>
  /** Every round of a room, oldest first. Used to build end-of-game stats. */
  listRounds(roomId: string): Promise<Round[]>
  /**
   * Compare-and-set. Returns `null` when `expect` is supplied and any of its
   * fields no longer match the stored row — meaning someone else got there
   * first and this caller should do nothing.
   *
   * Guarding on the `*Submitted` flags as well as `phase` is what makes
   * claiming a phase atomic: two callers racing to resolve the same sabotage
   * both see `phase = 'sabotage'`, but only one can flip
   * `sabotageSubmitted` from false to true.
   */
  updateRound(
    id: string,
    patch: Partial<Round>,
    expect?: RoundGuard,
  ): Promise<Round | null>

  replaceClues(roundId: string, clues: Clue[]): Promise<Clue[]>
  listClues(roundId: string): Promise<Clue[]>

  addActions(actions: TamperAction[]): Promise<TamperAction[]>
  listActions(roundId: string): Promise<TamperAction[]>

  addGuess(guess: Guess): Promise<Guess>
  listGuesses(roundId: string): Promise<Guess[]>

  setChallenge(challenge: Challenge): Promise<Challenge>
  getChallenge(roundId: string): Promise<Challenge | null>

  /**
   * Serialise mutations for one room. The memory store uses a real mutex; the
   * Supabase store relies on the compare-and-set above and passes through.
   */
  withRoomLock<T>(roomId: string, fn: () => Promise<T>): Promise<T>

  /** Broadcast a change so connected clients refetch. Optional per backend. */
  notify?(roomId: string): Promise<void>
}
