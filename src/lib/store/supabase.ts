import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { resolveConfig } from '@/config/gameConfig'
import type {
  Challenge,
  Clue,
  Guess,
  Player,
  Room,
  Round,
  TamperAction,
  Team,
} from '@/lib/game/types'
import { ROOM_CHANGED, roomChannel } from '@/lib/realtime'
import type { GameStore, RoundGuard } from './types'

/**
 * Production store. Every call here runs with the service role key, which
 * bypasses RLS — that is the intended and only path to this data. This module
 * must never be imported from a client component; the `server-only` guard in
 * `./index.ts` enforces that at build time.
 */

type Row = Record<string, unknown>

function serviceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error(
      'Supabase store selected but NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are missing',
    )
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

// --- row <-> domain mapping -------------------------------------------------

function toRoom(row: Row): Room {
  return {
    id: row.id as string,
    code: row.code as string,
    hostId: row.host_id as string,
    status: row.status as Room['status'],
    preset: row.preset as Room['preset'],
    config: resolveConfig(row.config),
    createdAt: Number(row.created_at_ms),
    usedWords: (row.used_words as string[]) ?? [],
    scores: { red: Number(row.score_red), blue: Number(row.score_blue) },
    roundNumber: Number(row.round_number),
    totalRounds: Number(row.total_rounds),
    guessTurns: (row.guess_turns as Record<Team, number>) ?? { red: 0, blue: 0 },
    sabotageTurns: (row.sabotage_turns as Record<Team, number>) ?? { red: 0, blue: 0 },
  }
}

function fromRoom(patch: Partial<Room>): Row {
  const row: Row = {}
  if (patch.id !== undefined) row.id = patch.id
  if (patch.code !== undefined) row.code = patch.code
  if (patch.hostId !== undefined) row.host_id = patch.hostId
  if (patch.status !== undefined) row.status = patch.status
  if (patch.preset !== undefined) row.preset = patch.preset
  if (patch.config !== undefined) row.config = patch.config
  if (patch.createdAt !== undefined) row.created_at_ms = patch.createdAt
  if (patch.usedWords !== undefined) row.used_words = patch.usedWords
  if (patch.scores !== undefined) {
    row.score_red = patch.scores.red
    row.score_blue = patch.scores.blue
  }
  if (patch.roundNumber !== undefined) row.round_number = patch.roundNumber
  if (patch.totalRounds !== undefined) row.total_rounds = patch.totalRounds
  if (patch.guessTurns !== undefined) row.guess_turns = patch.guessTurns
  if (patch.sabotageTurns !== undefined) row.sabotage_turns = patch.sabotageTurns
  return row
}

function toPlayer(row: Row): Player {
  return {
    id: row.id as string,
    roomId: row.room_id as string,
    name: row.name as string,
    avatar: row.avatar as string,
    team: (row.team as Team | null) ?? null,
    isHost: Boolean(row.is_host),
    connected: Boolean(row.connected),
    lastSeen: Number(row.last_seen_ms),
    joinedAt: Number(row.joined_at_ms),
  }
}

function fromPlayer(patch: Partial<Player>): Row {
  const row: Row = {}
  if (patch.id !== undefined) row.id = patch.id
  if (patch.roomId !== undefined) row.room_id = patch.roomId
  if (patch.name !== undefined) row.name = patch.name
  if (patch.avatar !== undefined) row.avatar = patch.avatar
  if (patch.team !== undefined) row.team = patch.team
  if (patch.isHost !== undefined) row.is_host = patch.isHost
  if (patch.connected !== undefined) row.connected = patch.connected
  if (patch.lastSeen !== undefined) row.last_seen_ms = patch.lastSeen
  if (patch.joinedAt !== undefined) row.joined_at_ms = patch.joinedAt
  return row
}

function toRound(row: Row): Round {
  return {
    id: row.id as string,
    roomId: row.room_id as string,
    roundNumber: Number(row.round_number),
    guessingTeam: row.guessing_team as Team,
    clueGiverId: row.clue_giver_id as string,
    guesserId: row.guesser_id as string,
    leadSaboteurId: row.lead_saboteur_id as string,
    secretWord: row.secret_word as string,
    slotCount: Number(row.slot_count),
    phase: row.phase as Round['phase'],
    phaseDeadline: Number(row.phase_deadline_ms),
    isTiebreak: Boolean(row.is_tiebreak),
    cluesSubmitted: Boolean(row.clues_submitted),
    sabotageSubmitted: Boolean(row.sabotage_submitted),
    outcome: (row.outcome as Round['outcome']) ?? null,
    createdAt: Number(row.created_at_ms),
  }
}

function fromRound(patch: Partial<Round>): Row {
  const row: Row = {}
  if (patch.id !== undefined) row.id = patch.id
  if (patch.roomId !== undefined) row.room_id = patch.roomId
  if (patch.roundNumber !== undefined) row.round_number = patch.roundNumber
  if (patch.guessingTeam !== undefined) row.guessing_team = patch.guessingTeam
  if (patch.clueGiverId !== undefined) row.clue_giver_id = patch.clueGiverId
  if (patch.guesserId !== undefined) row.guesser_id = patch.guesserId
  if (patch.leadSaboteurId !== undefined) row.lead_saboteur_id = patch.leadSaboteurId
  if (patch.secretWord !== undefined) row.secret_word = patch.secretWord
  if (patch.slotCount !== undefined) row.slot_count = patch.slotCount
  if (patch.phase !== undefined) row.phase = patch.phase
  if (patch.phaseDeadline !== undefined) row.phase_deadline_ms = patch.phaseDeadline
  if (patch.isTiebreak !== undefined) row.is_tiebreak = patch.isTiebreak
  if (patch.cluesSubmitted !== undefined) row.clues_submitted = patch.cluesSubmitted
  if (patch.sabotageSubmitted !== undefined) {
    row.sabotage_submitted = patch.sabotageSubmitted
  }
  if (patch.outcome !== undefined) row.outcome = patch.outcome
  if (patch.createdAt !== undefined) row.created_at_ms = patch.createdAt
  return row
}

function toClue(row: Row): Clue {
  return {
    id: row.id as string,
    roundId: row.round_id as string,
    slotIndex: Number(row.slot_index),
    originalText: row.original_text as string,
    displayIndex: Number(row.display_index),
    displayedText: (row.displayed_text as string | null) ?? null,
    wasErased: Boolean(row.was_erased),
    wasSwapped: Boolean(row.was_swapped),
  }
}

function fromClue(clue: Clue): Row {
  return {
    id: clue.id,
    round_id: clue.roundId,
    slot_index: clue.slotIndex,
    original_text: clue.originalText,
    display_index: clue.displayIndex,
    displayed_text: clue.displayedText,
    was_erased: clue.wasErased,
    was_swapped: clue.wasSwapped,
  }
}

function toAction(row: Row): TamperAction {
  return {
    id: row.id as string,
    roundId: row.round_id as string,
    type: row.action_type as TamperAction['type'],
    payload: (row.payload as TamperAction['payload']) ?? null,
    createdAt: Number(row.created_at_ms),
  }
}

function toGuess(row: Row): Guess {
  return {
    id: row.id as string,
    roundId: row.round_id as string,
    text: row.text as string,
    attemptNumber: Number(row.attempt_number),
    correct: Boolean(row.correct),
    createdAt: Number(row.created_at_ms),
  }
}

function toChallenge(row: Row): Challenge {
  return {
    id: row.id as string,
    roundId: row.round_id as string,
    flaggedSlotIndex: Number(row.flagged_slot_index),
    successful: Boolean(row.successful),
    revealedOrder: (row.revealed_order as number[] | null) ?? null,
    revealedOriginal: (row.revealed_original as string | null) ?? null,
    createdAt: Number(row.created_at_ms),
  }
}

// --- store ------------------------------------------------------------------

const ROOMS = 'redacted_rooms'
const PLAYERS = 'redacted_players'
const ROUNDS = 'redacted_rounds'
const CLUES = 'redacted_clues'
const ACTIONS = 'redacted_actions'
const GUESSES = 'redacted_guesses'
const CHALLENGES = 'redacted_challenges'

class SupabaseStore implements GameStore {
  private db: SupabaseClient

  constructor() {
    this.db = serviceClient()
  }

  private async one<T>(
    promise: PromiseLike<{ data: Row | null; error: { message: string } | null }>,
    map: (row: Row) => T,
    context: string,
  ): Promise<T> {
    const { data, error } = await promise
    if (error) throw new Error(`${context}: ${error.message}`)
    if (!data) throw new Error(`${context}: no row returned`)
    return map(data)
  }

  async createRoom(room: Room): Promise<Room> {
    return this.one(
      this.db.from(ROOMS).insert(fromRoom(room)).select().single(),
      toRoom,
      'createRoom',
    )
  }

  async getRoomByCode(code: string): Promise<Room | null> {
    const { data, error } = await this.db
      .from(ROOMS)
      .select()
      .eq('code', code)
      .maybeSingle()
    if (error) throw new Error(`getRoomByCode: ${error.message}`)
    return data ? toRoom(data) : null
  }

  async getRoomById(id: string): Promise<Room | null> {
    const { data, error } = await this.db.from(ROOMS).select().eq('id', id).maybeSingle()
    if (error) throw new Error(`getRoomById: ${error.message}`)
    return data ? toRoom(data) : null
  }

  async updateRoom(id: string, patch: Partial<Room>): Promise<Room> {
    return this.one(
      this.db.from(ROOMS).update(fromRoom(patch)).eq('id', id).select().single(),
      toRoom,
      'updateRoom',
    )
  }

  async addPlayer(player: Player): Promise<Player> {
    return this.one(
      this.db.from(PLAYERS).insert(fromPlayer(player)).select().single(),
      toPlayer,
      'addPlayer',
    )
  }

  async getPlayer(id: string): Promise<Player | null> {
    const { data, error } = await this.db
      .from(PLAYERS)
      .select()
      .eq('id', id)
      .maybeSingle()
    if (error) throw new Error(`getPlayer: ${error.message}`)
    return data ? toPlayer(data) : null
  }

  async listPlayers(roomId: string): Promise<Player[]> {
    const { data, error } = await this.db
      .from(PLAYERS)
      .select()
      .eq('room_id', roomId)
      .order('joined_at_ms', { ascending: true })
    if (error) throw new Error(`listPlayers: ${error.message}`)
    return (data ?? []).map(toPlayer)
  }

  async updatePlayer(id: string, patch: Partial<Player>): Promise<Player> {
    return this.one(
      this.db.from(PLAYERS).update(fromPlayer(patch)).eq('id', id).select().single(),
      toPlayer,
      'updatePlayer',
    )
  }

  async removePlayer(id: string): Promise<void> {
    const { error } = await this.db.from(PLAYERS).delete().eq('id', id)
    if (error) throw new Error(`removePlayer: ${error.message}`)
  }

  async createRound(round: Round): Promise<Round> {
    return this.one(
      this.db.from(ROUNDS).insert(fromRound(round)).select().single(),
      toRound,
      'createRound',
    )
  }

  async getRound(id: string): Promise<Round | null> {
    const { data, error } = await this.db.from(ROUNDS).select().eq('id', id).maybeSingle()
    if (error) throw new Error(`getRound: ${error.message}`)
    return data ? toRound(data) : null
  }

  async getCurrentRound(roomId: string): Promise<Round | null> {
    const { data, error } = await this.db
      .from(ROUNDS)
      .select()
      .eq('room_id', roomId)
      .order('round_number', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) throw new Error(`getCurrentRound: ${error.message}`)
    return data ? toRound(data) : null
  }

  async listRounds(roomId: string): Promise<Round[]> {
    const { data, error } = await this.db
      .from(ROUNDS)
      .select()
      .eq('room_id', roomId)
      .order('round_number', { ascending: true })
    if (error) throw new Error(`listRounds: ${error.message}`)
    return (data ?? []).map(toRound)
  }

  /**
   * Compare-and-set. The guard becomes `eq(...)` clauses in the WHERE, so the
   * check happens inside the write itself and Postgres arbitrates. Two
   * simultaneous timer-expiry pings can never both advance the round — the
   * loser updates zero rows and gets `null` back.
   */
  async updateRound(
    id: string,
    patch: Partial<Round>,
    expect?: RoundGuard,
  ): Promise<Round | null> {
    let query = this.db.from(ROUNDS).update(fromRound(patch)).eq('id', id)
    if (expect?.phase !== undefined) query = query.eq('phase', expect.phase)
    if (expect?.cluesSubmitted !== undefined) {
      query = query.eq('clues_submitted', expect.cluesSubmitted)
    }
    if (expect?.sabotageSubmitted !== undefined) {
      query = query.eq('sabotage_submitted', expect.sabotageSubmitted)
    }

    const { data, error } = await query.select().maybeSingle()
    if (error) throw new Error(`updateRound: ${error.message}`)
    return data ? toRound(data) : null
  }

  async replaceClues(roundId: string, clues: Clue[]): Promise<Clue[]> {
    const { error: delError } = await this.db.from(CLUES).delete().eq('round_id', roundId)
    if (delError) throw new Error(`replaceClues(delete): ${delError.message}`)
    if (clues.length === 0) return []

    const { data, error } = await this.db.from(CLUES).insert(clues.map(fromClue)).select()
    if (error) throw new Error(`replaceClues(insert): ${error.message}`)
    return (data ?? []).map(toClue)
  }

  async listClues(roundId: string): Promise<Clue[]> {
    const { data, error } = await this.db
      .from(CLUES)
      .select()
      .eq('round_id', roundId)
      .order('slot_index', { ascending: true })
    if (error) throw new Error(`listClues: ${error.message}`)
    return (data ?? []).map(toClue)
  }

  async addActions(actions: TamperAction[]): Promise<TamperAction[]> {
    if (actions.length === 0) return []
    const { data, error } = await this.db
      .from(ACTIONS)
      .insert(
        actions.map((a) => ({
          id: a.id,
          round_id: a.roundId,
          action_type: a.type,
          payload: a.payload,
          created_at_ms: a.createdAt,
        })),
      )
      .select()
    if (error) throw new Error(`addActions: ${error.message}`)
    return (data ?? []).map(toAction)
  }

  async listActions(roundId: string): Promise<TamperAction[]> {
    const { data, error } = await this.db
      .from(ACTIONS)
      .select()
      .eq('round_id', roundId)
      .order('created_at_ms', { ascending: true })
    if (error) throw new Error(`listActions: ${error.message}`)
    return (data ?? []).map(toAction)
  }

  async addGuess(guess: Guess): Promise<Guess> {
    return this.one(
      this.db
        .from(GUESSES)
        .insert({
          id: guess.id,
          round_id: guess.roundId,
          text: guess.text,
          attempt_number: guess.attemptNumber,
          correct: guess.correct,
          created_at_ms: guess.createdAt,
        })
        .select()
        .single(),
      toGuess,
      'addGuess',
    )
  }

  async listGuesses(roundId: string): Promise<Guess[]> {
    const { data, error } = await this.db
      .from(GUESSES)
      .select()
      .eq('round_id', roundId)
      .order('attempt_number', { ascending: true })
    if (error) throw new Error(`listGuesses: ${error.message}`)
    return (data ?? []).map(toGuess)
  }

  async setChallenge(challenge: Challenge): Promise<Challenge> {
    return this.one(
      // Insert, never upsert: `round_id` is the primary key, so a second
      // challenge in the same round is rejected by the database rather than
      // silently overwriting the first one.
      this.db
        .from(CHALLENGES)
        .insert({
          id: challenge.id,
          round_id: challenge.roundId,
          flagged_slot_index: challenge.flaggedSlotIndex,
          successful: challenge.successful,
          revealed_order: challenge.revealedOrder,
          revealed_original: challenge.revealedOriginal,
          created_at_ms: challenge.createdAt,
        })
        .select()
        .single(),
      toChallenge,
      'setChallenge',
    )
  }

  async getChallenge(roundId: string): Promise<Challenge | null> {
    const { data, error } = await this.db
      .from(CHALLENGES)
      .select()
      .eq('round_id', roundId)
      .maybeSingle()
    if (error) throw new Error(`getChallenge: ${error.message}`)
    return data ? toChallenge(data) : null
  }

  /**
   * No lock. Correctness comes from the compare-and-set in `updateRound` plus
   * the idempotency flags on the round, which is the right trade in a
   * serverless environment where a cross-instance mutex would need its own
   * infrastructure.
   */
  async withRoomLock<T>(_roomId: string, fn: () => Promise<T>): Promise<T> {
    return fn()
  }

  /**
   * Tell every phone in the room that something changed. The message carries no
   * game data. Each phone then fetches its own view, so nobody receives anything
   * they should not see.
   */
  async notify(roomId: string): Promise<void> {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key) return

    try {
      await fetch(`${url}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          messages: [
            { topic: roomChannel(roomId), event: ROOM_CHANGED, payload: { at: Date.now() } },
          ],
        }),
      })
    } catch {
      // Best effort. Clients poll as well, so a dropped nudge costs latency,
      // never correctness.
    }
  }
}

let cached: SupabaseStore | null = null

export function getSupabaseStore(): GameStore {
  if (!cached) cached = new SupabaseStore()
  return cached
}
