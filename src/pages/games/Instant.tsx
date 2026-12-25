import React, { useState } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { chickenCashout, chickenStart, chickenStep, playV2, type InstantV2 } from '@/services/games';
import { BetStepper, fmt, PlayingCard, ResultPopup, sleep, type PlayProps } from './common';

type Popup = { win: boolean; title?: string; lines?: string[]; amount?: number } | null;

function useInstant({ onCoins, onRound }: PlayProps) {
  const [bet, setBet] = useState(10);
  const [busy, setBusy] = useState(false);
  const [popup, setPopup] = useState<Popup>(null);
  const run = async (game: InstantV2, opts: Record<string, unknown>, animate: (r: any) => Promise<void> | void, minMs = 0) => {
    if (busy) return null;
    setBusy(true);
    try {
      const [r] = await Promise.all([playV2(game, bet, opts), sleep(minMs)]);
      await animate(r);
      onCoins(r.coins); onRound();
      setPopup({ win: r.payout > 0, amount: r.payout, lines: [`${Number(r.multiplier)}x · Bet ${fmt(bet)}`] });
      return r;
    } catch (e) { toast.error((e as Error).message); return null; }
    finally { setBusy(false); }
  };
  return { bet, setBet, busy, run, popup, setPopup };
}

const Panel: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('rounded-2xl p-4', className)}>{children}</div>
);
const PlayBtn: React.FC<{ onClick: () => void; busy: boolean; label: string; className?: string }> = ({ onClick, busy, label, className }) => (
  <button type="button" disabled={busy} onClick={onClick}
    className={cn('w-full h-12 rounded-full font-black text-lg text-white shadow-lg active:scale-[0.98] disabled:opacity-60 bg-gradient-to-r from-[#28a909] to-[#5fd636]', className)}>
    {busy ? '…' : label}
  </button>
);

// ---------------- Dice ----------------
export const DiceGame: React.FC<PlayProps> = (p) => {
  const g = useInstant(p);
  const [target, setTarget] = useState(50);
  const [over, setOver] = useState(false);
  const [roll, setRoll] = useState<number | null>(null);
  const chance = over ? 100 - target : target;
  const payout = Math.floor((97 / chance) * 100) / 100;
  const play = () => g.run('dice', { target, over }, async r => {
    for (let i = 0; i < 8; i++) { setRoll(Math.floor(Math.random() * 10000) / 100); await sleep(45); }
    setRoll(r.roll);
  });
  return (
    <div className="min-h-full bg-[#0f212e] text-white p-3 space-y-3">
      <Panel className="bg-[#1a2c38]">
        <div className="text-center text-6xl font-black tabular-nums py-4">{roll == null ? '0.00' : roll.toFixed(2)}</div>
        <div className="relative h-3 rounded-full overflow-hidden flex">
          <div className={over ? 'bg-rose-500' : 'bg-emerald-500'} style={{ width: `${target}%` }} />
          <div className={over ? 'bg-emerald-500 flex-1' : 'bg-rose-500 flex-1'} />
          {roll != null && <span className="absolute -top-1 w-1.5 h-5 bg-white rounded" style={{ left: `${roll}%` }} />}
        </div>
        <input type="range" min={2} max={98} value={target} disabled={g.busy} onChange={e => setTarget(Number(e.target.value))} className="w-full mt-3 accent-emerald-500" />
        <div className="grid grid-cols-3 gap-2 text-center text-xs mt-2">
          <div className="rounded-lg bg-[#0f212e] p-2"><p className="text-neutral-400">Multiplier</p><p className="font-bold">{payout}x</p></div>
          <button type="button" onClick={() => setOver(o => !o)} className="rounded-lg bg-[#0f212e] p-2"><p className="text-neutral-400">Roll {over ? 'Over' : 'Under'} ⇄</p><p className="font-bold">{target}.00</p></button>
          <div className="rounded-lg bg-[#0f212e] p-2"><p className="text-neutral-400">Win chance</p><p className="font-bold">{chance}%</p></div>
        </div>
      </Panel>
      <Panel className="bg-[#1a2c38] space-y-3"><BetStepper dark value={g.bet} onChange={g.setBet} disabled={g.busy} /><PlayBtn busy={g.busy} onClick={play} label="BET" /></Panel>
      <ResultPopup data={g.popup} onClose={() => g.setPopup(null)} />
    </div>
  );
};

// ---------------- Limbo ----------------
export const LimboGame: React.FC<PlayProps> = (p) => {
  const g = useInstant(p);
  const [target, setTarget] = useState('2.00');
  const [shown, setShown] = useState<number | null>(null);
  const [win, setWin] = useState<boolean | null>(null);
  const t = Math.max(1.01, Math.min(1000, Number(target) || 2));
  const play = () => g.run('limbo', { target: t }, async r => {
    setWin(null);
    const end = Number(r.result); const steps = 18;
    for (let i = 1; i <= steps; i++) { setShown(1 + (end - 1) * (i / steps) ** 2); await sleep(30); }
    setShown(end); setWin(r.win);
  });
  return (
    <div className="min-h-full bg-gradient-to-b from-[#1b0b3a] to-[#0b0618] text-white p-3 space-y-3">
      <Panel className="bg-white/5 text-center py-10">
        <p className="text-6xl mb-3">🚀</p>
        <p className={cn('text-6xl font-black tabular-nums', win === true ? 'text-emerald-400' : win === false ? 'text-rose-400' : 'text-white')}>{(shown ?? 1).toFixed(2)}x</p>
      </Panel>
      <Panel className="bg-white/5 space-y-3">
        <div className="flex items-center justify-between text-sm">
          <span className="text-neutral-300">Target multiplier</span>
          <input value={target} inputMode="decimal" disabled={g.busy} onChange={e => setTarget(e.target.value.replace(/[^\d.]/g, ''))}
            onBlur={() => setTarget(t.toFixed(2))} className="w-24 h-9 rounded-lg bg-black/40 text-center font-bold outline-none" />
        </div>
        <p className="text-xs text-neutral-400">Win chance {(97 / t).toFixed(2)}%</p>
        <BetStepper dark value={g.bet} onChange={g.setBet} disabled={g.busy} />
        <PlayBtn busy={g.busy} onClick={play} label="BET" />
      </Panel>
      <ResultPopup data={g.popup} onClose={() => g.setPopup(null)} />
    </div>
  );
};

// ---------------- Plinko ----------------
const PL_TABLE: Record<string, number[]> = {
  low: [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
  medium: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
  high: [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
};
export const PlinkoGame: React.FC<PlayProps> = (p) => {
  const g = useInstant(p);
  const [risk, setRisk] = useState<'low' | 'medium' | 'high'>('medium');
  const [ball, setBall] = useState<{ row: number; x: number } | null>(null);
  const [hit, setHit] = useState<number | null>(null);
  const ROWS = 12;
  const play = () => g.run('plinko', { risk }, async r => {
    setHit(null);
    let x = 0;
    for (let row = 0; row <= ROWS; row++) {
      setBall({ row, x });
      await sleep(110);
      if (row < ROWS) x += r.path[row];
    }
    setHit(r.bucket); setBall(null);
  });
  const tbl = PL_TABLE[risk];
  const colOf = (m: number) => (m >= 10 ? 'bg-rose-600' : m >= 2 ? 'bg-orange-500' : m >= 1 ? 'bg-amber-400 text-black' : 'bg-yellow-300 text-black');
  return (
    <div className="min-h-full bg-[#0f212e] text-white p-3 space-y-3">
      <Panel className="bg-[#1a2c38]">
        <div className="relative mx-auto" style={{ width: '100%', aspectRatio: '1 / 0.95' }}>
          {Array.from({ length: ROWS }).map((_, row) => (
            <div key={row} className="absolute left-0 right-0 flex justify-center gap-[calc(100%/15-6px)]" style={{ top: `${(row / (ROWS + 1)) * 100}%` }}>
              {Array.from({ length: row + 3 }).map((__, i) => <span key={i} className="w-1.5 h-1.5 rounded-full bg-white/80" />)}
            </div>
          ))}
          {ball && (
            <span className="absolute w-3 h-3 rounded-full bg-pink-500 shadow-[0_0_10px_#ec4899] transition-all duration-100 -translate-x-1/2"
              style={{ top: `${(ball.row / (ROWS + 1)) * 100}%`, left: `${50 + (ball.x - ball.row / 2) * (100 / 15)}%` }} />
          )}
          <div className="absolute left-0 right-0 bottom-0 grid gap-0.5" style={{ gridTemplateColumns: `repeat(${tbl.length},minmax(0,1fr))` }}>
            {tbl.map((m, i) => (
              <span key={i} className={cn('text-[9px] font-bold rounded py-1 text-center transition-transform', colOf(m), hit === i && 'scale-125 ring-2 ring-white')}>{m}</span>
            ))}
          </div>
        </div>
      </Panel>
      <Panel className="bg-[#1a2c38] space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {(['low', 'medium', 'high'] as const).map(r => (
            <button key={r} type="button" disabled={g.busy} onClick={() => setRisk(r)} className={cn('h-8 rounded-lg text-sm font-bold capitalize', risk === r ? 'bg-pink-500' : 'bg-black/30 text-neutral-300')}>{r}</button>
          ))}
        </div>
        <BetStepper dark value={g.bet} onChange={g.setBet} disabled={g.busy} />
        <PlayBtn busy={g.busy} onClick={play} label="DROP BALL" className="from-pink-500 to-fuchsia-500" />
      </Panel>
      <ResultPopup data={g.popup} onClose={() => g.setPopup(null)} />
    </div>
  );
};

// ---------------- Dragon Tiger ----------------
export const DragonTigerGame: React.FC<PlayProps> = (p) => {
  const g = useInstant(p);
  const [cards, setCards] = useState<{ d: number | null; t: number | null; w?: string }>({ d: null, t: null });
  const play = (side: string) => g.run('dragontiger', { side }, async r => {
    setCards({ d: null, t: null });
    await sleep(350); setCards({ d: r.dragon, t: null });
    await sleep(500); setCards({ d: r.dragon, t: r.tiger, w: r.winner });
    await sleep(500);
  });
  return (
    <div className="min-h-full bg-gradient-to-b from-[#5a0b0b] to-[#1a0505] text-white p-3 space-y-3">
      <Panel className="bg-black/30">
        <div className="flex items-center justify-around py-4">
          <div className={cn('flex flex-col items-center gap-2 rounded-2xl p-3', cards.w === 'dragon' && 'ring-2 ring-amber-400')}>
            <span className="text-sm font-black text-rose-300">🐉 DRAGON</span><PlayingCard card={cards.d} />
          </div>
          <span className="text-2xl font-black text-amber-300">VS</span>
          <div className={cn('flex flex-col items-center gap-2 rounded-2xl p-3', cards.w === 'tiger' && 'ring-2 ring-amber-400')}>
            <span className="text-sm font-black text-amber-300">🐯 TIGER</span><PlayingCard card={cards.t} />
          </div>
        </div>
        {cards.w && <p className="text-center font-bold">{cards.w === 'tie' ? 'TIE' : `${cards.w.toUpperCase()} WINS`}</p>}
      </Panel>
      <Panel className="bg-black/30 space-y-3">
        <BetStepper dark value={g.bet} onChange={g.setBet} disabled={g.busy} />
        <div className="grid grid-cols-3 gap-2">
          <button type="button" disabled={g.busy} onClick={() => play('dragon')} className="h-16 rounded-xl bg-gradient-to-b from-rose-600 to-rose-800 font-black disabled:opacity-60">Dragon<span className="block text-xs font-normal">1:1</span></button>
          <button type="button" disabled={g.busy} onClick={() => play('tie')} className="h-16 rounded-xl bg-gradient-to-b from-emerald-600 to-emerald-800 font-black disabled:opacity-60">Tie<span className="block text-xs font-normal">1:10</span></button>
          <button type="button" disabled={g.busy} onClick={() => play('tiger')} className="h-16 rounded-xl bg-gradient-to-b from-amber-500 to-amber-700 font-black disabled:opacity-60">Tiger<span className="block text-xs font-normal">1:1</span></button>
        </div>
        <p className="text-[11px] text-center text-white/60">Badi card jeetegi (A sabse chhota, K sabse bada). Tie par Dragon/Tiger ki aadhi bet wapas.</p>
      </Panel>
      <ResultPopup data={g.popup} onClose={() => g.setPopup(null)} />
    </div>
  );
};

// ---------------- Andar Bahar ----------------
export const AndarBaharGame: React.FC<PlayProps> = (p) => {
  const g = useInstant(p);
  const [joker, setJoker] = useState<number | null>(null);
  const [andar, setAndar] = useState<number[]>([]);
  const [bahar, setBahar] = useState<number[]>([]);
  const [winner, setWinner] = useState<string | null>(null);
  const play = (side: string) => g.run('andarbahar', { side }, async r => {
    setWinner(null); setAndar([]); setBahar([]); setJoker(r.joker);
    await sleep(400);
    const a: number[] = []; const b: number[] = [];
    const cards: number[] = r.cards;
    const delay = cards.length > 20 ? 90 : 180;
    for (let i = 0; i < cards.length; i++) {
      if (i % 2 === 0) a.push(cards[i]); else b.push(cards[i]);
      setAndar([...a]); setBahar([...b]);
      await sleep(delay);
    }
    setWinner(r.winner);
  });
  const Row: React.FC<{ label: string; list: number[]; win: boolean }> = ({ label, list, win }) => (
    <div className={cn('rounded-xl bg-black/25 p-2', win && 'ring-2 ring-amber-400')}>
      <p className="text-xs font-black mb-1">{label}</p>
      <div className="flex flex-wrap gap-1 min-h-11">{list.map((c, i) => <PlayingCard key={i} card={c} small />)}</div>
    </div>
  );
  return (
    <div className="min-h-full bg-gradient-to-b from-[#0b4d3c] to-[#03241b] text-white p-3 space-y-3">
      <Panel className="bg-black/20 space-y-2">
        <div className="flex items-center justify-center gap-3"><span className="text-sm font-bold">JOKER</span><PlayingCard card={joker} /></div>
        <Row label="ANDAR" list={andar} win={winner === 'andar'} />
        <Row label="BAHAR" list={bahar} win={winner === 'bahar'} />
      </Panel>
      <Panel className="bg-black/20 space-y-3">
        <BetStepper dark value={g.bet} onChange={g.setBet} disabled={g.busy} />
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={g.busy} onClick={() => play('andar')} className="h-14 rounded-xl bg-gradient-to-b from-sky-500 to-sky-700 font-black disabled:opacity-60">ANDAR<span className="block text-xs font-normal">1.85x</span></button>
          <button type="button" disabled={g.busy} onClick={() => play('bahar')} className="h-14 rounded-xl bg-gradient-to-b from-rose-500 to-rose-700 font-black disabled:opacity-60">BAHAR<span className="block text-xs font-normal">2x</span></button>
        </div>
      </Panel>
      <ResultPopup data={g.popup} onClose={() => g.setPopup(null)} />
    </div>
  );
};

// ---------------- Money Coming (slot) ----------------
const SYM = ['💰', '💎', '7️⃣', '🔔', '🍒', '🍋'];
const PAY3 = [200, 80, 40, 20, 10, 5];
export const SlotGame: React.FC<PlayProps> = (p) => {
  const g = useInstant(p);
  const [reels, setReels] = useState<number[]>([0, 1, 2]);
  const [spinning, setSpinning] = useState([false, false, false]);
  const play = () => g.run('slot', {}, async r => {
    setSpinning([true, true, true]);
    const spinningRef = [true, true, true];
    const iv = setInterval(() => setReels(x => x.map((v, i) => (spinningRef[i] ? Math.floor(Math.random() * 6) : v))), 70);
    for (let i = 0; i < 3; i++) {
      await sleep(i === 0 ? 600 : 400);
      spinningRef[i] = false;
      setReels(x => { const n = [...x]; n[i] = r.reels[i]; return n; });
      setSpinning(s => { const n = [...s]; n[i] = false; return n; });
    }
    clearInterval(iv);
    setReels(r.reels);
  });
  return (
    <div className="min-h-full bg-gradient-to-b from-[#0b3d1a] via-[#145c2a] to-[#062410] text-white p-3 space-y-3">
      <Panel className="bg-black/30 text-center">
        <p className="text-3xl font-black text-yellow-300 drop-shadow mb-3">MONEY COMING</p>
        <div className="flex justify-center gap-2 rounded-2xl bg-gradient-to-b from-yellow-500 to-amber-700 p-2">
          {reels.map((s, i) => (
            <div key={i} className={cn('w-20 h-24 rounded-xl bg-white flex items-center justify-center text-5xl shadow-inner', spinning[i] && 'blur-[1px]')}>{SYM[s]}</div>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-1 text-[11px] mt-3 text-white/80">
          {SYM.map((s, i) => <span key={i}>{s}{s}{s} = {PAY3[i]}x</span>)}
          <span className="col-span-3">🍒🍒 = 1.5x · koi bhi 2 same = 0.4x</span>
        </div>
      </Panel>
      <Panel className="bg-black/30 space-y-3"><BetStepper dark value={g.bet} onChange={g.setBet} disabled={g.busy} /><PlayBtn busy={g.busy} onClick={play} label="SPIN" className="from-yellow-500 to-amber-600" /></Panel>
      <ResultPopup data={g.popup} onClose={() => g.setPopup(null)} />
    </div>
  );
};

// ---------------- Vortex ----------------
const VX: Record<string, number[]> = {
  low: [1.4, 1.2, 1.2, 1.2, 0, 1.2, 1.2, 1.2, 1.2, 0, 1.4, 1.2, 1.2, 1.2, 0, 1.2, 1.2, 1.2, 1.2, 0],
  medium: [0, 1.9, 0, 1.5, 0, 2, 0, 1.5, 0, 3, 0, 1.6, 0, 1.7, 0, 1.8, 0, 1.5, 0, 3],
  high: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 19.4],
};
export const VortexGame: React.FC<PlayProps> = (p) => {
  const g = useInstant(p);
  const [risk, setRisk] = useState<'low' | 'medium' | 'high'>('medium');
  const [angle, setAngle] = useState(0);
  const [seg, setSeg] = useState<number | null>(null);
  const tbl = VX[risk];
  const play = () => g.run('vortex', { risk }, async r => {
    setSeg(null);
    const target = 360 * 6 + (360 - (r.segment * 18 + 9));
    setAngle(a => a - (a % 360) + target);
    await sleep(3300);
    setSeg(r.segment);
  });
  const colors = (m: number) => (m === 0 ? '#1e1b4b' : m >= 3 ? '#f97316' : m >= 1.5 ? '#d946ef' : '#6366f1');
  const grad = `conic-gradient(${tbl.map((m, i) => `${colors(m)} ${i * 18}deg ${(i + 1) * 18}deg`).join(',')})`;
  return (
    <div className="min-h-full bg-[radial-gradient(circle_at_center,#4c1d95,#0b0618_70%)] text-white p-3 space-y-3">
      <div className="relative mx-auto w-72 h-72 mt-2">
        <div className="absolute left-1/2 -top-2 -translate-x-1/2 z-10 w-0 h-0 border-l-[10px] border-r-[10px] border-t-[20px] border-l-transparent border-r-transparent border-t-amber-400" />
        <div className="w-full h-full rounded-full border-4 border-fuchsia-400 shadow-[0_0_40px_#c026d3] relative"
          style={{ background: grad, transform: `rotate(${angle}deg)`, transition: g.busy ? 'transform 3.2s cubic-bezier(.15,.7,.1,1)' : 'none' }}>
          {tbl.map((m, i) => (
            <span key={i} className={cn('absolute left-1/2 top-1/2 text-[10px] font-black', seg === i && 'text-amber-300')}
              style={{ transform: `rotate(${i * 18 + 9}deg) translateY(-120px) translateX(-50%)`, transformOrigin: '0 0' }}>{m ? `${m}x` : '0'}</span>
          ))}
        </div>
        <div className="absolute inset-0 m-auto w-20 h-20 rounded-full bg-[conic-gradient(#7c3aed,#ec4899,#f97316,#7c3aed)] animate-spin [animation-duration:4s] border-4 border-black" />
      </div>
      <div className="rounded-2xl bg-black/30 p-4 space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {(['low', 'medium', 'high'] as const).map(r => (
            <button key={r} type="button" disabled={g.busy} onClick={() => setRisk(r)} className={cn('h-8 rounded-lg text-sm font-bold capitalize', risk === r ? 'bg-fuchsia-500' : 'bg-white/10 text-neutral-300')}>{r}</button>
          ))}
        </div>
        <BetStepper dark value={g.bet} onChange={g.setBet} disabled={g.busy} />
        <PlayBtn busy={g.busy} onClick={play} label="SPIN" className="from-fuchsia-500 to-orange-500" />
      </div>
      <ResultPopup data={g.popup} onClose={() => g.setPopup(null)} />
    </div>
  );
};

// ---------------- Chicken Road ----------------
const LEVELS = ['easy', 'medium', 'hard', 'hardcore'] as const;
export const ChickenRoadGame: React.FC<PlayProps> = ({ coins, onCoins, onRound }) => {
  const [bet, setBet] = useState(10);
  const [level, setLevel] = useState<typeof LEVELS[number]>('easy');
  const [round, setRound] = useState<string | null>(null);
  const [lanes, setLanes] = useState<number[]>([]);
  const [step, setStep] = useState(0);
  const [dead, setDead] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [popup, setPopup] = useState<Popup>(null);

  const start = async () => {
    if (bet > coins) { toast.error('Itne coins nahi hain'); return; }
    setBusy(true);
    try {
      const r = await chickenStart(bet, level);
      setRound(r.round_id); setLanes(r.lanes); setStep(0); setDead(null); onCoins(r.coins);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const go = async () => {
    if (!round) return;
    setBusy(true);
    try {
      const r = await chickenStep(round);
      if (r.dead) {
        setDead(r.step); setRound(null); onCoins(r.coins); onRound();
        setPopup({ win: false, lines: [`Lane ${r.step} par gaadi aa gayi 🚗`] });
      } else if (r.cashed_out) {
        setStep(r.step); setRound(null); onCoins(r.coins); onRound();
        setPopup({ win: true, amount: r.payout, lines: [`Road poora cross! ${r.multiplier}x`] });
      } else setStep(r.step);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const cash = async () => {
    if (!round) return;
    setBusy(true);
    try {
      const r = await chickenCashout(round);
      setRound(null); onCoins(r.coins); onRound();
      setPopup({ win: true, amount: r.payout, lines: [`${r.multiplier}x par cash out`] });
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  const shownLanes = lanes.length ? lanes : Array.from({ length: 10 }, (_, i) => Number((1 + i * 0.15).toFixed(2)));
  const cur = step > 0 ? lanes[step - 1] : 1;

  return (
    <div className="min-h-full bg-[#2b2b3b] text-white pb-6">
      <div className="overflow-x-auto no-scrollbar">
        <div className="flex h-64 items-stretch" style={{ width: `${(shownLanes.length + 1) * 84}px` }}>
          <div className="w-[84px] shrink-0 bg-[#4b5d33] flex items-center justify-center text-4xl">{step === 0 && dead == null ? '🐔' : '🌳'}</div>
          {shownLanes.map((m, i) => {
            const idx = i + 1;
            const passed = idx < step || (idx === step && dead == null);
            const here = idx === step && dead == null;
            const boom = dead === idx;
            return (
              <div key={i} className="w-[84px] shrink-0 relative bg-[#3a3a4d] border-r-2 border-dashed border-white/30 flex flex-col items-center justify-center">
                {boom && <span className="absolute top-2 text-4xl animate-in slide-in-from-top">🚗</span>}
                <span className={cn('w-14 h-14 rounded-full flex items-center justify-center text-sm font-black border-4',
                  passed ? 'bg-amber-400 text-black border-amber-200' : 'bg-[#2b2b3b] border-white/20 text-white/80')}>
                  {here ? '🐔' : boom ? '💥' : `${m}x`}
                </span>
                <span className="mt-2 text-[10px] text-white/50">{m}x</span>
              </div>
            );
          })}
          <div className="w-[84px] shrink-0 bg-[#4b5d33] flex items-center justify-center text-3xl">🏁</div>
        </div>
      </div>
      <div className="p-3 space-y-3">
        <div className="grid grid-cols-4 gap-1.5">
          {LEVELS.map(l => (
            <button key={l} type="button" disabled={!!round || busy} onClick={() => setLevel(l)}
              className={cn('h-8 rounded-lg text-xs font-bold capitalize disabled:opacity-50', level === l ? 'bg-amber-400 text-black' : 'bg-white/10')}>{l}</button>
          ))}
        </div>
        <BetStepper dark value={bet} onChange={setBet} disabled={!!round || busy} />
        {round ? (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy || step === 0} onClick={cash} className="h-12 rounded-full bg-[#d07206] font-black disabled:opacity-50">CASH OUT {step > 0 ? fmt(bet * cur) : ''}</button>
            <button type="button" disabled={busy} onClick={go} className="h-12 rounded-full bg-[#28a909] font-black disabled:opacity-60">GO →</button>
          </div>
        ) : (
          <button type="button" disabled={busy} onClick={start} className="w-full h-12 rounded-full bg-[#28a909] font-black text-lg disabled:opacity-60">PLAY · {fmt(bet)}</button>
        )}
      </div>
      <ResultPopup data={popup} onClose={() => setPopup(null)} />
    </div>
  );
};
