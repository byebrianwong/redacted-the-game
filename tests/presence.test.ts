/**
 * Presence and host handover.
 *
 * These numbers matter more than they look. Marking someone disconnected is
 * cosmetic, but promoting a new host is permanent — the original host does not
 * get the room back — so a phone that is merely face-down must not trigger it.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import {
  createRoom,
  joinRoom,
  reconcilePresence,
  heartbeat,
  type Deps,
} from '@/lib/game/engine'
import { PRACTICE_CONFIG, STANDARD_CONFIG } from '@/config/gameConfig'
import { createMemoryStore } from '@/lib/store/memory'
import type { GameStore } from '@/lib/store/types'

// Rooms created below use the default preset, so these are the live thresholds.
const HEARTBEAT_TIMEOUT_MS = STANDARD_CONFIG.presence.heartbeatTimeout
const HOST_GRACE_MS = STANDARD_CONFIG.presence.hostGrace

let store: GameStore
let clock: number
let deps: Deps

function makeDeps(): Deps {
  return { store, now: () => clock, random: () => 0.5 }
}

async function setup() {
  const { room } = await createRoom(deps, { name: 'Ana', avatar: '🕵️' })
  // Stagger the joins. Rotation and host inheritance both order by joinedAt,
  // so identical timestamps would make "longest-connected" a coin flip on UUID.
  for (const name of ['Ben', 'Cara']) {
    clock += 1_000
    await joinRoom(deps, { code: room.code, name, avatar: '🦊' })
  }
  return room
}

/** Look players up by name — never by array position. */
async function byName(roomId: string) {
  const players = await store.listPlayers(roomId)
  const find = (name: string) => players.find((p) => p.name === name)!
  return { ana: find('Ana'), ben: find('Ben'), cara: find('Cara') }
}

beforeEach(() => {
  store = createMemoryStore()
  clock = 1_000_000
  deps = makeDeps()
})

describe('reconcilePresence', () => {
  it('leaves everyone connected while they keep polling', async () => {
    const room = await setup()
    clock += 3_000
    const players = await reconcilePresence(deps, room)
    expect(players.every((p) => p.connected)).toBe(true)
  })

  it('marks a player lost once they pass the heartbeat timeout', async () => {
    const room = await setup()
    clock += HEARTBEAT_TIMEOUT_MS + 1_000
    const players = await reconcilePresence(deps, room)
    expect(players.every((p) => !p.connected)).toBe(true)
  })

  it('brings a player back as soon as they poll again', async () => {
    const room = await setup()
    const { ana } = await byName(room.id)

    clock += HEARTBEAT_TIMEOUT_MS + 1_000
    await reconcilePresence(deps, room)
    expect((await store.getPlayer(ana.id))!.connected).toBe(false)

    await heartbeat(deps, ana.id)
    const players = await reconcilePresence(deps, room)
    expect(players.find((p) => p.id === ana.id)!.connected).toBe(true)
  })
})

describe('host handover', () => {
  it('keeps the host through a backgrounded tab', async () => {
    const room = await setup()
    const { ana, ben, cara } = await byName(room.id)

    // Ana's phone is face-down: long enough to look disconnected, nowhere near
    // long enough to lose the room.
    clock += HEARTBEAT_TIMEOUT_MS + 5_000
    await heartbeat(deps, ben.id)
    await heartbeat(deps, cara.id)

    const after = await reconcilePresence(deps, room)
    expect(after.find((p) => p.id === ana.id)!.connected).toBe(false)
    expect((await store.getRoomById(room.id))!.hostId).toBe(ana.id)
  })

  it('hands the room over once the host is properly gone', async () => {
    const room = await setup()
    const { ana, ben, cara } = await byName(room.id)

    clock += HOST_GRACE_MS + 1_000
    await heartbeat(deps, ben.id)
    await heartbeat(deps, cara.id)

    await reconcilePresence(deps, room)
    const updated = await store.getRoomById(room.id)
    expect(updated!.hostId).not.toBe(ana.id)
    // Longest-connected player inherits, which is Ben — he joined before Cara.
    expect(updated!.hostId).toBe(ben.id)
    expect((await store.getPlayer(ben.id))!.isHost).toBe(true)
    expect((await store.getPlayer(ana.id))!.isHost).toBe(false)
  })

  it('does not hand the room to someone who is also gone', async () => {
    const room = await setup()
    const { cara } = await byName(room.id)

    // Everyone has been away a long time except Cara, who just polled.
    clock += HOST_GRACE_MS + 1_000
    await heartbeat(deps, cara.id)

    await reconcilePresence(deps, room)
    expect((await store.getRoomById(room.id))!.hostId).toBe(cara.id)
  })
})

describe('practice preset — one person, four browser tabs', () => {
  /**
   * The scenario this preset exists for: every seat but the visible one is a
   * hidden tab whose timers the browser has throttled or frozen. Under the
   * Standard thresholds those seats go Lost, which does not merely grey out an
   * avatar — `beginRound` picks roles from connected players only, so it would
   * silently reassign who clue-gives.
   */
  async function practiceRoom() {
    const { room } = await createRoom(deps, {
      name: 'Ana',
      avatar: '🕵️',
      preset: 'practice',
    })
    for (const name of ['Ben', 'Cara', 'Dan']) {
      clock += 1_000
      await joinRoom(deps, { code: room.code, name, avatar: '🦊' })
    }
    return (await store.getRoomById(room.id))!
  }

  it('keeps silent tabs connected well past the Standard timeout', async () => {
    const room = await practiceRoom()
    expect(room.config.presence.heartbeatTimeout).toBe(
      PRACTICE_CONFIG.presence.heartbeatTimeout,
    )

    // Five minutes of silence — long dead under Standard, fine here.
    clock += 5 * 60_000
    const players = await reconcilePresence(deps, room)
    expect(players.every((p) => p.connected)).toBe(true)
    expect(clock - room.createdAt).toBeGreaterThan(HEARTBEAT_TIMEOUT_MS)
  })

  it('leaves the host in place across a long solo session', async () => {
    const room = await practiceRoom()
    const hostBefore = room.hostId

    clock += 12 * 60_000 // past Standard's host grace, inside Practice's
    await reconcilePresence(deps, room)

    expect((await store.getRoomById(room.id))!.hostId).toBe(hostBefore)
  })

  it('still eventually drops a genuinely abandoned tab', async () => {
    const room = await practiceRoom()
    clock += PRACTICE_CONFIG.presence.heartbeatTimeout + 60_000
    const players = await reconcilePresence(deps, room)
    expect(players.every((p) => !p.connected)).toBe(true)
  })
})
