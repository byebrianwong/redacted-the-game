import type { Avatar } from './avatars'

/**
 * The four players on the `/solo/CODE` page, in the order they join. The first
 * one is the host. The server alternates teams as people join, so this order
 * gives Ana and Cara to Red, and Ben and Dan to Blue.
 */
export const SOLO_PLAYERS: readonly { name: string; avatar: Avatar }[] = [
  { name: 'Ana', avatar: '🕵️' },
  { name: 'Ben', avatar: '🦊' },
  { name: 'Cara', avatar: '🐙' },
  { name: 'Dan', avatar: '🦉' },
]
