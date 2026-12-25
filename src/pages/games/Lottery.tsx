import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, RefreshCw, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  LOTTERY_MODES, lotteryBet, lotteryState, type LotteryBet, type LotteryGame, type LotteryState,
} from '@/services/games';
import { fmt, ResultPopup, type PlayProps } from './common';

// ---------- helpers ----------
const GAME_TITLE: Record<LotteryGame, string> = { wingo: 'Win Go', k3: 'K3', d5: '5D', moto: 'MotoRace' };
const modeLabel = (s: number) => (s < 60 ? `${s}s` : `${s / 60}Min`);
const ballBg = (n: number) =>
  n === 0 ? 'bg-[linear-gradient(135deg,#fb5b5b_50%,#c86eff_50%)]'
  : n === 5 ? 'bg-[linear-gradient(135deg,#18b660_50%,#c86eff_50%)]'
  : n % 2 === 1 ? 'bg-[#18b660]' : 'bg-[#fb5b5b]';
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
/** Dice CSS se (har phone par same dikhe) */
const Die: React.FC<{ n: number; size?: number; className?: string }> = ({ n, size = 24, className }) => (
  <span className={cn('inline-grid grid-cols-3 grid-rows-3 bg-white rounded-[22%] shadow border border-neutral-200', className)}
    style={{ width: size, height: size, padding: size * 0.12 }}>
    {Array.from({ length: 9 }).map((_, i) => (
      <span key={i} className={cn('rounded-full m-auto', PIPS[n]?.includes(i) ? (n === 1 || n === 4 ? 'bg-rose-500' : 'bg-neutral-800') : '')}
        style={{ width: size * 0.18, height: size * 0.18 }} />
    ))}
  </span>
);
const K3_SUM_MULT: Record<number, number> = {
  3: 207.36, 4: 69.12, 5: 34.56, 6: 20.74, 7: 13.83, 8: 9.88, 9: 8.3, 10: 7.68,
  11: 7.68, 12: 8.3, 13: 9.88, 14: 13.83, 15: 20.74, 16: 34.56, 17: 69.12, 18: 207.36,
};
const BIKE_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#a3a3a3', '#14b8a6'];

const choiceLabel = (game: LotteryGame, c: string) => {
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (game === 'k3' && c.startsWith('s:')) return `Total ${c.slice(2)}`;
  if (game === 'k3' && c === 'triple') return 'Any 3 same';
  if (game === 'd5') { const [p, o] = c.split(':'); return `${p === 'S' ? 'Sum' : p} ${cap(o)}`; }
  if (game === 'moto' && c.startsWith('n:')) return `Bike ${c.slice(2)}`;
  return /^\d$/.test(c) ? `Number ${c}` : cap(c);
};
const choiceColor = (game: LotteryGame, c: string) => {
  if (game === 'wingo') {
    if (c === 'green') return 'bg-[#18b660]'; if (c === 'red') return 'bg-[#fb5b5b]'; if (c === 'violet') return 'bg-[#c86eff]';
    if (c === 'big') return 'bg-[#ffa82e]'; if (c === 'small') return 'bg-[#5088d3]';
    if (/^\d$/.test(c)) return ballBg(Number(c));
  }
  if (c.endsWith('big')) return 'bg-[#ffa82e]'; if (c.endsWith('small')) return 'bg-[#5088d3]';
  if (c.endsWith('odd')) return 'bg-[#fb5b5b]'; if (c.endsWith('even')) return 'bg-[#18b660]';
  return 'bg-rose-500';
};

const ResultCell: React.FC<{ game: LotteryGame; r: any; small?: boolean }> = ({ game, r, small }) => {
  if (!r) return null;
  if (game === 'wingo') return <span className={cn('inline-flex items-center justify-center rounded-full text-white font-black', small ? 'w-6 h-6 text-xs' : 'w-8 h-8', ballBg(r.number))}>{r.number}</span>;
  if (game === 'k3') return <span className="inline-flex gap-0.5">{(r.dice as number[]).map((d, i) => <Die key={i} n={d} size={small ? 18 : 26} />)}</span>;
  if (game === 'd5') return <span className="inline-flex gap-0.5">{(r.digits as number[]).map((d, i) => <span key={i} className={cn('rounded-full border border-neutral-300 font-bold flex items-center justify-center', small ? 'w-5 h-5 text-[10px]' : 'w-7 h-7 text-sm')}>{d}</span>)}</span>;
  return <span className="inline-flex items-center justify-center rounded-md text-white font-black w-7 h-7" style={{ background: BIKE_COLORS[r.winner - 1] }}>{r.winner}</span>;
};

// ---------- bet sheet (Daman jaisa: balance x quantity x multiplier) ----------
const BetSheet: React.FC<{
  game: LotteryGame; mode: number; choice: string | null; coins: number; locked: boolean;
  onClose: () => void; onPlaced: (coins: number) => void;
}> = ({ game, mode, choice, coins, locked, onClose, onPlaced }) => {
  const [base, setBase] = useState(1);
  const [qty, setQty] = useState(1);
  const [x, setX] = useState(1);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (choice) { setBase(1); setQty(1); setX(1); } }, [choice]);
  if (!choice) return null;
  const total = base * qty * x;
  const place = async () => {
    if (locked) { toast.error('Last 5 second me bet band hai'); return; }
    if (total > coins) { toast.error('Itne coins nahi hain'); return; }
    setBusy(true);
    try {
      const r = await lotteryBet(game, mode, choice, total);
      toast.success(`Bet lag gayi · ${fmt(total)} coins`);
      onPlaced(r.coins); onClose();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[110] flex flex-col justify-end bg-black/50" onClick={onClose}>
      <div className="bg-white text-neutral-900 rounded-t-3xl overflow-hidden animate-in slide-in-from-bottom" onClick={e => e.stopPropagation()}>
        <div className={cn('text-white text-center pt-4 pb-6 relative', choiceColor(game, choice))}>
          <p className="font-bold">{GAME_TITLE[game]} {modeLabel(mode)}</p>
          <p className="mt-2 inline-block rounded-full bg-white text-neutral-800 px-4 py-1 text-sm font-semibold">Select {choiceLabel(game, choice)}</p>
        </div>
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">Balance</span>
            <div className="flex gap-1.5">
              {[1, 10, 100, 1000].map(b => (
                <button key={b} type="button" onClick={() => setBase(b)}
                  className={cn('h-8 px-3 rounded-md text-sm font-bold', base === b ? choiceColor(game, choice) + ' text-white' : 'bg-neutral-100')}>{b}</button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Quantity</span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setQty(q => Math.max(1, q - 1))} className={cn('w-8 h-8 rounded-md text-white font-black', choiceColor(game, choice))}>−</button>
              <input value={qty} inputMode="numeric" onChange={e => setQty(Math.max(1, Math.min(999, Number(e.target.value.replace(/\D/g, '')) || 1)))}
                className="w-16 h-8 rounded-md border border-neutral-300 text-center font-bold outline-none" />
              <button type="button" onClick={() => setQty(q => Math.min(999, q + 1))} className={cn('w-8 h-8 rounded-md text-white font-black', choiceColor(game, choice))}>+</button>
            </div>
          </div>
          <div className="flex gap-1.5 justify-end flex-wrap">
            {[1, 5, 10, 20, 50, 100].map(m => (
              <button key={m} type="button" onClick={() => setX(m)}
                className={cn('h-8 px-2.5 rounded-md text-xs font-bold', x === m ? choiceColor(game, choice) + ' text-white' : 'bg-neutral-100')}>X{m}</button>
            ))}
          </div>
        </div>
        <div className="flex h-14">
          <button type="button" onClick={onClose} className="flex-1 bg-neutral-100 font-semibold">Cancel</button>
          <button type="button" disabled={busy} onClick={place} className={cn('flex-[2] text-white font-bold disabled:opacity-60', choiceColor(game, choice))}>
            {busy ? 'Lag rahi hai…' : `Total amount ${fmt(total)}`}
          </button>
        </div>
      </div>
    </div>
  );
};

// ---------- MotoRace track ----------
const MotoTrack: React.FC<{ result: any; racing: boolean }> = ({ result, racing }) => {
  const order: number[] = result?.order || [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const place = (b: number) => order.indexOf(b);
  return (
    <div className="rounded-xl bg-[repeating-linear-gradient(90deg,#3f3f46_0_18px,#52525b_18px_36px)] p-2 space-y-1 relative overflow-hidden">
      <div className="absolute right-6 top-0 bottom-0 w-2 bg-[repeating-linear-gradient(0deg,#fff_0_6px,#000_6px_12px)]" />
      {Array.from({ length: 10 }).map((_, i) => {
        const b = i + 1; const p = place(b);
        const left = racing ? 0 : result ? 82 - p * 7 : 0;
        return (
          <div key={b} className="h-5 relative">
            <span className={cn('absolute top-0 text-base leading-5', racing && 'animate-pulse')}
              style={{ left: `${left}%`, transition: racing ? 'none' : `left ${2.2 + p * 0.12}s cubic-bezier(.3,.7,.3,1)` }}>
              <span className="inline-flex items-center gap-0.5"><span className="text-[10px] font-black text-white rounded px-1" style={{ background: BIKE_COLORS[i] }}>{b}</span>🏍️</span>
            </span>
          </div>
        );
      })}
    </div>
  );
};

// ---------- main ----------
const LotteryGamePage: React.FC<PlayProps & { game: LotteryGame }> = ({ game, coins, onCoins, onRound }) => {
  const modes = LOTTERY_MODES[game];
  const [mode, setMode] = useState(modes[0]);
  const [st, setSt] = useState<LotteryState | null>(null);
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [tab, setTab] = useState<'history' | 'chart' | 'mine'>('history');
  const [choice, setChoice] = useState<string | null>(null);
  const [popup, setPopup] = useState<{ win: boolean; title?: string; lines?: string[]; amount?: number } | null>(null);
  const [sub, setSub] = useState('A'); // 5D position / K3 tab
  const [racing, setRacing] = useState(false);
  const watching = useRef<number | null>(null); // period jisme meri bet lagi
  const loadingRef = useRef(false);

  const load = useCallback(async (m = mode) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const s = await lotteryState(game, m, 30);
      setOffset(s.now - Date.now());
      setSt(s); onCoins(s.coins);
      // meri pichhle period ki bets ka result popup
      const w = watching.current;
      if (w != null && s.period > w) {
        const mine = s.my_bets.filter(b => b.period === w && b.mode === m && b.status !== 'pending');
        if (mine.length) {
          const won = mine.reduce((a, b) => a + b.payout, 0);
          const r = mine[0].result;
          const resText = game === 'wingo' ? `Result: ${r.number} · ${r.big ? 'Big' : 'Small'}`
            : game === 'k3' ? `Result: ${r.dice.join(' ')} = ${r.sum}`
            : game === 'd5' ? `Result: ${r.digits.join(' ')} · Sum ${r.sum}`
            : `Winner: Bike ${r.winner}`;
          setPopup({ win: won > 0, lines: [resText, `Period ${w}`], amount: won });
          onRound();
        }
        watching.current = null;
      }
    } catch (e) { toast.error((e as Error).message); }
    finally { loadingRef.current = false; }
  }, [game, mode, onCoins, onRound]);

  useEffect(() => { setSt(null); watching.current = null; load(mode); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // clock
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 200); return () => clearInterval(t); }, []);
  const serverNow = now + offset;
  const remainMs = st ? Math.max(0, st.ends_at - serverNow) : 0;
  const remain = Math.ceil(remainMs / 1000);
  const locked = !!st && remainMs < 5000;

  // period khatam -> naya state
  useEffect(() => {
    if (!st) return;
    if (remainMs <= 0) {
      if (game === 'moto') setRacing(true);
      const t = setTimeout(() => { load(mode).then(() => setTimeout(() => setRacing(false), 50)); }, 700);
      return () => clearTimeout(t);
    }
  }, [remainMs <= 0, st?.period]); // eslint-disable-line react-hooks/exhaustive-deps

  // har 20s halka refresh (doosri device ki bets)
  useEffect(() => { const t = setInterval(() => load(mode), 20000); return () => clearInterval(t); }, [load, mode]);

  const last = st?.history?.[0]?.result;
  const mm = String(Math.floor(remain / 60)).padStart(2, '0');
  const ss = String(remain % 60).padStart(2, '0');

  const pick = (c: string) => {
    if (locked) { toast.error('Last 5 second me bet band hai'); return; }
    setChoice(c);
  };
  const onPlaced = (c: number) => { onCoins(c); if (st) watching.current = st.period; load(mode); };

  const myBets = useMemo(() => (st?.my_bets || []).filter(b => b.mode === mode), [st, mode]);

  // ---------- bet boards ----------
  const board = () => {
    if (game === 'wingo') {
      return (
        <>
          <div className="grid grid-cols-3 gap-2.5">
            <button type="button" onClick={() => pick('green')} className="h-10 rounded-tr-xl rounded-bl-xl bg-[#18b660] text-white font-semibold shadow">Green</button>
            <button type="button" onClick={() => pick('violet')} className="h-10 rounded-lg bg-[#c86eff] text-white font-semibold shadow">Violet</button>
            <button type="button" onClick={() => pick('red')} className="h-10 rounded-tl-xl rounded-br-xl bg-[#fb5b5b] text-white font-semibold shadow">Red</button>
          </div>
          <div className="rounded-2xl bg-neutral-100 p-2.5 grid grid-cols-5 gap-2.5">
            {Array.from({ length: 10 }).map((_, n) => (
              <button key={n} type="button" onClick={() => pick(String(n))}
                className={cn('aspect-square rounded-full text-white text-xl font-black shadow-inner border-4 border-white/70 active:scale-90 transition-transform', ballBg(n))}>{n}</button>
            ))}
          </div>
          <div className="flex rounded-full overflow-hidden h-10 font-semibold text-white">
            <button type="button" onClick={() => pick('big')} className="flex-1 bg-[#ffa82e]">Big</button>
            <button type="button" onClick={() => pick('small')} className="flex-1 bg-[#5088d3]">Small</button>
          </div>
        </>
      );
    }
    if (game === 'k3') {
      return (
        <>
          <div className="flex gap-2">
            {[['A', 'Total'], ['T', '3 same']].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setSub(k)}
                className={cn('flex-1 h-9 rounded-lg text-sm font-bold', sub === k ? 'bg-rose-500 text-white' : 'bg-neutral-100 text-neutral-600')}>{l}</button>
            ))}
          </div>
          {sub === 'T' ? (
            <button type="button" onClick={() => pick('triple')} className="w-full rounded-xl bg-violet-500 text-white py-4 font-bold">
              Any 3 same (1-1-1 … 6-6-6) · 34.56X
            </button>
          ) : (
            <>
              <div className="grid grid-cols-4 gap-2">
                {Object.entries(K3_SUM_MULT).map(([s, m]) => (
                  <button key={s} type="button" onClick={() => pick(`s:${s}`)} className="flex flex-col items-center active:scale-95">
                    <span className={cn('w-11 h-11 rounded-full flex items-center justify-center text-white font-black text-lg shadow', Number(s) % 2 ? 'bg-[#fb5b5b]' : 'bg-[#18b660]')}>{s}</span>
                    <span className="text-[10px] text-neutral-500 mt-0.5">{m}X</span>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {[['big', 'Big', '#ffa82e'], ['small', 'Small', '#5088d3'], ['odd', 'Odd', '#fb5b5b'], ['even', 'Even', '#18b660']].map(([c, l, col]) => (
                  <button key={c} type="button" onClick={() => pick(c)} className="h-12 rounded-lg text-white font-bold flex flex-col items-center justify-center" style={{ background: col }}>
                    <span>{l}</span><span className="text-[10px] opacity-90">1.92X</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      );
    }
    if (game === 'd5') {
      return (
        <>
          <div className="flex gap-1.5">
            {['A', 'B', 'C', 'D', 'E', 'SUM'].map(p => (
              <button key={p} type="button" onClick={() => setSub(p)}
                className={cn('flex-1 h-9 rounded-full text-sm font-bold', sub === p ? 'bg-rose-500 text-white' : 'bg-neutral-100 text-neutral-600')}>{p}</button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[['big', 'Big', '#ffa82e'], ['small', 'Small', '#5088d3'], ['odd', 'Odd', '#fb5b5b'], ['even', 'Even', '#18b660']].map(([c, l, col]) => (
              <button key={c} type="button" onClick={() => pick(`${sub === 'SUM' ? 'S' : sub}:${c}`)} className="h-12 rounded-lg text-white font-bold flex flex-col items-center justify-center" style={{ background: col }}>
                <span>{l}</span><span className="text-[10px] opacity-90">1.96X</span>
              </button>
            ))}
          </div>
          {sub !== 'SUM' && (
            <div className="grid grid-cols-5 gap-2.5">
              {Array.from({ length: 10 }).map((_, n) => (
                <button key={n} type="button" onClick={() => pick(`${sub}:${n}`)} className="flex flex-col items-center active:scale-95">
                  <span className="w-11 h-11 rounded-full border-2 border-neutral-300 flex items-center justify-center font-black text-lg">{n}</span>
                  <span className="text-[10px] text-neutral-500 mt-0.5">9.6X</span>
                </button>
              ))}
            </div>
          )}
        </>
      );
    }
    return (
      <>
        <div className="grid grid-cols-5 gap-2">
          {Array.from({ length: 10 }).map((_, i) => (
            <button key={i} type="button" onClick={() => pick(`n:${i + 1}`)} className="flex flex-col items-center active:scale-95">
              <span className="w-11 h-11 rounded-lg text-white font-black text-lg flex items-center justify-center shadow" style={{ background: BIKE_COLORS[i] }}>{i + 1}</span>
              <span className="text-[10px] text-neutral-500 mt-0.5">9.6X</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {[['big', 'Big 6-10', '#ffa82e'], ['small', 'Small 1-5', '#5088d3'], ['odd', 'Odd', '#fb5b5b'], ['even', 'Even', '#18b660']].map(([c, l, col]) => (
            <button key={c} type="button" onClick={() => pick(c)} className="h-12 rounded-lg text-white font-bold text-sm flex flex-col items-center justify-center" style={{ background: col }}>
              <span>{l}</span><span className="text-[10px] opacity-90">1.96X</span>
            </button>
          ))}
        </div>
      </>
    );
  };

  return (
    <div className="min-h-full bg-[#f7f8ff] text-neutral-900 pb-10">
      {/* wallet */}
      <div className="bg-gradient-to-b from-[#f95959] to-[#ff9a8e] px-3 pt-3 pb-12">
        <div className="rounded-2xl bg-white p-4 text-center shadow">
          <p className="text-2xl font-black tabular-nums flex items-center justify-center gap-2">
            🪙 {fmt(coins)}
            <button type="button" aria-label="Refresh" onClick={() => load(mode)} className="text-neutral-400"><RefreshCw className="w-4 h-4" /></button>
          </p>
          <p className="text-xs text-neutral-500 mt-0.5">Wallet coins (sirf khel ke coins, real paisa nahi)</p>
        </div>
      </div>
      <div className="px-3 -mt-9 space-y-3">
        <div className="rounded-full bg-white shadow-sm px-3 h-9 flex items-center gap-2 text-xs text-neutral-600">
          <Volume2 className="w-4 h-4 text-rose-500 shrink-0" />
          <span className="truncate">Har {GAME_TITLE[game]} period ka result sabke liye ek hi hota hai. Last 5 second me bet band.</span>
        </div>

        {/* modes */}
        <div className="grid gap-1 rounded-2xl bg-white shadow-sm p-1" style={{ gridTemplateColumns: `repeat(${modes.length},minmax(0,1fr))` }}>
          {modes.map(m => (
            <button key={m} type="button" onClick={() => setMode(m)}
              className={cn('rounded-xl py-2 flex flex-col items-center gap-0.5 text-xs font-semibold',
                mode === m ? 'bg-gradient-to-b from-[#f95959] to-[#ff9a8e] text-white' : 'text-neutral-500')}>
              <Clock className="w-6 h-6" />
              <span className="leading-tight text-center">{GAME_TITLE[game]}<br />{modeLabel(m)}</span>
            </button>
          ))}
        </div>

        {/* timer */}
        <div className="rounded-2xl bg-gradient-to-r from-[#f95959] to-[#ff8a7a] text-white p-3 flex gap-3">
          <div className="flex-1 min-w-0">
            <span className="inline-block rounded-full border border-white/70 px-2 py-0.5 text-[11px]">How to play</span>
            <p className="text-sm font-semibold mt-1">{GAME_TITLE[game]} {modeLabel(mode)}</p>
            <div className="flex gap-1 mt-1.5 flex-wrap">
              {(st?.history || []).slice(0, 5).map(h => <ResultCell key={h.period} game={game} r={h.result} small />)}
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="text-xs">Time remaining</p>
            <div className="flex gap-0.5 justify-end mt-1">
              {[...mm, ':', ...ss].map((c, i) => (
                <span key={i} className={cn('font-black text-lg text-rose-500', c === ':' ? 'text-white px-0.5' : 'bg-white rounded w-5 h-7 flex items-center justify-center')}>{c}</span>
              ))}
            </div>
            <p className="text-xs mt-1 tabular-nums opacity-90">{st ? st.period : '…'}</p>
          </div>
        </div>

        {/* last result big (K3/5D/Moto) */}
        {game !== 'wingo' && (
          <div className="rounded-2xl bg-white shadow-sm p-3">
            {game === 'moto' ? <MotoTrack result={last} racing={racing} /> : (
              <div className="flex items-center justify-center gap-3 py-2 rounded-xl bg-[#00b977]/90 text-white">
                {game === 'k3' && last && (last.dice as number[]).map((d: number, i: number) => <Die key={i} n={d} size={52} className={racing ? 'animate-bounce' : ''} />)}
                {game === 'd5' && last && (last.digits as number[]).map((d: number, i: number) => (
                  <span key={i} className="flex flex-col items-center"><span className="text-[10px] opacity-80">{'ABCDE'[i]}</span>
                    <span className="w-10 h-10 rounded-full bg-white text-neutral-900 font-black text-xl flex items-center justify-center">{d}</span></span>
                ))}
                {!last && <span className="text-sm py-3">Result aa raha hai…</span>}
              </div>
            )}
          </div>
        )}

        {/* bet board */}
        <div className="relative rounded-2xl bg-white shadow-sm p-3 space-y-3">
          {board()}
          {locked && st && (
            <div className="absolute inset-0 z-10 rounded-2xl bg-black/75 flex items-center justify-center gap-3">
              {String(remain).padStart(2, '0').split('').map((d, i) => (
                <span key={i} className="w-20 h-28 rounded-2xl bg-neutral-900 text-[#ff6c6c] text-8xl font-black flex items-center justify-center">{d}</span>
              ))}
            </div>
          )}
        </div>

        {/* tabs */}
        <div className="grid grid-cols-3 gap-2">
          {[['history', 'Game history'], ['chart', 'Chart'], ['mine', 'My history']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k as any)}
              className={cn('h-10 rounded-lg text-sm font-semibold', tab === k ? 'bg-gradient-to-r from-[#f95959] to-[#ff9a8e] text-white' : 'bg-white text-neutral-500 shadow-sm')}>{l}</button>
          ))}
        </div>

        {tab === 'history' && (
          <div className="rounded-2xl bg-white shadow-sm overflow-hidden text-sm">
            <div className="grid grid-cols-[1.4fr_1fr_1fr] bg-[#f95959] text-white font-semibold text-center py-2">
              <span>Period</span><span>Result</span><span>{game === 'wingo' ? 'Big Small' : game === 'moto' ? 'Big Small' : 'Sum'}</span>
            </div>
            {(st?.history || []).map(h => (
              <div key={h.period} className="grid grid-cols-[1.4fr_1fr_1fr] items-center text-center py-2 border-b border-neutral-100">
                <span className="text-xs tabular-nums text-neutral-600">{h.period}</span>
                <span className="flex justify-center"><ResultCell game={game} r={h.result} small /></span>
                <span className="text-xs font-semibold text-neutral-600">
                  {game === 'wingo' ? (h.result.big ? 'Big' : 'Small')
                    : game === 'moto' ? (h.result.winner >= 6 ? 'Big' : 'Small')
                    : `${h.result.sum} · ${game === 'k3' ? (h.result.sum >= 11 ? 'Big' : 'Small') : (h.result.sum >= 23 ? 'Big' : 'Small')}`}
                </span>
              </div>
            ))}
            {!st && <p className="text-center py-6 text-neutral-400">Load ho raha hai…</p>}
          </div>
        )}

        {tab === 'chart' && (
          <div className="rounded-2xl bg-white shadow-sm p-3 space-y-1.5">
            <p className="text-xs text-neutral-500 mb-1">Pichhle {st?.history.length || 0} result ka trend</p>
            {(st?.history || []).map(h => {
              const v = game === 'wingo' ? h.result.number : game === 'moto' ? h.result.winner - 1 : null;
              return (
                <div key={h.period} className="flex items-center gap-2">
                  <span className="text-[10px] tabular-nums text-neutral-400 w-20 shrink-0">{String(h.period).slice(-6)}</span>
                  {v != null ? (
                    <div className="flex gap-1">
                      {Array.from({ length: 10 }).map((_, n) => (
                        <span key={n} className={cn('w-5 h-5 rounded-full text-[10px] flex items-center justify-center font-bold',
                          n === v ? (game === 'wingo' ? ballBg(n) + ' text-white' : 'text-white') : 'border border-neutral-200 text-neutral-300')}
                          style={n === v && game === 'moto' ? { background: BIKE_COLORS[n] } : undefined}>{game === 'moto' ? n + 1 : n}</span>
                      ))}
                    </div>
                  ) : <ResultCell game={game} r={h.result} small />}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'mine' && (
          <div className="rounded-2xl bg-white shadow-sm divide-y divide-neutral-100">
            {myBets.length === 0 && <p className="text-center py-6 text-sm text-neutral-400">Abhi koi bet nahi</p>}
            {myBets.map((b: LotteryBet) => (
              <div key={b.id} className="flex items-center gap-3 p-3">
                <span className={cn('min-w-10 h-10 px-1 rounded-lg text-white text-[11px] font-bold flex items-center justify-center text-center leading-tight', choiceColor(game, b.choice))}>{choiceLabel(game, b.choice)}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs tabular-nums text-neutral-700">{b.period}</p>
                  <p className="text-[11px] text-neutral-400">{new Date(b.created_at).toLocaleString()}</p>
                </div>
                <div className="text-right">
                  <span className={cn('inline-block rounded-md border px-2 text-xs font-semibold',
                    b.status === 'won' ? 'border-emerald-500 text-emerald-600' : b.status === 'lost' ? 'border-rose-500 text-rose-500' : 'border-amber-500 text-amber-600')}>
                    {b.status === 'won' ? 'Succeed' : b.status === 'lost' ? 'Failed' : 'Pending'}
                  </span>
                  <p className={cn('text-sm font-bold', b.status === 'won' ? 'text-emerald-600' : b.status === 'lost' ? 'text-rose-500' : 'text-neutral-500')}>
                    {b.status === 'won' ? `+${fmt(b.payout)}` : b.status === 'lost' ? `-${fmt(b.amount)}` : fmt(b.amount)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <BetSheet game={game} mode={mode} choice={choice} coins={coins} locked={locked} onClose={() => setChoice(null)} onPlaced={onPlaced} />
      <ResultPopup data={popup} onClose={() => setPopup(null)} />
    </div>
  );
};

export default LotteryGamePage;
