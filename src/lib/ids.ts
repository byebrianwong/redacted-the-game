/**
 * Uses the Web Crypto global rather than node:crypto so this module stays
 * importable from client components — `normalizeRoomCode` is needed by the
 * join form, and a node:crypto import would drag the whole thing server-side.
 */
export function newId(): string {
  return globalThis.crypto.randomUUID()
}

/**
 * Room-code alphabet: A-Z minus I and O, which people confuse with 1 and 0 when
 * reading a code aloud across a room — the only way this code is ever shared.
 */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'

/** Four letters is 331,776 codes, plenty for concurrent party games. */
const CODE_LENGTH = 4

/** Not exhaustive — just enough that a table of eight doesn't get a bad one. */
const BLOCKED = new Set([
  'ARSE',
  'CUNT',
  'DAMN',
  'DICK',
  'FUCK',
  'HELL',
  'JIZZ',
  'PISS',
  'SHIT',
  'SLUT',
  'TWAT',
  'WANK',
])

export function generateRoomCode(random: () => number = Math.random): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = ''
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]
    }
    if (!BLOCKED.has(code)) return code
  }
  return 'ZZZZ'
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH)
}
