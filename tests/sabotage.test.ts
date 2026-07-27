import { describe, expect, it } from 'vitest'
import { applyTamper, validateSabotage } from '@/lib/game/sabotage'
import type { TamperAction } from '@/lib/game/types'

const clues = [
  { slotIndex: 0, text: 'lava' },
  { slotIndex: 1, text: 'ash' },
  { slotIndex: 2, text: 'erupt' },
]

const opts = {
  clues,
  enabledTools: ['erase', 'swap', 'reorder'] as const,
  maxActions: 1,
}

const makeId = (slot: number) => `clue-${slot}`
const apply = (actions: Pick<TamperAction, 'type' | 'payload'>[]) =>
  applyTamper('round-1', clues, actions, makeId)

describe('validateSabotage', () => {
  it('treats an empty action list as PASS', () => {
    const result = validateSabotage([], opts)
    expect(result.ok).toBe(true)
    expect(result.actions).toEqual([{ type: 'pass', payload: null }])
  })

  it('accepts an erase on a real slot', () => {
    expect(validateSabotage([{ type: 'erase', payload: { slotIndex: 1 } }], opts).ok).toBe(
      true,
    )
  })

  it('rejects an erase on a slot that does not exist', () => {
    const result = validateSabotage([{ type: 'erase', payload: { slotIndex: 9 } }], opts)
    expect(result.reason).toBe('unknown_slot')
  })

  it('normalizes a swap word to lowercase', () => {
    const result = validateSabotage(
      [{ type: 'swap', payload: { slotIndex: 0, word: '  MONGOOSE ' } }],
      opts,
    )
    expect(result.ok).toBe(true)
    expect(result.actions?.[0].payload).toEqual({ slotIndex: 0, word: 'mongoose' })
  })

  it('rejects a swap word that duplicates an existing clue', () => {
    const result = validateSabotage(
      [{ type: 'swap', payload: { slotIndex: 0, word: 'ash' } }],
      opts,
    )
    expect(result.reason).toBe('duplicate_word')
  })

  it('rejects a multi-word swap', () => {
    const result = validateSabotage(
      [{ type: 'swap', payload: { slotIndex: 0, word: 'two words' } }],
      opts,
    )
    expect(result.reason).toBe('invalid_word')
  })

  it('rejects a reorder that changes nothing', () => {
    const result = validateSabotage([{ type: 'reorder', payload: { order: [0, 1, 2] } }], opts)
    expect(result.reason).toBe('order_unchanged')
  })

  it('rejects a reorder that is not a permutation', () => {
    expect(
      validateSabotage([{ type: 'reorder', payload: { order: [0, 0, 1] } }], opts).reason,
    ).toBe('bad_permutation')
    expect(
      validateSabotage([{ type: 'reorder', payload: { order: [0, 1] } }], opts).reason,
    ).toBe('bad_permutation')
  })

  it('rejects a tool that is disabled for this game', () => {
    const result = validateSabotage([{ type: 'swap', payload: { slotIndex: 0, word: 'x' } }], {
      ...opts,
      enabledTools: ['erase'],
    })
    expect(result.reason).toBe('tool_disabled')
  })

  it('enforces the tamper tool budget', () => {
    const two = [
      { type: 'erase' as const, payload: { slotIndex: 0 } },
      { type: 'reorder' as const, payload: { order: [2, 1, 0] } },
    ]
    expect(validateSabotage(two, opts).reason).toBe('too_many_actions')
    expect(validateSabotage(two, { ...opts, maxActions: 2 }).ok).toBe(true)
  })

  it('refuses to spend two tools on the same slot', () => {
    const result = validateSabotage(
      [
        { type: 'erase', payload: { slotIndex: 0 } },
        { type: 'swap', payload: { slotIndex: 0, word: 'mongoose' } },
      ],
      { ...opts, maxActions: 2 },
    )
    expect(result.reason).toBe('slot_already_tampered')
  })
})

describe('applyTamper — ERASE', () => {
  it('blanks the displayed text but keeps the original server-side', () => {
    const result = apply([{ type: 'erase', payload: { slotIndex: 1 } }])
    const erased = result.find((c) => c.slotIndex === 1)!
    expect(erased.displayedText).toBeNull()
    expect(erased.wasErased).toBe(true)
    expect(erased.originalText).toBe('ash')
  })

  it('leaves the slot in place so the Guesser sees a gap where a clue was', () => {
    const result = apply([{ type: 'erase', payload: { slotIndex: 1 } }])
    expect(result.map((c) => c.displayIndex)).toEqual([0, 1, 2])
    expect(result.map((c) => c.displayedText)).toEqual(['lava', null, 'erupt'])
  })
})

describe('applyTamper — SWAP', () => {
  it('renders identically to an honest clue', () => {
    const result = apply([{ type: 'swap', payload: { slotIndex: 0, word: 'mongoose' } }])
    const swapped = result.find((c) => c.slotIndex === 0)!
    expect(swapped.displayedText).toBe('mongoose')
    expect(swapped.wasSwapped).toBe(true)
    expect(swapped.originalText).toBe('lava')
  })
})

describe('applyTamper — REORDER', () => {
  it('rewrites display positions only', () => {
    const result = apply([{ type: 'reorder', payload: { order: [2, 0, 1] } }])
    expect(result.map((c) => c.displayedText)).toEqual(['erupt', 'lava', 'ash'])
    // Authoring order is untouched — that is what a challenge reveals.
    expect(result.map((c) => c.originalText).sort()).toEqual(['ash', 'erupt', 'lava'])
  })
})

describe('applyTamper — PASS', () => {
  it('changes nothing at all', () => {
    const result = apply([{ type: 'pass', payload: null }])
    expect(result.map((c) => c.displayedText)).toEqual(['lava', 'ash', 'erupt'])
    expect(result.every((c) => !c.wasErased && !c.wasSwapped)).toBe(true)
  })
})

describe('applyTamper — multiple tools', () => {
  it('applies slot edits before reordering, whatever order they arrive in', () => {
    const result = apply([
      { type: 'reorder', payload: { order: [2, 1, 0] } },
      { type: 'erase', payload: { slotIndex: 0 } },
    ])
    // slot 2 'erupt', slot 1 'ash', slot 0 erased
    expect(result.map((c) => c.displayedText)).toEqual(['erupt', 'ash', null])
  })
})
