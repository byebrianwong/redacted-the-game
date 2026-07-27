import type {
  Challenge,
  Clue,
  Guess,
  Player,
  Room,
  Round,
  TamperAction,
} from '@/lib/game/types'
import type { GameStore, RoundGuard } from './types'

/**
 * In-process store. Used by the test suite and by local dev when no Supabase
 * credentials are set, so the game is playable the moment you `npm run dev`.
 *
 * NOT viable in production: Vercel runs many isolated function instances, and
 * each would get its own empty Map. Set the Supabase env vars for anything
 * beyond one machine.
 */
class MemoryStore implements GameStore {
  private rooms = new Map<string, Room>()
  private codeIndex = new Map<string, string>()
  private players = new Map<string, Player>()
  private rounds = new Map<string, Round>()
  private clues = new Map<string, Clue[]>()
  private actions = new Map<string, TamperAction[]>()
  private guesses = new Map<string, Guess[]>()
  private challenges = new Map<string, Challenge>()
  private locks = new Map<string, Promise<unknown>>()

  private clone<T>(value: T): T {
    return structuredClone(value)
  }

  async createRoom(room: Room): Promise<Room> {
    this.rooms.set(room.id, this.clone(room))
    this.codeIndex.set(room.code, room.id)
    return this.clone(room)
  }

  async getRoomByCode(code: string): Promise<Room | null> {
    const id = this.codeIndex.get(code)
    if (!id) return null
    const room = this.rooms.get(id)
    return room ? this.clone(room) : null
  }

  async getRoomById(id: string): Promise<Room | null> {
    const room = this.rooms.get(id)
    return room ? this.clone(room) : null
  }

  async updateRoom(id: string, patch: Partial<Room>): Promise<Room> {
    const room = this.rooms.get(id)
    if (!room) throw new Error(`Room ${id} not found`)
    const next = { ...room, ...this.clone(patch) }
    this.rooms.set(id, next)
    return this.clone(next)
  }

  async addPlayer(player: Player): Promise<Player> {
    this.players.set(player.id, this.clone(player))
    return this.clone(player)
  }

  async getPlayer(id: string): Promise<Player | null> {
    const player = this.players.get(id)
    return player ? this.clone(player) : null
  }

  async listPlayers(roomId: string): Promise<Player[]> {
    return [...this.players.values()]
      .filter((p) => p.roomId === roomId)
      .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id))
      .map((p) => this.clone(p))
  }

  async updatePlayer(id: string, patch: Partial<Player>): Promise<Player> {
    const player = this.players.get(id)
    if (!player) throw new Error(`Player ${id} not found`)
    const next = { ...player, ...this.clone(patch) }
    this.players.set(id, next)
    return this.clone(next)
  }

  async removePlayer(id: string): Promise<void> {
    this.players.delete(id)
  }

  async createRound(round: Round): Promise<Round> {
    this.rounds.set(round.id, this.clone(round))
    return this.clone(round)
  }

  async getRound(id: string): Promise<Round | null> {
    const round = this.rounds.get(id)
    return round ? this.clone(round) : null
  }

  async getCurrentRound(roomId: string): Promise<Round | null> {
    const found = [...this.rounds.values()]
      .filter((r) => r.roomId === roomId)
      .sort((a, b) => b.roundNumber - a.roundNumber)[0]
    return found ? this.clone(found) : null
  }

  async listRounds(roomId: string): Promise<Round[]> {
    return [...this.rounds.values()]
      .filter((r) => r.roomId === roomId)
      .sort((a, b) => a.roundNumber - b.roundNumber)
      .map((r) => this.clone(r))
  }

  async updateRound(
    id: string,
    patch: Partial<Round>,
    expect?: RoundGuard,
  ): Promise<Round | null> {
    const round = this.rounds.get(id)
    if (!round) return null

    // Compare-and-set: somebody already moved this round on.
    if (expect) {
      if (expect.phase !== undefined && round.phase !== expect.phase) return null
      if (
        expect.cluesSubmitted !== undefined &&
        round.cluesSubmitted !== expect.cluesSubmitted
      ) {
        return null
      }
      if (
        expect.sabotageSubmitted !== undefined &&
        round.sabotageSubmitted !== expect.sabotageSubmitted
      ) {
        return null
      }
    }

    const next = { ...round, ...this.clone(patch) }
    this.rounds.set(id, next)
    return this.clone(next)
  }

  async replaceClues(roundId: string, clues: Clue[]): Promise<Clue[]> {
    this.clues.set(roundId, this.clone(clues))
    return this.clone(clues)
  }

  async listClues(roundId: string): Promise<Clue[]> {
    return this.clone(this.clues.get(roundId) ?? [])
  }

  async addActions(actions: TamperAction[]): Promise<TamperAction[]> {
    if (actions.length === 0) return []
    const roundId = actions[0].roundId
    const existing = this.actions.get(roundId) ?? []
    const next = [...existing, ...this.clone(actions)]
    this.actions.set(roundId, next)
    return this.clone(actions)
  }

  async listActions(roundId: string): Promise<TamperAction[]> {
    return this.clone(this.actions.get(roundId) ?? [])
  }

  async addGuess(guess: Guess): Promise<Guess> {
    const existing = this.guesses.get(guess.roundId) ?? []
    this.guesses.set(guess.roundId, [...existing, this.clone(guess)])
    return this.clone(guess)
  }

  async listGuesses(roundId: string): Promise<Guess[]> {
    return this.clone(this.guesses.get(roundId) ?? []).sort(
      (a, b) => a.attemptNumber - b.attemptNumber,
    )
  }

  async setChallenge(challenge: Challenge): Promise<Challenge> {
    this.challenges.set(challenge.roundId, this.clone(challenge))
    return this.clone(challenge)
  }

  async getChallenge(roundId: string): Promise<Challenge | null> {
    const found = this.challenges.get(roundId)
    return found ? this.clone(found) : null
  }

  /** Chain each room's mutations so read-modify-write sequences don't interleave. */
  async withRoomLock<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(roomId) ?? Promise.resolve()
    const next = previous.then(fn, fn)
    this.locks.set(
      roomId,
      next.catch(() => undefined),
    )
    return next
  }
}

/**
 * Survive Next.js dev hot-reloads, which re-evaluate modules and would
 * otherwise drop every in-flight game.
 */
const globalRef = globalThis as typeof globalThis & {
  __redactedMemoryStore?: MemoryStore
}

export function getMemoryStore(): GameStore {
  if (!globalRef.__redactedMemoryStore) {
    globalRef.__redactedMemoryStore = new MemoryStore()
  }
  return globalRef.__redactedMemoryStore
}

export function createMemoryStore(): GameStore {
  return new MemoryStore()
}
