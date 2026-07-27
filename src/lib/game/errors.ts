export type GameErrorCode =
  | 'room_not_found'
  | 'room_full'
  | 'game_already_started'
  | 'not_host'
  | 'not_your_role'
  | 'wrong_phase'
  | 'invalid_input'
  | 'no_round'
  | 'cannot_start'
  | 'already_submitted'
  | 'no_attempts_left'
  | 'challenge_spent'
  | 'player_not_found'

const STATUS: Record<GameErrorCode, number> = {
  room_not_found: 404,
  room_full: 409,
  game_already_started: 409,
  not_host: 403,
  not_your_role: 403,
  wrong_phase: 409,
  invalid_input: 400,
  no_round: 409,
  cannot_start: 409,
  already_submitted: 409,
  no_attempts_left: 409,
  challenge_spent: 409,
  player_not_found: 404,
}

export class GameError extends Error {
  code: GameErrorCode
  status: number

  constructor(code: GameErrorCode, message: string) {
    super(message)
    this.name = 'GameError'
    this.code = code
    this.status = STATUS[code]
  }
}

export function gameError(code: GameErrorCode, message: string): GameError {
  return new GameError(code, message)
}
