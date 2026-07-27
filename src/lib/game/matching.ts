/**
 * Guess matching.
 *
 * Deliberately generous. The design target is Guessers winning 60-70% of
 * rounds, and losing a round to a typo or to "volcanoes" vs "volcano" is the
 * least fun way to lose. Generosity here can only ever help the Guessing Team,
 * and no two words in the curated pool are close enough for this to create a
 * false match between distinct secret words.
 */

/** Lowercase, strip punctuation, collapse whitespace, drop a leading article. */
export function normalizeGuess(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  // "a volcano" / "the lighthouse" -> the noun. No secret word begins with an
  // article, so this can never collide with a different word in the pool.
  return cleaned.replace(/^(?:a|an|the)\s+/, '')
}

/**
 * All singular candidates for a possibly-plural English word.
 * Returns the word itself plus any plausible singular forms.
 */
function singularCandidates(word: string): string[] {
  const out = [word]

  if (word.length > 3 && word.endsWith('ies')) {
    out.push(word.slice(0, -3) + 'y') // berries -> berry
  }
  if (word.length > 3 && word.endsWith('ves')) {
    out.push(word.slice(0, -3) + 'f') // leaves -> leaf
    out.push(word.slice(0, -3) + 'fe') // knives -> knife
  }
  if (word.length > 3 && /(?:ch|sh|s|x|z)es$/.test(word)) {
    out.push(word.slice(0, -2)) // boxes -> box, churches -> church
  }
  if (word.length > 3 && word.endsWith('oes')) {
    out.push(word.slice(0, -2)) // volcanoes -> volcano
  }
  // Plain trailing -s, but not -ss (glass) and not -us/-is (cactus, iris).
  if (word.length > 2 && /s$/.test(word) && !/(?:ss|us|is)$/.test(word)) {
    out.push(word.slice(0, -1)) // volcanos -> volcano, dogs -> dog
  }

  return out
}

/** The set of forms a word may be written as, for tolerant comparison. */
export function wordForms(word: string): Set<string> {
  return new Set(singularCandidates(word).filter(Boolean))
}

export interface MatchOptions {
  pluralTolerance: boolean
}

/** Does `guess` count as naming `secretWord`? */
export function guessMatches(
  guess: string,
  secretWord: string,
  options: MatchOptions,
): boolean {
  const g = normalizeGuess(guess)
  const s = normalizeGuess(secretWord)

  if (!g || !s) return false
  if (g === s) return true
  if (!options.pluralTolerance) return false

  const gForms = wordForms(g)
  for (const form of wordForms(s)) {
    if (gForms.has(form)) return true
  }
  return false
}
