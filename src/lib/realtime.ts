/**
 * The "this room changed" signal. The server sends it after each change, and
 * every phone in the room fetches its own view when it arrives.
 *
 * Both sides must use the same channel name, so both get it from here. They once
 * built it separately, with the room id on the server and the room code in the
 * browser, and no phone ever received the signal.
 *
 * The name uses the room id instead of the four-letter code because the code is
 * easy to guess.
 */
export function roomChannel(roomId: string): string {
  return `redacted:${roomId}`
}

export const ROOM_CHANGED = 'changed'
