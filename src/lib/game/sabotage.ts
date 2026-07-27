/**
 * Applying tamper actions to a set of authored clues.
 *
 * Slot-level edits (ERASE, SWAP) are applied first, then ordering edits
 * (REORDER). That ordering makes multi-tool rounds (Cutthroat) compose
 * predictably: you erase a slot and then shuffle, never the reverse.
 */

import type {
  AuthoredClue,
  Clue,
  ErasePayload,
  ReorderPayload,
  SwapPayload,
  TamperAction,
  TamperActionType,
} from './types'
import { validateClue } from './validation'

export type SabotageRejection =
  | 'unknown_slot'
  | 'slot_already_tampered'
  | 'bad_permutation'
  | 'order_unchanged'
  | 'invalid_word'
  | 'duplicate_word'
  | 'tool_disabled'
  | 'too_many_actions'
  | 'duplicate_tool'

export interface SabotageValidation {
  ok: boolean
  reason?: SabotageRejection
  message?: string
}

const MESSAGES: Record<SabotageRejection, string> = {
  unknown_slot: 'That clue slot does not exist.',
  slot_already_tampered: 'You already tampered with that clue.',
  bad_permutation: 'That reordering is not a valid arrangement.',
  order_unchanged: 'A reorder has to actually change the order.',
  invalid_word: 'One word only — letters, no spaces or hyphens.',
  duplicate_word: 'That word is already one of the clues.',
  tool_disabled: 'That tool is not enabled in this game.',
  too_many_actions: 'You have used all your tamper tools this round.',
  duplicate_tool: 'You can only use each tool once per round.',
}

function fail(reason: SabotageRejection): SabotageValidation {
  return { ok: false, reason, message: MESSAGES[reason] }
}

export interface DraftAction {
  type: TamperActionType
  payload: unknown
}

export interface ValidateSabotageOptions {
  clues: readonly AuthoredClue[]
  enabledTools: readonly Exclude<TamperActionType, 'pass'>[]
  maxActions: number
}

/**
 * Validate a proposed set of tamper actions against the round's clues.
 * Returns the normalized actions on success.
 */
export function validateSabotage(
  drafts: readonly DraftAction[],
  { clues, enabledTools, maxActions }: ValidateSabotageOptions,
): SabotageValidation & { actions?: DraftAction[] } {
  const real = drafts.filter((d) => d.type !== 'pass')
  if (real.length === 0) return { ok: true, actions: [{ type: 'pass', payload: null }] }
  if (real.length > maxActions) return fail('too_many_actions')

  const seenTools = new Set<TamperActionType>()
  const touchedSlots = new Set<number>()
  const slotIndices = new Set(clues.map((c) => c.slotIndex))
  const normalized: DraftAction[] = []

  for (const draft of real) {
    if (seenTools.has(draft.type)) return fail('duplicate_tool')
    seenTools.add(draft.type)

    if (!enabledTools.includes(draft.type as Exclude<TamperActionType, 'pass'>)) {
      return fail('tool_disabled')
    }

    if (draft.type === 'erase') {
      const payload = draft.payload as ErasePayload
      if (!payload || !slotIndices.has(payload.slotIndex)) return fail('unknown_slot')
      if (touchedSlots.has(payload.slotIndex)) return fail('slot_already_tampered')
      touchedSlots.add(payload.slotIndex)
      normalized.push({ type: 'erase', payload: { slotIndex: payload.slotIndex } })
      continue
    }

    if (draft.type === 'swap') {
      const payload = draft.payload as SwapPayload
      if (!payload || !slotIndices.has(payload.slotIndex)) return fail('unknown_slot')
      if (touchedSlots.has(payload.slotIndex)) return fail('slot_already_tampered')

      // Saboteurs never see the secret word, so it is not passed here. The
      // swapped word is allowed to be the secret word — that is their gamble,
      // and it would hand the round to the Guesser.
      const check = validateClue(payload.word, {
        existing: clues.map((c) => c.text),
      })
      if (!check.ok) {
        return fail(check.reason === 'duplicate' ? 'duplicate_word' : 'invalid_word')
      }

      touchedSlots.add(payload.slotIndex)
      normalized.push({
        type: 'swap',
        payload: { slotIndex: payload.slotIndex, word: check.normalized },
      })
      continue
    }

    if (draft.type === 'reorder') {
      const payload = draft.payload as ReorderPayload
      const order = payload?.order
      if (!Array.isArray(order) || order.length !== clues.length) {
        return fail('bad_permutation')
      }
      const unique = new Set(order)
      if (unique.size !== order.length || [...unique].some((i) => !slotIndices.has(i))) {
        return fail('bad_permutation')
      }

      const original = clues.map((c) => c.slotIndex).sort((a, b) => a - b)
      if (order.every((slot, i) => slot === original[i])) return fail('order_unchanged')

      normalized.push({ type: 'reorder', payload: { order: [...order] } })
      continue
    }

    return fail('tool_disabled')
  }

  return { ok: true, actions: normalized }
}

const APPLY_ORDER: Record<TamperActionType, number> = {
  erase: 0,
  swap: 0,
  reorder: 1,
  pass: 2,
}

/**
 * Produce the post-tamper clue records. `originalText` and the `was*` flags stay
 * on the server; only `displayedText` and `displayIndex` ever reach a Guesser.
 */
export function applyTamper(
  roundId: string,
  clues: readonly AuthoredClue[],
  actions: readonly Pick<TamperAction, 'type' | 'payload'>[],
  makeId: (slotIndex: number) => string,
): Clue[] {
  const bySlot = new Map<number, Clue>()

  const sorted = [...clues].sort((a, b) => a.slotIndex - b.slotIndex)
  sorted.forEach((clue, displayIndex) => {
    bySlot.set(clue.slotIndex, {
      id: makeId(clue.slotIndex),
      roundId,
      slotIndex: clue.slotIndex,
      originalText: clue.text,
      displayIndex,
      displayedText: clue.text,
      wasErased: false,
      wasSwapped: false,
    })
  })

  const ordered = [...actions].sort(
    (a, b) => APPLY_ORDER[a.type] - APPLY_ORDER[b.type],
  )

  for (const action of ordered) {
    if (action.type === 'erase') {
      const { slotIndex } = action.payload as ErasePayload
      const clue = bySlot.get(slotIndex)
      if (clue) {
        clue.displayedText = null
        clue.wasErased = true
      }
    } else if (action.type === 'swap') {
      const { slotIndex, word } = action.payload as SwapPayload
      const clue = bySlot.get(slotIndex)
      if (clue) {
        clue.displayedText = word
        clue.wasSwapped = true
      }
    } else if (action.type === 'reorder') {
      const { order } = action.payload as ReorderPayload
      order.forEach((slotIndex, displayIndex) => {
        const clue = bySlot.get(slotIndex)
        if (clue) clue.displayIndex = displayIndex
      })
    }
  }

  return [...bySlot.values()].sort((a, b) => a.displayIndex - b.displayIndex)
}

/** Human-readable summary of what the Saboteurs did, for the REVEAL screen. */
export function describeTamper(
  actions: readonly Pick<TamperAction, 'type' | 'payload'>[],
  clues: readonly Clue[],
): string[] {
  const real = actions.filter((a) => a.type !== 'pass')
  if (real.length === 0) return ['They did nothing at all.']

  return real.map((action) => {
    if (action.type === 'erase') {
      const { slotIndex } = action.payload as ErasePayload
      const clue = clues.find((c) => c.slotIndex === slotIndex)
      return `ERASED "${clue?.originalText ?? '???'}"`
    }
    if (action.type === 'swap') {
      const { slotIndex, word } = action.payload as SwapPayload
      const clue = clues.find((c) => c.slotIndex === slotIndex)
      return `SWAPPED "${clue?.originalText ?? '???'}" for "${word}"`
    }
    return 'REORDERED the clues'
  })
}
