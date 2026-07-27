/**
 * The round engine. Every state transition in the game happens in this file and
 * nowhere else, so there is exactly one place where "can this player do this
 * right now?" is decided.
 *
 * Two invariants hold throughout:
 *
 *   IDEMPOTENT — every submission checks a `*Submitted` flag or an attempt
 *   count before it writes, so a double-tap or a retried request is a no-op
 *   rather than a second guess.
 *
 *   PHASE-CHECKED — transitions go through `store.updateRound(..., expectPhase)`,
 *   a compare-and-set. Two clients pinging "the deadline passed" at the same
 *   instant cannot both advance the round; the loser's update matches zero rows
 *   and it quietly does nothing.
 */

import {
  DEFAULT_PRESET,
  PRESETS,
  resolveConfig,
  type GameConfig,
  type PresetName,
} from '@/config/gameConfig'
import { WORDS, wordsForDifficulties } from '@/data/words'
import { generateRoomCode, newId } from '@/lib/ids'
import type { GameStore } from '@/lib/store/types'
import { gameError } from './errors'
import { guessMatches } from './matching'
import { applyTamper, validateSabotage, type DraftAction } from './sabotage'
import { assignRoles, pickSlotCount, teamRoster, canStartGame } from './rotation'
import { scoreRound, totalRoundsFor } from './scoring'
import type {
  Challenge,
  Clue,
  Guess,
  Phase,
  Player,
  Room,
  Round,
  TamperAction,
  Team,
} from './types'
import { otherTeam, sabotageTeamOf } from './types'
import { slotIndexOfDisplay } from './view'
import { validateClueSet } from './validation'

/**
 * A player is shown as "Lost" after this long without a heartbeat.
 *
 * Generous on purpose. People put their phone face-down between their turns,
 * and a backgrounded browser tab gets its timers throttled hard — a tab that is
 * polling every 1.2s in the foreground may not fire for a minute once it is
 * hidden. Anything tighter marks half the table as disconnected mid-game.
 */
export const HEARTBEAT_TIMEOUT_MS = 45_000

/**
 * How long the host has to be gone before the room is handed to someone else.
 *
 * Deliberately much longer than the timeout above, because promotion is
 * permanent: the original host does not get the room back when they return. A
 * locked screen should never cost somebody the host controls, so this waits
 * until they are properly gone rather than briefly away.
 */
export const HOST_GRACE_MS = 120_000

export const MAX_PLAYERS = 10

export interface Deps {
  store: GameStore
  now: () => number
  random: () => number
}

export function defaultDeps(store: GameStore): Deps {
  return { store, now: () => Date.now(), random: () => Math.random() }
}

// ---------------------------------------------------------------------------
// Rooms and lobby
// ---------------------------------------------------------------------------

export async function createRoom(
  deps: Deps,
  { name, avatar, preset = DEFAULT_PRESET }: { name: string; avatar: string; preset?: PresetName },
): Promise<{ room: Room; player: Player }> {
  const { store, now, random } = deps
  const cleanName = sanitizeName(name)

  let code = generateRoomCode(random)
  for (let i = 0; i < 10 && (await store.getRoomByCode(code)); i++) {
    code = generateRoomCode(random)
  }

  const roomId = newId()
  const playerId = newId()
  const timestamp = now()

  const room: Room = {
    id: roomId,
    code,
    hostId: playerId,
    status: 'lobby',
    preset,
    config: PRESETS[preset] ?? PRESETS[DEFAULT_PRESET],
    createdAt: timestamp,
    usedWords: [],
    scores: { red: 0, blue: 0 },
    roundNumber: 0,
    totalRounds: 0,
    guessTurns: { red: 0, blue: 0 },
    sabotageTurns: { red: 0, blue: 0 },
  }

  const player: Player = {
    id: playerId,
    roomId,
    name: cleanName,
    avatar,
    team: 'red',
    isHost: true,
    connected: true,
    lastSeen: timestamp,
    joinedAt: timestamp,
  }

  await store.createRoom(room)
  await store.addPlayer(player)
  return { room, player }
}

export async function joinRoom(
  deps: Deps,
  { code, name, avatar }: { code: string; name: string; avatar: string },
): Promise<{ room: Room; player: Player }> {
  const { store, now } = deps
  const room = await store.getRoomByCode(code)
  if (!room) throw gameError('room_not_found', 'No room with that code.')
  if (room.status !== 'lobby') {
    throw gameError('game_already_started', 'That game has already started.')
  }

  const players = await store.listPlayers(room.id)
  if (players.length >= MAX_PLAYERS) {
    throw gameError('room_full', `That room is full (${MAX_PLAYERS} players max).`)
  }

  // Keep teams even as people trickle in.
  const red = players.filter((p) => p.team === 'red').length
  const blue = players.filter((p) => p.team === 'blue').length

  const timestamp = now()
  const player: Player = {
    id: newId(),
    roomId: room.id,
    name: sanitizeName(name),
    avatar,
    team: red <= blue ? 'red' : 'blue',
    isHost: false,
    connected: true,
    lastSeen: timestamp,
    joinedAt: timestamp,
  }

  await store.addPlayer(player)
  await store.notify?.(room.id)
  return { room, player }
}

export async function setTeams(
  deps: Deps,
  { roomId, actorId, assignment }: {
    roomId: string
    actorId: string
    assignment: Record<string, Team>
  },
): Promise<void> {
  const { store } = deps
  const room = await requireRoom(store, roomId)
  await requireHost(store, room, actorId)
  if (room.status !== 'lobby') {
    throw gameError('game_already_started', 'Teams are locked once the game starts.')
  }

  const players = await store.listPlayers(roomId)
  for (const player of players) {
    const team = assignment[player.id]
    if (team && team !== player.team) {
      await store.updatePlayer(player.id, { team })
    }
  }
  await store.notify?.(roomId)
}

export async function setPreset(
  deps: Deps,
  { roomId, actorId, preset }: { roomId: string; actorId: string; preset: PresetName },
): Promise<Room> {
  const { store } = deps
  const room = await requireRoom(store, roomId)
  await requireHost(store, room, actorId)
  if (room.status !== 'lobby') {
    throw gameError('game_already_started', 'Settings are locked once the game starts.')
  }
  if (!PRESETS[preset]) throw gameError('invalid_input', 'Unknown preset.')

  const updated = await store.updateRoom(roomId, { preset, config: PRESETS[preset] })
  await store.notify?.(roomId)
  return updated
}

export async function heartbeat(deps: Deps, playerId: string): Promise<void> {
  const { store, now } = deps
  const player = await store.getPlayer(playerId)
  if (!player) return
  if (!player.connected || now() - player.lastSeen > 5_000) {
    await store.updatePlayer(playerId, { lastSeen: now(), connected: true })
  }
}

/**
 * Fold missed heartbeats into `connected`, and hand the room to someone else if
 * the host has gone. Runs on every state read, which is often enough to keep
 * the lobby honest without a background job.
 */
export async function reconcilePresence(deps: Deps, room: Room): Promise<Player[]> {
  const { store, now } = deps
  const players = await store.listPlayers(room.id)
  const timestamp = now()
  const result: Player[] = []

  for (const player of players) {
    const alive = timestamp - player.lastSeen <= HEARTBEAT_TIMEOUT_MS
    if (alive !== player.connected) {
      result.push(await store.updatePlayer(player.id, { connected: alive }))
    } else {
      result.push(player)
    }
  }

  const host = result.find((p) => p.id === room.hostId)
  const hostGone = !host || timestamp - host.lastSeen > HOST_GRACE_MS
  if (hostGone) {
    // Auto-promote the longest-connected player.
    const heir = result
      .filter((p) => p.connected)
      .sort((a, b) => a.joinedAt - b.joinedAt)[0]
    if (heir && heir.id !== room.hostId) {
      await store.updateRoom(room.id, { hostId: heir.id })
      room.hostId = heir.id
      for (const p of result) {
        const shouldBeHost = p.id === heir.id
        if (p.isHost !== shouldBeHost) {
          await store.updatePlayer(p.id, { isHost: shouldBeHost })
          p.isHost = shouldBeHost
        }
      }
    }
  }

  return result
}

// ---------------------------------------------------------------------------
// Starting the game
// ---------------------------------------------------------------------------

export async function startGame(
  deps: Deps,
  { roomId, actorId }: { roomId: string; actorId: string },
): Promise<Round> {
  const { store } = deps
  return store.withRoomLock(roomId, async () => {
    const room = await requireRoom(store, roomId)
    await requireHost(store, room, actorId)
    if (room.status !== 'lobby') {
      throw gameError('game_already_started', 'The game is already running.')
    }

    const players = await store.listPlayers(roomId)
    const check = canStartGame(players)
    if (!check.ok) throw gameError('cannot_start', check.message ?? 'Cannot start.')

    const teamSizes = {
      red: players.filter((p) => p.team === 'red' && p.connected).length,
      blue: players.filter((p) => p.team === 'blue' && p.connected).length,
    }

    await store.updateRoom(roomId, {
      status: 'playing',
      totalRounds: totalRoundsFor(teamSizes, room.config),
      roundNumber: 0,
      scores: { red: 0, blue: 0 },
      guessTurns: { red: 0, blue: 0 },
      sabotageTurns: { red: 0, blue: 0 },
      usedWords: [],
    })

    const round = await beginRound(deps, roomId, { isTiebreak: false })
    await store.notify?.(roomId)
    return round
  })
}

/** Create the next round and drop it into DEAL. */
async function beginRound(
  deps: Deps,
  roomId: string,
  { isTiebreak }: { isTiebreak: boolean },
): Promise<Round> {
  const { store, now, random } = deps
  const room = await requireRoom(store, roomId)
  const players = await store.listPlayers(roomId)

  const roundNumber = room.roundNumber + 1
  // Teams simply alternate. Round 1 guesses red, round 2 blue, and so on.
  const guessingTeam: Team = roundNumber % 2 === 1 ? 'red' : 'blue'
  const sabotageTeam = otherTeam(guessingTeam)

  const guessers = teamRoster(players, guessingTeam).filter((p) => p.connected)
  const saboteurs = teamRoster(players, sabotageTeam).filter((p) => p.connected)

  // Fall back to disconnected players rather than deadlocking the game.
  const guessPool = guessers.length ? guessers : teamRoster(players, guessingTeam)
  const sabPool = saboteurs.length ? saboteurs : teamRoster(players, sabotageTeam)

  const roles = assignRoles({
    guessers: guessPool,
    saboteurs: sabPool,
    guessTurn: room.guessTurns[guessingTeam],
    sabotageTurn: room.sabotageTurns[sabotageTeam],
  })

  const secretWord = pickWord(room, random)
  const slotCount = isTiebreak
    ? room.config.tiebreakSlotCount
    : pickSlotCount(room.config, random)

  const round: Round = {
    id: newId(),
    roomId,
    roundNumber,
    guessingTeam,
    ...roles,
    secretWord,
    slotCount,
    phase: 'deal',
    phaseDeadline: now() + room.config.timers.deal,
    isTiebreak,
    cluesSubmitted: false,
    sabotageSubmitted: false,
    outcome: null,
    createdAt: now(),
  }

  await store.createRound(round)
  await store.updateRoom(roomId, {
    roundNumber,
    usedWords: [...room.usedWords, secretWord],
    guessTurns: {
      ...room.guessTurns,
      [guessingTeam]: room.guessTurns[guessingTeam] + 1,
    },
    sabotageTurns: {
      ...room.sabotageTurns,
      [sabotageTeam]: room.sabotageTurns[sabotageTeam] + 1,
    },
  })

  return round
}

function pickWord(room: Room, random: () => number): string {
  const pool = wordsForDifficulties(room.config.wordPool)
  const source = pool.length ? pool : WORDS
  // No repeats within a session; if the pool runs dry, start it over.
  const fresh = source.filter((w) => !room.usedWords.includes(w.word))
  const candidates = fresh.length ? fresh : source
  return candidates[Math.floor(random() * candidates.length)].word
}

// ---------------------------------------------------------------------------
// Phase transitions
// ---------------------------------------------------------------------------

function deadlineFor(config: GameConfig, phase: Phase, now: number): number {
  switch (phase) {
    case 'deal':
      return now + config.timers.deal
    case 'clues':
      return now + config.timers.clues
    case 'sabotage':
      return now + config.timers.sabotage
    case 'guess':
      return now + config.timers.guess
    case 'reveal':
      return now + config.timers.reveal
    default:
      return now
  }
}

/**
 * Move a round to `next`, but only if it is still in `from`. Returns null when
 * somebody else got there first — the caller should treat that as success.
 */
async function transition(
  deps: Deps,
  round: Round,
  from: Phase,
  next: Phase,
  extra: Partial<Round> = {},
): Promise<Round | null> {
  const { store, now } = deps
  const room = await requireRoom(store, round.roomId)
  return store.updateRound(
    round.id,
    { phase: next, phaseDeadline: deadlineFor(room.config, next, now()), ...extra },
    { phase: from },
  )
}

/**
 * Timer expiry and host override. Safe to call from anywhere, at any time, as
 * often as you like: it does nothing unless the current phase is genuinely due
 * to end. This is what "no cron needed" means — every request and every client
 * countdown hitting zero pokes this, and the compare-and-set sorts out the rest.
 */
export async function advancePhase(
  deps: Deps,
  { roomId, force = false }: { roomId: string; force?: boolean },
): Promise<void> {
  const { store, now } = deps
  await store.withRoomLock(roomId, async () => {
    const room = await requireRoom(store, roomId)
    if (room.status !== 'playing') return

    const round = await store.getCurrentRound(roomId)
    if (!round) return
    if (!force && now() < round.phaseDeadline) return

    switch (round.phase) {
      case 'deal':
        await transition(deps, round, 'deal', 'clues')
        break

      case 'clues':
        // Nothing arrived from the Clue-giver. Minimum viable round: the
        // Saboteurs win it outright without ever acting.
        await forfeitRound(deps, round)
        break

      case 'sabotage':
        // Timer expiry is an automatic PASS — and a PASS is indistinguishable
        // from a deliberate one, which is exactly the intent.
        await resolveSabotage(deps, round, [{ type: 'pass', payload: null }])
        break

      case 'guess':
        await finishRound(deps, round)
        break

      case 'reveal':
        await startNextRoundOrEnd(deps, room)
        break

      default:
        break
    }

    await store.notify?.(roomId)
  })
}

async function forfeitRound(deps: Deps, round: Round): Promise<void> {
  const { store } = deps
  const room = await requireRoom(store, round.roomId)

  const outcome = scoreRound({
    config: room.config,
    guessingTeam: round.guessingTeam,
    guesses: [],
    challenge: null,
    actionTypes: [],
    forfeited: true,
  })

  const moved = await transition(deps, round, 'clues', 'reveal', { outcome })
  if (!moved) return
  await applyOutcome(deps, room, outcome)
}

// ---------------------------------------------------------------------------
// Phase 2 — CLUES
// ---------------------------------------------------------------------------

export async function submitClues(
  deps: Deps,
  { roomId, playerId, clues, lenient = false }: {
    roomId: string
    playerId: string
    clues: string[]
    /**
     * Set by the client's automatic submit when the clock runs out. In lenient
     * mode an illegal clue is dropped rather than rejecting the whole
     * submission — at the buzzer, three good clues beat a forfeited round.
     */
    lenient?: boolean
  },
): Promise<{ accepted: string[]; errors: Record<number, string> }> {
  const { store } = deps
  return store.withRoomLock(roomId, async () => {
    const round = await requireRound(store, roomId)
    if (round.phase !== 'clues') {
      throw gameError('wrong_phase', 'The clue phase has ended.')
    }
    if (round.clueGiverId !== playerId) {
      throw gameError('not_your_role', 'Only the Clue-giver can submit clues.')
    }
    if (round.cluesSubmitted) {
      throw gameError('already_submitted', 'Clues are already in.')
    }

    const raws = Array.from({ length: round.slotCount }, (_, i) => clues[i] ?? '')
    const { accepted, errors } = validateClueSet(raws, round.secretWord)

    // Reject the whole submission if anything the player actually typed is
    // illegal, so they get a chance to fix it while the clock is still running.
    if (!lenient && Object.keys(errors).length > 0) {
      throw Object.assign(gameError('invalid_input', 'Some clues are not allowed.'), {
        details: errors,
      })
    }

    // Atomically claim the clue submission. Guarding on `cluesSubmitted: false`
    // as well as the phase means a double-tap cannot write two clue sets.
    const claimed = await store.updateRound(
      round.id,
      { cluesSubmitted: true },
      { phase: 'clues', cluesSubmitted: false },
    )
    if (!claimed) throw gameError('already_submitted', 'Clues are already in.')

    if (accepted.length === 0) {
      await forfeitRoundFromClues(deps, round)
      return { accepted: [], errors: {} }
    }

    // Stored untampered: displayed == original, display order == authoring
    // order. The Saboteurs' submission is what rewrites these.
    const stored: Clue[] = accepted.map((c, i) => ({
      id: newId(),
      roundId: round.id,
      slotIndex: c.slotIndex,
      originalText: c.text,
      displayIndex: i,
      displayedText: c.text,
      wasErased: false,
      wasSwapped: false,
    }))

    // Clues land while the round is still in CLUES, where no Saboteur payload
    // includes them. Only then does the phase move.
    await store.replaceClues(round.id, stored)
    await transition(deps, round, 'clues', 'sabotage')
    await store.notify?.(roomId)

    return { accepted: accepted.map((a) => a.text), errors: {} }
  })
}

async function forfeitRoundFromClues(deps: Deps, round: Round): Promise<void> {
  const { store } = deps
  const room = await requireRoom(store, round.roomId)
  const outcome = scoreRound({
    config: room.config,
    guessingTeam: round.guessingTeam,
    guesses: [],
    challenge: null,
    actionTypes: [],
    forfeited: true,
  })
  const moved = await transition(deps, round, 'clues', 'reveal', {
    outcome,
    cluesSubmitted: true,
  })
  if (!moved) return
  await applyOutcome(deps, room, outcome)
}

// ---------------------------------------------------------------------------
// Phase 3 — SABOTAGE
// ---------------------------------------------------------------------------

export async function submitSabotage(
  deps: Deps,
  { roomId, playerId, actions }: {
    roomId: string
    playerId: string
    actions: DraftAction[]
  },
): Promise<void> {
  const { store } = deps
  await store.withRoomLock(roomId, async () => {
    const round = await requireRound(store, roomId)
    if (round.phase !== 'sabotage') {
      throw gameError('wrong_phase', 'The sabotage phase has ended.')
    }
    if (round.leadSaboteurId !== playerId) {
      throw gameError('not_your_role', 'Only the Lead Saboteur submits the action.')
    }
    if (round.sabotageSubmitted) {
      throw gameError('already_submitted', 'Your action is already locked in.')
    }
    await resolveSabotage(deps, round, actions)
    await store.notify?.(roomId)
  })
}

async function resolveSabotage(
  deps: Deps,
  round: Round,
  drafts: DraftAction[],
): Promise<void> {
  const { store, now } = deps
  const room = await requireRoom(store, round.roomId)
  const existing = await store.listClues(round.id)

  const authored = existing.map((c) => ({ slotIndex: c.slotIndex, text: c.originalText }))

  const validation = validateSabotage(drafts, {
    clues: authored,
    enabledTools: room.config.enabledTools,
    maxActions: room.config.tamperToolsPerRound,
  })
  if (!validation.ok || !validation.actions) {
    throw gameError('invalid_input', validation.message ?? 'Invalid sabotage.')
  }

  const actions: TamperAction[] = validation.actions.map((a) => ({
    id: newId(),
    roundId: round.id,
    type: a.type,
    payload: a.payload as TamperAction['payload'],
    createdAt: now(),
  }))

  const idBySlot = new Map(existing.map((c) => [c.slotIndex, c.id]))
  const tampered = applyTamper(
    round.id,
    authored,
    actions,
    (slotIndex) => idBySlot.get(slotIndex) ?? newId(),
  )

  // Claim the resolution before writing anything. Guarding on
  // `sabotageSubmitted: false` is what stops a Lead Saboteur's submit and a
  // simultaneous timer expiry from both recording an action.
  const claimed = await store.updateRound(
    round.id,
    { sabotageSubmitted: true },
    { phase: 'sabotage', sabotageSubmitted: false },
  )
  if (!claimed) return

  // Order matters. The tampered clues are written while the round is still in
  // SABOTAGE — a phase in which the Guessing Team's payload contains no clues
  // at all. Moving to GUESS first would open a window, however brief, where a
  // Guesser could fetch state and receive the *pre-tamper* clue list.
  await store.addActions(actions)
  await store.replaceClues(round.id, tampered)
  await transition(deps, round, 'sabotage', 'guess')
}

// ---------------------------------------------------------------------------
// Phase 4 — GUESS
// ---------------------------------------------------------------------------

export async function submitGuess(
  deps: Deps,
  { roomId, playerId, text }: { roomId: string; playerId: string; text: string },
): Promise<{ correct: boolean; attemptNumber: number; exhausted: boolean }> {
  const { store, now } = deps
  return store.withRoomLock(roomId, async () => {
    const round = await requireRound(store, roomId)
    const room = await requireRoom(store, roomId)

    if (round.phase !== 'guess') throw gameError('wrong_phase', 'Guessing has ended.')
    if (round.guesserId !== playerId) {
      throw gameError('not_your_role', 'Only the Guesser submits guesses.')
    }
    if (!text.trim()) throw gameError('invalid_input', 'Type a guess first.')

    const previous = await store.listGuesses(round.id)
    if (previous.length >= room.config.guessAttempts) {
      throw gameError('no_attempts_left', 'No guesses left.')
    }
    if (previous.some((g) => g.correct)) {
      throw gameError('wrong_phase', 'You already got it.')
    }

    const attemptNumber = previous.length + 1
    const correct = guessMatches(text, round.secretWord, {
      pluralTolerance: room.config.pluralTolerance,
    })

    const guess: Guess = {
      id: newId(),
      roundId: round.id,
      text: text.trim(),
      attemptNumber,
      correct,
      createdAt: now(),
    }
    await store.addGuess(guess)

    const exhausted = attemptNumber >= room.config.guessAttempts
    if (correct || exhausted) {
      await finishRound(deps, round)
    }

    await store.notify?.(roomId)
    return { correct, attemptNumber, exhausted }
  })
}

export async function submitChallenge(
  deps: Deps,
  { roomId, playerId, displayIndex }: {
    roomId: string
    playerId: string
    displayIndex: number
  },
): Promise<Challenge> {
  const { store, now } = deps
  return store.withRoomLock(roomId, async () => {
    const round = await requireRound(store, roomId)
    const room = await requireRoom(store, roomId)

    if (round.phase !== 'guess') throw gameError('wrong_phase', 'Too late to challenge.')
    if (round.guesserId !== playerId) {
      throw gameError('not_your_role', 'Only the Guesser can challenge.')
    }
    if (room.config.challengesPerRound < 1) {
      throw gameError('challenge_spent', 'Challenges are disabled in this game.')
    }
    if (await store.getChallenge(round.id)) {
      throw gameError('challenge_spent', 'You have already used your challenge.')
    }

    const clues = await store.listClues(round.id)
    const slotIndex = slotIndexOfDisplay(clues, displayIndex)
    if (slotIndex === null) throw gameError('invalid_input', 'No clue in that position.')

    const actions = await store.listActions(round.id)
    const swap = actions.find(
      (a) =>
        a.type === 'swap' &&
        (a.payload as { slotIndex: number } | null)?.slotIndex === slotIndex,
    )
    const reorder = actions.find((a) => a.type === 'reorder')

    let successful = false
    let revealedOriginal: string | null = null
    let revealedOrder: number[] | null = null

    if (swap) {
      // Caught the swap. Reveal what was really written there.
      successful = true
      revealedOriginal = clues.find((c) => c.slotIndex === slotIndex)?.originalText ?? null
    } else if (reorder) {
      // Flagging any clue is enough to expose a reorder.
      successful = true
      revealedOrder = [...clues].sort((a, b) => a.slotIndex - b.slotIndex).map((c) => c.slotIndex)
    }

    const challenge: Challenge = {
      id: newId(),
      roundId: round.id,
      flaggedSlotIndex: slotIndex,
      successful,
      revealedOrder,
      revealedOriginal,
      createdAt: now(),
    }

    await store.setChallenge(challenge)
    await store.notify?.(roomId)
    return challenge
  })
}

// ---------------------------------------------------------------------------
// Phase 5 — REVEAL and beyond
// ---------------------------------------------------------------------------

async function finishRound(deps: Deps, round: Round): Promise<void> {
  const { store } = deps
  const room = await requireRoom(store, round.roomId)

  const guesses = await store.listGuesses(round.id)
  const challenge = await store.getChallenge(round.id)
  const actions = await store.listActions(round.id)

  const outcome = scoreRound({
    config: room.config,
    guessingTeam: round.guessingTeam,
    guesses,
    challenge,
    actionTypes: actions.length ? actions.map((a) => a.type) : ['pass'],
  })

  const moved = await transition(deps, round, 'guess', 'reveal', { outcome })
  if (!moved) return
  await applyOutcome(deps, room, outcome)
}

async function applyOutcome(
  deps: Deps,
  room: Room,
  outcome: { delta: Record<Team, number> },
): Promise<void> {
  const { store } = deps
  const fresh = await requireRoom(store, room.id)
  await store.updateRoom(room.id, {
    scores: {
      red: fresh.scores.red + outcome.delta.red,
      blue: fresh.scores.blue + outcome.delta.blue,
    },
  })
}

async function startNextRoundOrEnd(deps: Deps, room: Room): Promise<void> {
  const { store } = deps
  const fresh = await requireRoom(store, room.id)
  const round = await store.getCurrentRound(room.id)
  if (!round) return

  const regulationDone = fresh.roundNumber >= fresh.totalRounds
  const tied = fresh.scores.red === fresh.scores.blue

  // Claim the transition out of REVEAL. Whoever wins this compare-and-set is
  // the only caller that may create the next round, so a room full of clients
  // all pinging "the reveal timer expired" produces exactly one new round.
  const claimed = await store.updateRound(round.id, { phase: 'game_over' }, { phase: 'reveal' })
  if (!claimed) return

  if (regulationDone && !tied) {
    await store.updateRoom(room.id, { status: 'finished' })
    return
  }

  // Regulation is over but it is level: sudden death, a 3-clue deal, repeated
  // until somebody is actually ahead.
  await beginRound(deps, room.id, { isTiebreak: regulationDone && tied })
}

// ---------------------------------------------------------------------------
// Host controls for a stuck round
// ---------------------------------------------------------------------------

/** Host escape hatch when the Clue-giver or Guesser has dropped mid-phase. */
export async function skipRound(
  deps: Deps,
  { roomId, actorId }: { roomId: string; actorId: string },
): Promise<void> {
  const { store } = deps
  await store.withRoomLock(roomId, async () => {
    const room = await requireRoom(store, roomId)
    await requireHost(store, room, actorId)
    const round = await store.getCurrentRound(roomId)
    if (!round || round.phase === 'reveal' || round.phase === 'game_over') return

    // A skipped round scores nothing for anyone. Nobody should profit from a
    // dropped connection.
    const outcome = scoreRound({
      config: room.config,
      guessingTeam: round.guessingTeam,
      guesses: [],
      challenge: null,
      actionTypes: ['pass'],
      forfeited: true,
    })
    const zeroed = { ...outcome, awards: [], delta: { red: 0, blue: 0 } }

    await store.updateRound(round.id, {
      phase: 'reveal',
      phaseDeadline: deps.now() + room.config.timers.reveal,
      outcome: zeroed,
    })
    await store.notify?.(roomId)
  })
}

/**
 * Reassign the Clue-giver or Guesser mid-round to someone still connected,
 * rather than burning the round entirely.
 */
export async function reassignRole(
  deps: Deps,
  { roomId, actorId, role, playerId }: {
    roomId: string
    actorId: string
    role: 'clue_giver' | 'guesser' | 'lead_saboteur'
    playerId: string
  },
): Promise<void> {
  const { store } = deps
  await store.withRoomLock(roomId, async () => {
    const room = await requireRoom(store, roomId)
    await requireHost(store, room, actorId)
    const round = await store.getCurrentRound(roomId)
    if (!round) throw gameError('no_round', 'No round in progress.')

    const target = await store.getPlayer(playerId)
    if (!target || target.roomId !== roomId) {
      throw gameError('player_not_found', 'That player is not in this room.')
    }

    const needsTeam =
      role === 'lead_saboteur' ? sabotageTeamOf(round) : round.guessingTeam
    if (target.team !== needsTeam) {
      throw gameError('invalid_input', 'That player is on the wrong team for that role.')
    }

    const key =
      role === 'clue_giver'
        ? 'clueGiverId'
        : role === 'guesser'
          ? 'guesserId'
          : 'leadSaboteurId'

    await store.updateRound(round.id, { [key]: playerId } as Partial<Round>)
    await store.notify?.(roomId)
  })
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function sanitizeName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ').slice(0, 16)
  return trimmed || 'Anonymous'
}

async function requireRoom(store: GameStore, roomId: string): Promise<Room> {
  const room = await store.getRoomById(roomId)
  if (!room) throw gameError('room_not_found', 'Room not found.')
  return { ...room, config: resolveConfig(room.config) }
}

async function requireRound(store: GameStore, roomId: string): Promise<Round> {
  const round = await store.getCurrentRound(roomId)
  if (!round) throw gameError('no_round', 'No round in progress.')
  return round
}

async function requireHost(store: GameStore, room: Room, actorId: string): Promise<void> {
  if (room.hostId !== actorId) {
    throw gameError('not_host', 'Only the host can do that.')
  }
  const player = await store.getPlayer(actorId)
  if (!player || player.roomId !== room.id) {
    throw gameError('not_host', 'Only the host can do that.')
  }
}
