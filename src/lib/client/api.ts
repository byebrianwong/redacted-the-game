'use client'

import { loadSeat } from './session'

export class ApiError extends Error {
  code: string
  status: number
  details?: Record<number, string>

  constructor(message: string, code: string, status: number, details?: Record<number, string>) {
    super(message)
    this.code = code
    this.status = status
    this.details = details
  }
}

async function request<T>(
  path: string,
  init: RequestInit & { code?: string } = {},
): Promise<T> {
  const { code, ...rest } = init
  const seat = loadSeat(code)

  const response = await fetch(path, {
    ...rest,
    headers: {
      'content-type': 'application/json',
      ...(seat ? { 'x-player-token': seat.token } : {}),
      ...rest.headers,
    },
  })

  const body = await response.json().catch(() => null)

  if (!response.ok) {
    throw new ApiError(
      body?.error ?? 'Something went wrong.',
      body?.code ?? 'unknown',
      response.status,
      body?.details,
    )
  }

  return body as T
}

export const api = {
  get: <T,>(path: string, code?: string) => request<T>(path, { method: 'GET', code }),
  post: <T,>(path: string, body: unknown, code?: string) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body), code }),
}
