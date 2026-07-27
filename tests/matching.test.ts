import { describe, expect, it } from 'vitest'
import { guessMatches, normalizeGuess } from '@/lib/game/matching'

const tolerant = { pluralTolerance: true }
const strict = { pluralTolerance: false }

describe('normalizeGuess', () => {
  it('lowercases, trims, and strips punctuation', () => {
    expect(normalizeGuess('  Volcano!  ')).toBe('volcano')
    expect(normalizeGuess('LIGHTHOUSE')).toBe('lighthouse')
  })

  it('drops a leading article', () => {
    expect(normalizeGuess('a volcano')).toBe('volcano')
    expect(normalizeGuess('The Lighthouse')).toBe('lighthouse')
    expect(normalizeGuess('an avalanche')).toBe('avalanche')
  })

  it('keeps an article that is part of the word', () => {
    expect(normalizeGuess('anchor')).toBe('anchor')
    expect(normalizeGuess('theatre')).toBe('theatre')
  })
})

describe('guessMatches — exact', () => {
  it('matches case-insensitively and trimmed', () => {
    expect(guessMatches('  VoLcAnO ', 'volcano', tolerant)).toBe(true)
  })

  it('rejects a different word', () => {
    expect(guessMatches('mountain', 'volcano', tolerant)).toBe(false)
  })

  it('rejects empty input', () => {
    expect(guessMatches('   ', 'volcano', tolerant)).toBe(false)
  })
})

describe('guessMatches — plural tolerance', () => {
  // The case called out by name in the spec.
  it.each(['volcano', 'volcanos', 'volcanoes', 'Volcanoes'])(
    '%s matches volcano',
    (guess) => {
      expect(guessMatches(guess, 'volcano', tolerant)).toBe(true)
    },
  )

  it.each([
    ['dogs', 'dog'],
    ['berries', 'berry'],
    ['knives', 'knife'],
    ['leaves', 'leaf'],
    ['boxes', 'box'],
    ['churches', 'church'],
    ['dishes', 'dish'],
    ['buses', 'bus'],
    ['glasses', 'glass'],
    ['potatoes', 'potato'],
  ])('%s matches %s', (guess, answer) => {
    expect(guessMatches(guess, answer, tolerant)).toBe(true)
  })

  it('matches in the other direction too — singular guess, plural answer', () => {
    expect(guessMatches('volcano', 'volcanoes', tolerant)).toBe(true)
  })

  it('does not strip -us or -is, so cactus stays cactus', () => {
    expect(guessMatches('cactu', 'cactus', tolerant)).toBe(false)
    expect(guessMatches('cactus', 'cactus', tolerant)).toBe(true)
  })

  it('still rejects genuinely different words', () => {
    expect(guessMatches('volcanic', 'volcano', tolerant)).toBe(false)
    expect(guessMatches('lighthouses', 'lighthorse', tolerant)).toBe(false)
  })
})

describe('guessMatches — tolerance disabled', () => {
  it('requires an exact match once pluralTolerance is off', () => {
    expect(guessMatches('volcanoes', 'volcano', strict)).toBe(false)
    expect(guessMatches('volcano', 'volcano', strict)).toBe(true)
  })

  it('still normalizes case and whitespace', () => {
    expect(guessMatches('  Volcano ', 'volcano', strict)).toBe(true)
  })
})
