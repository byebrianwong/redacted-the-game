/**
 * Clue and swap-word validation. Runs on the client for instant feedback and
 * again on the server, which is the only copy that counts — the client is not
 * trusted and, in the SWAP case, the client validating against the secret word
 * is impossible anyway (Saboteurs never receive it).
 */

export const MIN_CLUE_LENGTH = 2
export const MAX_CLUE_LENGTH = 20

export type ClueRejection =
  | 'empty'
  | 'not_single_word'
  | 'too_short'
  | 'too_long'
  | 'is_secret_word'
  | 'contains_secret_word'
  | 'part_of_secret_word'
  | 'duplicate'

export interface ClueValidation {
  ok: boolean
  reason?: ClueRejection
  message?: string
  /** Canonical stored form: lowercased and trimmed. */
  normalized: string
}

const REJECTION_MESSAGES: Record<ClueRejection, string> = {
  empty: 'Write a word.',
  not_single_word: 'One word only — letters, no spaces or hyphens.',
  too_short: `At least ${MIN_CLUE_LENGTH} letters.`,
  too_long: `At most ${MAX_CLUE_LENGTH} letters.`,
  is_secret_word: "That's the word itself.",
  contains_secret_word: 'That contains the secret word.',
  part_of_secret_word: "That's a piece of the secret word.",
  duplicate: 'You already used that clue.',
}

function reject(reason: ClueRejection, normalized: string): ClueValidation {
  return { ok: false, reason, message: REJECTION_MESSAGES[reason], normalized }
}

export interface ValidateClueOptions {
  /**
   * Omit when the validator has no business knowing the word — i.e. the
   * client-side check on the Saboteurs' SWAP input. The server always passes it.
   */
  secretWord?: string
  /** Other clue words already in play. Compared case-insensitively. */
  existing?: readonly string[]
}

export function validateClue(
  raw: string,
  { secretWord, existing = [] }: ValidateClueOptions = {},
): ClueValidation {
  const normalized = raw.trim().toLowerCase()

  if (!normalized) return reject('empty', normalized)
  if (!/^[a-z]+$/.test(normalized)) return reject('not_single_word', normalized)
  if (normalized.length < MIN_CLUE_LENGTH) return reject('too_short', normalized)
  if (normalized.length > MAX_CLUE_LENGTH) return reject('too_long', normalized)

  if (secretWord) {
    const secret = secretWord.trim().toLowerCase()
    if (normalized === secret) return reject('is_secret_word', normalized)
    // Superstring: "lighthouses" gives away "lighthouse".
    if (normalized.includes(secret)) {
      return reject('contains_secret_word', normalized)
    }
    // Substring: "light" gives away half of "lighthouse".
    if (secret.includes(normalized)) {
      return reject('part_of_secret_word', normalized)
    }
  }

  if (existing.some((e) => e.trim().toLowerCase() === normalized)) {
    return reject('duplicate', normalized)
  }

  return { ok: true, normalized }
}

/** Validate a full set of authored clues, allowing blanks (which are forfeited). */
export function validateClueSet(
  raws: readonly string[],
  secretWord: string,
): { accepted: { slotIndex: number; text: string }[]; errors: Record<number, string> } {
  const accepted: { slotIndex: number; text: string }[] = []
  const errors: Record<number, string> = {}

  raws.forEach((raw, slotIndex) => {
    // Empty slots are forfeited, not errors — the timer may have run out.
    if (!raw || !raw.trim()) return

    const result = validateClue(raw, {
      secretWord,
      existing: accepted.map((a) => a.text),
    })

    if (result.ok) {
      accepted.push({ slotIndex, text: result.normalized })
    } else {
      errors[slotIndex] = result.message ?? 'Invalid clue.'
    }
  })

  return { accepted, errors }
}
