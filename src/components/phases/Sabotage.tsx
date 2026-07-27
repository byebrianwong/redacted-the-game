'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { RoomView, SaboteurClueView } from '@/lib/game/view'
import type { DraftAction } from '@/lib/game/sabotage'
import { api, ApiError } from '@/lib/client/api'
import { validateClue } from '@/lib/game/validation'
import { useCountdown } from '@/lib/client/useCountdown'
import { Doc, ErrorNote, RoleHeader, Stamp, Timer, WaitingRoom } from '../ui'

type Tool = 'erase' | 'swap' | 'reorder' | 'pass'

const TOOL_COPY: Record<Tool, { label: string; blurb: string }> = {
  erase: {
    label: 'Erase',
    blurb: 'Black one out. They will see a redaction bar and know something was there.',
  },
  swap: {
    label: 'Swap',
    blurb: 'Replace one with a word of your own. It looks exactly like an honest clue.',
  },
  reorder: {
    label: 'Reorder',
    blurb: 'Rearrange them. Order carries more meaning than people think.',
  },
  pass: {
    label: 'Pass',
    blurb: 'Touch nothing. They will never know, and the doubt does the work for you.',
  },
}

export function Sabotage({ view, onDone }: { view: RoomView; onDone: () => void }) {
  const round = view.round!
  const { role } = round

  if (role === 'lead_saboteur') return <SabotageDesk view={view} onDone={onDone} />

  if (role === 'saboteur') {
    return (
      <div className="space-y-5">
        <RoleHeader
          tone="blue"
          role="Intercepted"
          instruction={`Talk it through with your team — ${round.leadSaboteur.name} submits for you.`}
        />
        <ClueSheet clues={round.saboteurClues ?? []} />
        <Timer deadline={round.phaseDeadline} label="Time" />
      </div>
    )
  }

  return (
    <WaitingRoom
      title="Clues in transit"
      body="They have the clues. What happens next is up to them, and you will not be told."
      deadline={round.phaseDeadline}
    />
  )
}

function ClueSheet({
  clues,
  order,
  onTap,
  selected,
  erasedSlots,
  swapped,
}: {
  clues: readonly SaboteurClueView[]
  order?: number[]
  onTap?: (slotIndex: number) => void
  selected?: number | null
  erasedSlots?: Set<number>
  swapped?: Map<number, string>
}) {
  const bySlot = new Map(clues.map((c) => [c.slotIndex, c]))
  const sequence = order ?? clues.map((c) => c.slotIndex)

  return (
    <Doc title="Intercepted transmission" meta={<span>{clues.length} clues</span>}>
      <ol className="space-y-2">
        {sequence.map((slotIndex, position) => {
          const clue = bySlot.get(slotIndex)
          if (!clue) return null
          const isErased = erasedSlots?.has(slotIndex)
          const replacement = swapped?.get(slotIndex)
          const isSelected = selected === slotIndex
          const interactive = Boolean(onTap)

          const content = (
            <>
              <span className="w-7 shrink-0 text-center font-mono text-xs text-typewriter-soft">
                {String(position + 1).padStart(2, '0')}
              </span>
              {isErased ? (
                <span className="redaction h-6 flex-1" aria-label="Erased clue" />
              ) : (
                <span
                  className={`flex-1 font-mono text-lg tracking-wide ${
                    replacement ? 'text-stamp-blue' : 'text-typewriter'
                  }`}
                >
                  {replacement ?? clue.text}
                  {replacement && (
                    <span className="ml-2 text-[0.625rem] uppercase tracking-[0.16em]">
                      forged
                    </span>
                  )}
                </span>
              )}
            </>
          )

          return (
            <li key={slotIndex}>
              {interactive ? (
                <button
                  type="button"
                  onClick={() => onTap?.(slotIndex)}
                  aria-label={`Clue ${position + 1}: ${
                    isErased ? 'erased' : (replacement ?? clue.text)
                  }`}
                  className="flex w-full items-center gap-2 border px-2 py-2 text-left transition-colors"
                  style={{
                    borderColor: isSelected
                      ? 'var(--color-stamp-blue)'
                      : 'var(--color-paper-edge)',
                    backgroundColor: isSelected
                      ? 'rgba(20,80,126,0.12)'
                      : 'transparent',
                  }}
                  aria-pressed={isSelected}
                >
                  {content}
                </button>
              ) : (
                <div className="flex items-center gap-2 border border-paper-edge px-2 py-2">
                  {content}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </Doc>
  )
}

function SabotageDesk({ view, onDone }: { view: RoomView; onDone: () => void }) {
  const round = view.round!
  const clues = useMemo(() => round.saboteurClues ?? [], [round.saboteurClues])
  const maxActions = view.config.tamperToolsPerRound
  const enabled = view.config.enabledTools as Tool[]

  const [queued, setQueued] = useState<DraftAction[]>([])
  const [tool, setTool] = useState<Tool | null>(null)
  const [target, setTarget] = useState<number | null>(null)
  const [swapWord, setSwapWord] = useState('')
  const [order, setOrder] = useState<number[]>(() => clues.map((c) => c.slotIndex))
  const [reorderPick, setReorderPick] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const { seconds } = useCountdown(round.phaseDeadline)
  const autoSubmitted = useRef(false)

  const originalOrder = useMemo(
    () => [...clues].map((c) => c.slotIndex).sort((a, b) => a - b),
    [clues],
  )

  const usedSlots = new Set(
    queued.flatMap((a) => {
      const payload = a.payload as { slotIndex?: number } | null
      return payload?.slotIndex !== undefined ? [payload.slotIndex] : []
    }),
  )
  const usedTools = new Set(queued.map((a) => a.type))

  const swapCheck =
    tool === 'swap' && swapWord.trim()
      ? validateClue(swapWord, { existing: clues.map((c) => c.text) })
      : null

  const orderChanged = order.some((slot, i) => slot !== originalOrder[i])

  function currentAction(): DraftAction | null {
    if (tool === 'erase' && target !== null) {
      return { type: 'erase', payload: { slotIndex: target } }
    }
    if (tool === 'swap' && target !== null && swapCheck?.ok) {
      return { type: 'swap', payload: { slotIndex: target, word: swapCheck.normalized } }
    }
    if (tool === 'reorder' && orderChanged) {
      return { type: 'reorder', payload: { order } }
    }
    if (tool === 'pass') return { type: 'pass', payload: null }
    return null
  }

  const pending = currentAction()
  const actions = pending && pending.type !== 'pass' ? [...queued, pending] : queued
  const canSubmit = tool === 'pass' ? queued.length === 0 : actions.length > 0

  const submit = async (payload: DraftAction[]) => {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await api.post(`/api/rooms/${view.code}/sabotage`, { actions: payload }, view.code)
      onDone()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not send the order.')
      setSubmitting(false)
    }
  }

  // Timer expiry is an automatic PASS. Submitting it from the client just makes
  // the transition instant instead of waiting on the next poll; the server does
  // exactly the same thing on its own if nothing arrives.
  useEffect(() => {
    if (seconds > 0 || autoSubmitted.current || round.sabotageSubmitted) return
    autoSubmitted.current = true
    void submit([{ type: 'pass', payload: null }])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, round.sabotageSubmitted])

  const resetTool = () => {
    setTool(null)
    setTarget(null)
    setSwapWord('')
    setReorderPick(null)
    setOrder(originalOrder)
  }

  const lockIn = () => {
    const action = currentAction()
    if (!action || action.type === 'pass') return
    setQueued([...queued, action])
    resetTool()
  }

  const handleReorderTap = (slotIndex: number) => {
    if (reorderPick === null) {
      setReorderPick(slotIndex)
      return
    }
    if (reorderPick === slotIndex) {
      setReorderPick(null)
      return
    }
    const next = [...order]
    const a = next.indexOf(reorderPick)
    const b = next.indexOf(slotIndex)
    ;[next[a], next[b]] = [next[b], next[a]]
    setOrder(next)
    setReorderPick(null)
  }

  return (
    <div className="space-y-5">
      <RoleHeader
        tone="blue"
        role="You are the Lead Saboteur"
        instruction={`${round.guesser.name} has not seen any of this yet. Pick ${
          maxActions === 1 ? 'one action' : `up to ${maxActions} actions`
        } — or pass, and let them talk themselves out of a perfectly good clue.`}
      />

      <ClueSheet
        clues={clues}
        order={tool === 'reorder' ? order : undefined}
        onTap={
          tool === 'erase' || tool === 'swap'
            ? (slot) => !usedSlots.has(slot) && setTarget(slot)
            : tool === 'reorder'
              ? handleReorderTap
              : undefined
        }
        selected={tool === 'reorder' ? reorderPick : target}
        erasedSlots={
          new Set([
            ...queued
              .filter((a) => a.type === 'erase')
              .map((a) => (a.payload as { slotIndex: number }).slotIndex),
            ...(tool === 'erase' && target !== null ? [target] : []),
          ])
        }
        swapped={
          new Map([
            ...queued
              .filter((a) => a.type === 'swap')
              .map(
                (a) =>
                  [
                    (a.payload as { slotIndex: number }).slotIndex,
                    (a.payload as { word: string }).word,
                  ] as [number, string],
              ),
            ...(tool === 'swap' && target !== null && swapCheck?.ok
              ? ([[target, swapCheck.normalized]] as [number, string][])
              : []),
          ])
        }
      />

      {queued.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {queued.map((action, i) => (
            <span
              key={i}
              className="flex items-center gap-2 border border-ink-line bg-ink-raised px-2 py-1 text-xs uppercase tracking-[0.14em] text-paper"
            >
              {action.type}
              <button
                type="button"
                onClick={() => setQueued(queued.filter((_, j) => j !== i))}
                className="text-stamp-red"
                aria-label={`Remove ${action.type}`}
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {(['erase', 'swap', 'reorder'] as Tool[])
          .filter((t) => enabled.includes(t))
          .map((t) => (
            <button
              key={t}
              type="button"
              className="btn"
              onClick={() => {
                resetTool()
                setTool(t)
              }}
              disabled={
                submitting || usedTools.has(t) || (queued.length >= maxActions && tool !== t)
              }
              style={
                tool === t
                  ? {
                      borderColor: 'var(--color-stamp-blue)',
                      backgroundColor: 'rgba(20,80,126,0.2)',
                    }
                  : undefined
              }
            >
              {TOOL_COPY[t].label}
            </button>
          ))}
        <button
          type="button"
          className="btn"
          onClick={() => {
            resetTool()
            setTool('pass')
          }}
          disabled={submitting || queued.length > 0}
          style={
            tool === 'pass'
              ? { borderColor: 'var(--color-amber)', backgroundColor: 'rgba(217,160,43,0.15)' }
              : undefined
          }
        >
          Pass
        </button>
      </div>

      {tool && (
        <p className="text-sm leading-relaxed text-paper-edge">{TOOL_COPY[tool].blurb}</p>
      )}

      {tool === 'erase' && target === null && (
        <p className="text-sm text-amber">Tap the clue you want to black out.</p>
      )}

      {tool === 'swap' && (
        <div className="space-y-2">
          {target === null ? (
            <p className="text-sm text-amber">Tap the clue you want to replace.</p>
          ) : (
            <>
              <input
                className="field"
                value={swapWord}
                onChange={(e) => setSwapWord(e.target.value)}
                placeholder="your word"
                aria-label="Replacement word"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={20}
              />
              {swapCheck && !swapCheck.ok && (
                <p className="text-xs text-stamp-red" role="alert">
                  {swapCheck.message}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {tool === 'reorder' && (
        <p className="text-sm text-amber">
          {reorderPick === null
            ? 'Tap two clues to swap their positions.'
            : 'Now tap the clue to swap it with.'}
        </p>
      )}

      <ErrorNote>{error}</ErrorNote>

      <div className="space-y-2">
        {maxActions > 1 && pending && pending.type !== 'pass' && queued.length < maxActions - 1 && (
          <button type="button" className="btn w-full" onClick={lockIn} disabled={submitting}>
            Lock in and add another
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary w-full"
          onClick={() => void submit(actions.length ? actions : [{ type: 'pass', payload: null }])}
          disabled={submitting || (!canSubmit && tool !== 'pass')}
        >
          {submitting
            ? 'Sending…'
            : tool === 'pass' && queued.length === 0
              ? 'Pass — do nothing'
              : 'Send it through'}
        </button>
      </div>

      <p className="text-xs text-paper-edge">
        If the clock runs out you pass automatically. Nobody is told either way.
      </p>

      <Stamp tone="blue" className="mt-2">
        {round.slotCount} clues intercepted
      </Stamp>

      <Timer deadline={round.phaseDeadline} label="Time" />
    </div>
  )
}
