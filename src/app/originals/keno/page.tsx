import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Rando - toops',
  description: 'Rando is not live yet. It is coming soon.',
}
const font = Outfit({ subsets: ["latin"], weight: ["500", "600", "700", "800"] });

const TOTAL_NUMBERS = 40;
const MAX_PICKS = 10;
const DRAW_COUNT = 10;
const BALANCE = 100; // demo balance used by the "Max" button
const NUMBERS = Array.from({ length: TOTAL_NUMBERS }, (_, i) => i + 1);

type Mode = "manual" | "auto";
type Difficulty = "classic" | "low" | "medium" | "high";

/* ---------- payout table (placeholder maths — swap in your real paytable) ---------- */

function choose(n: number, k: number) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

const MIN_HIT_RATIO: Record<Difficulty, number> = {
  classic: 0.3,
  low: 0.25,
  medium: 0.4,
  high: 0.55,
};

function getPayouts(picks: number, difficulty: Difficulty) {
  const minHits = Math.ceil(picks * MIN_HIT_RATIO[difficulty]);
  const rows: { hits: number; multiplier: number }[] = [];
  for (let k = 0; k <= picks; k++) {
    const p =
      (choose(picks, k) * choose(TOTAL_NUMBERS - picks, DRAW_COUNT - k)) /
      choose(TOTAL_NUMBERS, DRAW_COUNT);
    if (p === 0) continue;
    rows.push({ hits: k, multiplier: k >= minHits ? 0.99 / p : 0 });
  }
  return rows;
}

function formatMultiplier(m: number) {
  if (m === 0) return "0.00×";
  return `${m >= 100 ? m.toFixed(0) : m.toFixed(2)}×`;
}

function randomUnique(count: number) {
  const pool = [...NUMBERS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

/* ---------- component ---------- */

export default function KenoPage() {
  const [mode, setMode] = useState<Mode>("manual");
  const [amount, setAmount] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [picks, setPicks] = useState<number[]>([]);
  const [drawn, setDrawn] = useState<number[]>([]);

  const amountValue = parseFloat(amount) || 0;
  const hits = drawn.filter((n) => picks.includes(n)).length;
  const hasDrawn = drawn.length > 0;
  const payouts = useMemo(
    () => (picks.length ? getPayouts(picks.length, difficulty) : []),
    [picks.length, difficulty]
  );

  const toggleNumber = (n: number) => {
    setDrawn([]);
    setPicks((prev) => {
      if (prev.includes(n)) return prev.filter((x) => x !== n);
      if (prev.length >= MAX_PICKS) return prev;
      return [...prev, n];
    });
  };

  const pickRandom = () => {
    setDrawn([]);
    setPicks(randomUnique(MAX_PICKS));
  };

  const clearTable = () => {
    setDrawn([]);
    setPicks([]);
  };

  const placeBet = () => {
    if (!picks.length) return;
    setDrawn(randomUnique(DRAW_COUNT));
  };

  const onAmountChange = (v: string) => {
    if (/^\d*\.?\d{0,2}$/.test(v)) setAmount(v);
  };

  return (
    <main className={`keno-page ${font.className}`}>
      <style>{css}</style>

      <div className="keno-shell">
        {/* ---------------- controls ---------------- */}
        <section className="keno-controls">
          <div className="keno-tabs" role="tablist" aria-label="Bet mode">
            {(["manual", "auto"] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                className={`keno-tab ${mode === m ? "is-active" : ""}`}
                onClick={() => setMode(m)}
              >
                {m === "manual" ? "Manual" : "Auto"}
              </button>
            ))}
          </div>

          <div className="keno-field keno-field-amount">
            <label className="keno-label" htmlFor="keno-amount">
              <span>Bet Amount</span>
              <span>${amountValue.toFixed(2)}</span>
            </label>
            <div className="keno-amount">
              <input
                id="keno-amount"
                inputMode="decimal"
                placeholder="$0.00"
                value={amount}
                onChange={(e) => onAmountChange(e.target.value)}
                autoComplete="off"
              />
              <span className="keno-coin" aria-hidden="true">
                $
              </span>
              <div className="keno-quick">
                <button
                  type="button"
                  onClick={() => setAmount((amountValue / 2).toFixed(2))}
                >
                  ½
                </button>
                <button
                  type="button"
                  onClick={() => setAmount((amountValue * 2).toFixed(2))}
                >
                  2×
                </button>
                <button type="button" onClick={() => setAmount(BALANCE.toFixed(2))}>
                  Max
                </button>
              </div>
            </div>
          </div>

          <div className="keno-field keno-field-difficulty">
            <label className="keno-label" htmlFor="keno-difficulty">
              <span>Difficulty</span>
            </label>
            <div className="keno-select">
              <select
                id="keno-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as Difficulty)}
              >
                <option value="classic">Classic</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
              <svg
                className="keno-chevron"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>
          </div>

          <div className="keno-pickrow">
            <button type="button" className="keno-btn keno-btn-random" onClick={pickRandom}>
              Pick Random
            </button>
            <button
              type="button"
              className="keno-btn keno-btn-clear"
              onClick={clearTable}
              disabled={!picks.length}
            >
              Clear Table
            </button>
          </div>

          <button
            type="button"
            className="keno-bet"
            onClick={placeBet}
            disabled={!picks.length}
          >
            Bet
          </button>
        </section>

        {/* ---------------- board ---------------- */}
        <section className="keno-board">
          <div className="keno-grid-wrap">
            <div className="keno-grid">
              {NUMBERS.map((n) => {
                const selected = picks.includes(n);
                const isDrawn = drawn.includes(n);
                const state = isDrawn && selected ? "is-hit" : isDrawn ? "is-drawn" : selected ? "is-selected" : "";
                return (
                  <button
                    key={n}
                    type="button"
                    className={`keno-tile ${state}`}
                    aria-pressed={selected}
                    onClick={() => toggleNumber(n)}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="keno-panel">
            {payouts.length === 0 ? (
              <span className="keno-panel-hint">Select up to 10 numbers</span>
            ) : (
              <div className="keno-chips">
                {payouts.map((row) => (
                  <div
                    key={row.hits}
                    className={`keno-chip ${hasDrawn && row.hits === hits ? "is-current" : ""}`}
                  >
                    <strong>{formatMultiplier(row.multiplier)}</strong>
                    <span>{row.hits} {row.hits === 1 ? "hit" : "hits"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

/* ---------- styles ---------- */

const css = `
.keno-page {
  --bg-page: #0a1014;
  --bg-sidebar: #0f161c;
  --bg-board: #0a1014;
  --bg-input: #0a1015;
  --bg-control: #18222c;
  --bg-control-muted: #121a22;
  --line: #16202a;
  --text: #ffffff;
  --text-muted: #6e8296;
  --text-disabled: #4f6072;
  --tile-top: #223040;
  --tile-bottom: #18222d;
  --tile-border: #2a3846;
  --tile-text: #c7d1dc;
  --selected-top: #8b6bff;
  --selected-bottom: #6240ec;
  --hit-top: #34e883;
  --hit-bottom: #14a653;
  --green: #22c768;
  --green-disabled: #1b6a41;

  min-height: 100vh;
  padding: 16px;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  background: var(--bg-page);
  color: var(--text);
  box-sizing: border-box;
}
.keno-page *, .keno-page *::before, .keno-page *::after { box-sizing: border-box; }
.keno-page button, .keno-page input, .keno-page select { font-family: inherit; }

.keno-shell {
  width: 100%;
  max-width: 1200px;
  display: grid;
  grid-template-columns: 346px minmax(0, 1fr);
  background: var(--bg-board);
  border: 1px solid var(--line);
  border-radius: 14px;
  overflow: hidden;
}

/* ----- controls ----- */
.keno-controls {
  display: flex;
  flex-direction: column;
  padding: 22px 14px 24px;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--line);
}

.keno-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  height: 46px;
  padding: 4px;
  margin-bottom: 22px;
  border-radius: 999px;
  background: var(--bg-input);
  border: 1px solid var(--line);
}
.keno-tab {
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text-muted);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition: background .15s, color .15s;
}
.keno-tab:hover { color: #b9c6d3; }
.keno-tab.is-active {
  color: var(--text);
  background: linear-gradient(180deg, #212d39, #18222c);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.06), 0 2px 6px rgba(0,0,0,.35);
}

.keno-field-amount { margin-bottom: 24px; }
.keno-field-difficulty { margin-bottom: 26px; }

.keno-label {
  display: flex;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-muted);
}

.keno-amount {
  display: flex;
  align-items: center;
  height: 42px;
  border-radius: 8px;
  overflow: hidden;
  background: var(--bg-input);
  border: 1px solid #131c24;
}
.keno-amount input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 12px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 15px;
  font-weight: 600;
}
.keno-amount input::placeholder { color: #4d5d6d; }
.keno-amount:focus-within { border-color: #2b3b4a; }
.keno-coin {
  flex: none;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-right: 12px;
  border-radius: 50%;
  background: #22d65b;
  color: #05230f;
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
}
.keno-quick { display: flex; align-self: stretch; background: var(--bg-control); }
.keno-quick button {
  padding: 0 14px;
  border: 0;
  background: transparent;
  color: #e6edf3;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: background .12s;
}
.keno-quick button + button { border-left: 1px solid #0f161c; }
.keno-quick button:hover { background: #202c38; }

.keno-select { position: relative; }
.keno-select select {
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  height: 42px;
  padding: 0 40px 0 14px;
  border-radius: 8px;
  border: 1px solid #131c24;
  background: var(--bg-input);
  color: var(--text);
  font-size: 16px;
  font-weight: 700;
  cursor: pointer;
  outline: 0;
}
.keno-select select:focus-visible { border-color: #2b3b4a; }
.keno-chevron {
  position: absolute;
  right: 14px;
  top: 50%;
  transform: translateY(-50%);
  color: #8fa1b3;
  pointer-events: none;
}

.keno-pickrow {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 10px;
}
.keno-btn {
  height: 42px;
  border: 0;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: background .12s, transform .08s;
}
.keno-btn:active:not(:disabled) { transform: translateY(1px); }
.keno-btn-random { background: var(--bg-control); color: var(--text); }
.keno-btn-random:hover { background: #202c38; }
.keno-btn-clear { background: var(--bg-control-muted); color: #8fa1b3; }
.keno-btn-clear:hover:not(:disabled) { background: #18222c; }
.keno-btn-clear:disabled { color: var(--text-disabled); cursor: not-allowed; }

.keno-bet {
  height: 44px;
  border: 0;
  border-radius: 8px;
  background: linear-gradient(180deg, #2bd172, #1ba95a);
  color: #04170c;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  transition: filter .12s, transform .08s;
}
.keno-bet:hover:not(:disabled) { filter: brightness(1.08); }
.keno-bet:active:not(:disabled) { transform: translateY(1px); }
.keno-bet:disabled {
  background: var(--green-disabled);
  color: #0b1d13;
  cursor: not-allowed;
}

/* ----- board ----- */
.keno-board {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 36px 28px 28px;
  background: var(--bg-board);
}
.keno-grid-wrap {
  width: 100%;
  max-width: 880px;
  margin: 0 auto;
  padding: 0 45px;
}
.keno-grid {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: 10px;
}
.keno-tile {
  aspect-ratio: 1 / 0.99;
  display: grid;
  place-items: center;
  padding: 0;
  border-radius: 12px;
  border: 1px solid var(--tile-border);
  background: linear-gradient(180deg, var(--tile-top), var(--tile-bottom));
  color: var(--tile-text);
  font-size: clamp(11px, 1.75vw, 21px);
  font-weight: 800;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.07),
    inset 0 -3px 0 rgba(0,0,0,.28),
    0 4px 10px rgba(0,0,0,.35);
  transition: transform .12s, background .12s, color .12s, border-color .12s;
}
.keno-tile:hover {
  transform: translateY(-2px);
  color: #fff;
  background: linear-gradient(180deg, #2a3c50, #1d2a38);
  border-color: #354759;
}
.keno-tile:active { transform: translateY(0); }
.keno-tile:focus-visible { outline: 2px solid #9d86ff; outline-offset: 2px; }
.keno-tile.is-selected {
  color: #fff;
  border-color: #a690ff;
  background: linear-gradient(180deg, var(--selected-top), var(--selected-bottom));
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.25),
    inset 0 -3px 0 rgba(0,0,0,.25),
    0 4px 14px rgba(98,64,236,.35);
}
.keno-tile.is-drawn {
  color: #fff;
  border-color: #46607a;
  background: linear-gradient(180deg, #31465c, #243445);
}
.keno-tile.is-hit {
  color: #03140a;
  border-color: #6af0a3;
  background: linear-gradient(180deg, var(--hit-top), var(--hit-bottom));
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.35),
    inset 0 -3px 0 rgba(0,0,0,.2),
    0 4px 14px rgba(34,199,104,.35);
}

.keno-panel {
  width: 100%;
  max-width: 880px;
  min-height: 85px;
  margin: 28px auto 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  border-radius: 10px;
  background: #0d1318;
  border: 1px solid #121b23;
}
.keno-panel-hint {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-muted);
}
.keno-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
.keno-chip {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 68px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #151e27;
  border: 1px solid #1b2733;
}
.keno-chip strong { font-size: 13px; font-weight: 700; color: #e6edf3; }
.keno-chip span { font-size: 11px; font-weight: 500; color: var(--text-muted); }
.keno-chip.is-current { border-color: var(--green); background: #10261b; }
.keno-chip.is-current strong { color: #5cf09a; }

/* ----- mobile: board first, controls underneath ----- */
@media (max-width: 860px) {
  .keno-page { padding: 8px; }
  .keno-shell {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px;
    background: var(--bg-sidebar);
  }
  .keno-controls { display: contents; }
  .keno-controls > * { margin: 0; }

  .keno-tabs { order: 0; }
  .keno-board { order: 1; padding: 0; background: transparent; }
  .keno-bet { order: 2; }
  .keno-pickrow { order: 3; }
  .keno-field-amount { order: 4; }
  .keno-field-difficulty { order: 5; }

  .keno-grid-wrap { padding: 0; max-width: none; }
  .keno-grid { gap: clamp(4px, 1.6vw, 8px); }
  .keno-tile { border-radius: 8px; font-size: clamp(10px, 3.4vw, 18px); }
  .keno-panel { margin-top: 12px; max-width: none; min-height: 76px; }
}

@media (prefers-reduced-motion: reduce) {
  .keno-page * { transition: none !important; }
}
`;
