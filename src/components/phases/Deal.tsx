'use client'

import type { RoomView } from '@/lib/game/view'
import { Doc, RoleHeader, Stamp, Timer, WaitingRoom } from '../ui'

/**
 * The beat between rounds where everyone learns their job. Short by design —
 * long enough to read your role, not long enough to lose the table's attention.
 */
export function Deal({ view }: { view: RoomView }) {
  const round = view.round!
  const { role } = round

  if (role === 'clue_giver') {
    return (
      <div className="space-y-5">
        <RoleHeader
          role="You are the Clue-giver"
          instruction="Memorise it. In a moment you will write single-word clues, and the other team gets to tamper with one of them before your teammate sees anything."
        />
        <Doc title="Classified — eyes only" meta={<span>Round {round.roundNumber}</span>}>
          <p className="text-[0.6875rem] uppercase tracking-[0.2em] text-typewriter-soft">
            The word is
          </p>
          <p className="mt-2 font-mono text-4xl font-semibold tracking-tight break-words text-typewriter">
            {round.secretWord}
          </p>
          <p className="mt-4 border-t border-paper-edge pt-3 text-sm text-typewriter-soft">
            You get{' '}
            <strong className="font-semibold text-typewriter">{round.slotCount} clues</strong>.
            Write ones that still point somewhere useful if one of them is erased,
            reordered, or replaced with a lie.
          </p>
        </Doc>
        <Timer deadline={round.phaseDeadline} label="Begins in" />
      </div>
    )
  }

  if (role === 'guesser') {
    return (
      <div className="space-y-5">
        <RoleHeader
          role="You are the Guesser"
          instruction={`${round.clueGiver.name} is writing ${round.slotCount} clues for you. Before they reach you, the other team may tamper with one. You will not be told whether they did.`}
        />
        <Timer deadline={round.phaseDeadline} label="Begins in" />
      </div>
    )
  }

  if (role === 'spectating_teammate') {
    return (
      <div className="space-y-5">
        <RoleHeader
          role="You are backup"
          instruction={`${round.clueGiver.name} is writing clues and ${round.guesser.name} will do the guessing. You will see the same clues they do and you can talk it through — but only they can submit.`}
        />
        <Timer deadline={round.phaseDeadline} label="Begins in" />
      </div>
    )
  }

  const isLead = role === 'lead_saboteur'
  return (
    <div className="space-y-5">
      <RoleHeader
        tone="blue"
        role={isLead ? 'You are the Lead Saboteur' : 'You are a Saboteur'}
        instruction={
          isLead
            ? `Your team will see ${round.clueGiver.name}'s clues before ${round.guesser.name} does. Decide together — you submit.`
            : `Your team will see ${round.clueGiver.name}'s clues before ${round.guesser.name} does. ${round.leadSaboteur.name} submits for you this round.`
        }
      />
      <Doc title="Intercept briefing">
        <p className="text-sm leading-relaxed text-typewriter">
          Incoming transmission will contain{' '}
          <strong className="font-semibold">{round.slotCount} clues</strong>. You will not
          be told the secret word — you have to work out which clue is carrying the round.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-typewriter-soft">
          Doing nothing is a real option. They cannot tell the difference.
        </p>
      </Doc>
      <Stamp tone="blue">Awaiting intercept</Stamp>
      <Timer deadline={round.phaseDeadline} label="Begins in" />
    </div>
  )
}

export function DealWaiting({ view }: { view: RoomView }) {
  return (
    <WaitingRoom
      title="Assigning roles"
      body="Sit tight."
      deadline={view.round?.phaseDeadline}
    />
  )
}
