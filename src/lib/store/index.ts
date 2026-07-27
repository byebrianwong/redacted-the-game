import 'server-only'

import type { GameStore } from './types'
import { getMemoryStore } from './memory'

export type { GameStore } from './types'

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
  )
}

let cached: GameStore | null = null

/**
 * Supabase when it is configured, in-memory otherwise.
 *
 * The fallback is what makes `npm run dev` work on a fresh clone with no
 * credentials, and what lets the integration test drive a whole round with no
 * database. It is single-process only — on Vercel each function instance would
 * get its own empty store, so production needs the env vars set.
 */
export function getStore(): GameStore {
  if (cached) return cached

  if (isSupabaseConfigured()) {
    // Required lazily so the Supabase client is never constructed (and its env
    // vars never demanded) in the memory-store path.
    const { getSupabaseStore } = require('./supabase') as typeof import('./supabase')
    cached = getSupabaseStore()
  } else {
    cached = getMemoryStore()
  }

  return cached
}
