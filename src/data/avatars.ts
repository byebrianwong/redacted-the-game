/** Avatar options. Fixed list so the server can reject anything else. */
export const AVATARS = [
  '🕵️',
  '🦊',
  '🐙',
  '🦉',
  '🐺',
  '🦡',
  '🐍',
  '🦅',
  '🐈‍⬛',
  '🦈',
  '🦂',
  '🐊',
  '🎩',
  '🕶️',
  '🧣',
  '☂️',
  '🔦',
  '📻',
  '🗝️',
  '🧨',
] as const

export type Avatar = (typeof AVATARS)[number]

export function isAvatar(value: unknown): value is Avatar {
  return typeof value === 'string' && (AVATARS as readonly string[]).includes(value)
}

export const DEFAULT_AVATAR: Avatar = '🕵️'
