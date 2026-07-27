import { describe, expect, it } from 'vitest'
import { validateClue, validateClueSet } from '@/lib/game/validation'

describe('validateClue — shape', () => {
  it('accepts a single lowercase word', () => {
    const result = validateClue('lava', { secretWord: 'volcano' })
    expect(result.ok).toBe(true)
    expect(result.normalized).toBe('lava')
  })

  it('normalizes case and surrounding whitespace', () => {
    expect(validateClue('  LAVA  ', { secretWord: 'volcano' }).normalized).toBe('lava')
  })

  it.each([
    ['two words', 'not_single_word'],
    ['hyphen-ated', 'not_single_word'],
    ['digits123', 'not_single_word'],
    ['a', 'too_short'],
    ['', 'empty'],
    ['supercalifragilisticexpialidocious', 'too_long'],
  ])('rejects %s', (input, reason) => {
    const result = validateClue(input, { secretWord: 'volcano' })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe(reason)
  })
})

describe('validateClue — secret word rules', () => {
  it('rejects the secret word itself, whatever the casing', () => {
    expect(validateClue('volcano', { secretWord: 'volcano' }).reason).toBe(
      'is_secret_word',
    )
    expect(validateClue('VOLCANO', { secretWord: 'volcano' }).reason).toBe(
      'is_secret_word',
    )
  })

  it('rejects a superstring containing the secret word', () => {
    expect(validateClue('volcanoes', { secretWord: 'volcano' }).reason).toBe(
      'contains_secret_word',
    )
    expect(validateClue('lighthouses', { secretWord: 'lighthouse' }).reason).toBe(
      'contains_secret_word',
    )
  })

  it('rejects a fragment of the secret word', () => {
    expect(validateClue('light', { secretWord: 'lighthouse' }).reason).toBe(
      'part_of_secret_word',
    )
    expect(validateClue('house', { secretWord: 'lighthouse' }).reason).toBe(
      'part_of_secret_word',
    )
  })

  it('allows an unrelated word that merely shares letters', () => {
    expect(validateClue('lantern', { secretWord: 'lighthouse' }).ok).toBe(true)
  })
})

describe('validateClue — duplicates', () => {
  it('rejects a repeat of an existing clue', () => {
    const result = validateClue('lava', {
      secretWord: 'volcano',
      existing: ['ash', 'lava'],
    })
    expect(result.reason).toBe('duplicate')
  })

  it('compares duplicates case-insensitively', () => {
    expect(
      validateClue('LAVA', { secretWord: 'volcano', existing: ['lava'] }).reason,
    ).toBe('duplicate')
  })
})

describe('validateClue — no secret word supplied', () => {
  // This is the Saboteurs' SWAP input: they never receive the secret word, so
  // the only checks available are shape and duplication.
  it('validates shape without a secret word', () => {
    expect(validateClue('mongoose').ok).toBe(true)
    expect(validateClue('two words').ok).toBe(false)
  })
})

describe('validateClueSet', () => {
  it('accepts a full set and preserves slot indices', () => {
    const { accepted, errors } = validateClueSet(['lava', 'ash', 'erupt'], 'volcano')
    expect(errors).toEqual({})
    expect(accepted).toEqual([
      { slotIndex: 0, text: 'lava' },
      { slotIndex: 1, text: 'ash' },
      { slotIndex: 2, text: 'erupt' },
    ])
  })

  it('forfeits empty slots without treating them as errors', () => {
    const { accepted, errors } = validateClueSet(['lava', '', '  '], 'volcano')
    expect(errors).toEqual({})
    expect(accepted).toEqual([{ slotIndex: 0, text: 'lava' }])
  })

  it('keeps the original slot index when an earlier slot is blank', () => {
    const { accepted } = validateClueSet(['', 'ash'], 'volcano')
    expect(accepted).toEqual([{ slotIndex: 1, text: 'ash' }])
  })

  it('reports per-slot errors', () => {
    const { accepted, errors } = validateClueSet(['lava', 'volcano', 'ash'], 'volcano')
    expect(Object.keys(errors)).toEqual(['1'])
    expect(accepted.map((a) => a.text)).toEqual(['lava', 'ash'])
  })

  it('catches a duplicate against an earlier accepted clue', () => {
    const { errors } = validateClueSet(['lava', 'lava'], 'volcano')
    expect(errors[1]).toBeDefined()
  })
})
