import { JoinPanel } from '@/components/JoinPanel'
import { SoloStart } from '@/components/SoloStart'
import { Stamp } from '@/components/ui'

export default function Home() {
  return (
    <main className="page-column">
      <header className="mb-9">
        <h1 className="font-display text-5xl font-extrabold uppercase leading-none tracking-[-0.02em] text-paper">
          Red
          <span className="relative">
            {/* The title redacts itself. */}
            <span className="invisible">acted</span>
            <span className="redaction absolute inset-0 top-[0.12em] bottom-[0.08em]" />
          </span>
        </h1>
        <p className="mt-4 text-[0.9375rem] leading-relaxed text-paper-edge">
          One of you writes clues. The other team gets to tamper with them first. Your
          teammate never finds out whether they did.
        </p>
        <div className="mt-4">
          <Stamp tone="red">4–10 players · one phone each</Stamp>
        </div>
      </header>

      <JoinPanel />

      <section className="mt-10 border-t border-ink-line pt-6">
        <h2 className="text-[0.625rem] uppercase tracking-[0.2em] text-paper-edge">
          On your own?
        </h2>
        <p className="mt-3 mb-4 text-sm leading-relaxed text-paper-edge">
          Play four players yourself. All four screens open in this tab, with long timers.
        </p>
        <SoloStart />
      </section>

      <section className="mt-10 border-t border-ink-line pt-6">
        <h2 className="text-[0.625rem] uppercase tracking-[0.2em] text-paper-edge">
          How a round goes
        </h2>
        <ol className="mt-3 space-y-2.5 text-sm leading-relaxed text-paper-edge">
          <li>
            <span className="font-mono text-paper">01</span> One player sees a secret word
            and writes single-word clues for a teammate.
          </li>
          <li>
            <span className="font-mono text-paper">02</span> The other team sees those
            clues first. They may erase one, replace one with a lie, reorder them — or do
            nothing at all.
          </li>
          <li>
            <span className="font-mono text-paper">03</span> The Guesser gets two attempts,
            and one chance to call out a clue as tampered.
          </li>
          <li>
            <span className="font-mono text-paper">04</span> Everything is revealed. Someone
            is usually furious.
          </li>
        </ol>
      </section>
    </main>
  )
}
