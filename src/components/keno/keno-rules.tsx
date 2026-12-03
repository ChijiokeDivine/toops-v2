// src/components/keno/keno-rules.tsx
const RULES = [
  'Every player locks the same buy-in. The pot is every buy-in added together.',
  'One spot count for the whole room, so nobody gets an edge by picking more numbers.',
  'Picks stay hidden until the room locks. Missing spots are filled from the committed seed.',
  'The room locks at its countdown, when it fills up, or when everyone starts it early.',
  'Twenty numbers are drawn from 80. Your score is how many of your picks were drawn.',
  'Two players: the higher score takes the prize pool; a tie refunds both buy-ins.',
  'Three or more: 60% / 25% / 15%. Tied scores share the positions they occupy.',
  'The platform takes a 1% fee from the pot. The remainder is the prize pool.',
  'Fewer than two players at lock: the room is cancelled and every buy-in is refunded.',
  'The server seed hash is published up front and revealed after settlement, so the draw can be replayed.',
]

export function KenoRules() {
  return (
    <details id="rules" className="dual-card group/section mt-4 bg-[#050910] p-4 sm:p-5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-white">How Keno works</h2>
        <span className="shrink-0 text-2xl leading-none text-white/40 transition group-open/section:rotate-45">
          ＋
        </span>
      </summary>

      <ol className="mt-3 space-y-2">
        {RULES.map((rule, index) => (
          <li key={rule} className="flex gap-2.5 text-[12px] leading-relaxed text-[var(--t-muted)]">
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/[0.06] text-[10px] font-bold text-white/70">
              {index + 1}
            </span>
            {rule}
          </li>
        ))}
      </ol>
    </details>
  )
}
