import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HelpCircle, Menu, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  AVIATOR_K, aviatorBet, aviatorCancel, aviatorCashout, aviatorState, type AviatorBet, type AviatorState,
} from '@/services/games';
import { fmt, type PlayProps } from './common';

const multAt = (ms: number) => Math.max(1, Math.floor(Math.exp(AVIATOR_K * Math.max(0, ms)) * 100) / 100);
const histColor = (m: number) => (m < 2 ? 'text-sky-400' : m < 10 ? 'text-violet-400' : 'text-pink-400');

const Plane: React.FC<{ className?: string; style?: React.CSSProperties }> = ({ className, style }) => (
  <svg viewBox="0 0 64 32" className={className} style={style} aria-hidden>
    <path d="M2 18 L14 14 L40 12 C50 11 58 13 62 16 C58 19 50 21 40 20 L14 18 Z" fill="#e50539" />
    <path d="M26 13 L34 2 L40 2 L36 13 Z M26 19 L34 30 L40 30 L36 19 Z" fill="#c10430" />
    <path d="M4 12 L10 6 L14 6 L12 15 Z" fill="#c10430" />
    <circle cx="60" cy="16" r="2" fill="#fff" />
    <rect x="61" y="6" width="2" height="20" rx="1" fill="#fff" opacity=".7" />
  </svg>
);

// ---------- ek bet panel ----------
const BetPanel: React.FC<{
  slot: 1 | 2; st: AviatorState | null; phase: Phase; mult: number; coins: number;
  onDone: () => void; onCoins: (c: number) => void;
}> = ({ slot, st, phase, mult, coins, onDone, onCoins }) => {
  const [tab, setTab] = useState<'bet' | 'auto'>('bet');
  const [amount, setAmount] = useState(slot === 1 ? 10 : 20);
  const [autoOn, setAutoOn] = useState(false);
  const [autoX, setAutoX] = useState('2.00');
  const [busy, setBusy] = useState(false);

  const mine: AviatorBet | undefined = st?.my.find(b => b.slot === slot &&
    (b.status === 'queued' || (b.round_id === st.round.id && b.status !== 'cancelled')));
  const clamp = (n: number) => Math.max(10, Math.min(1000, Math.floor(n || 0)));

  const act = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!mine || mine.status === 'cashed' || mine.status === 'lost') {
        if (amount > coins) throw new Error('Itne coins nahi hain');
        const ax = autoOn ? Math.max(1.01, Number(autoX) || 2) : null;
        const r = await aviatorBet(slot, amount, ax);
        onCoins(r.coins);
      } else if (mine.status === 'queued' || (mine.status === 'placed' && phase !== 'flying')) {
        const r = await aviatorCancel(mine.id);
        onCoins(r.coins);
      } else if (mine.status === 'placed' && phase === 'flying') {
        const r = await aviatorCashout(mine.id);
        onCoins(r.coins);
        toast.success(`You have cashed out! ${Number(r.mult).toFixed(2)}x · +${fmt(r.payout)} coins`);
      }
      onDone();
    } catch (e) { toast.error((e as Error).message); onDone(); }
    finally { setBusy(false); }
  };

  const waiting = mine && (mine.status === 'queued' || (mine.status === 'placed' && phase !== 'flying'));
  const cashing = mine && mine.status === 'placed' && phase === 'flying';
  const lockedInputs = !!(waiting || cashing);

  return (
    <div className={cn('rounded-2xl bg-[#1b1c1d] p-3 border', cashing ? 'border-orange-500' : waiting ? 'border-rose-700' : 'border-transparent')}>
      <div className="mx-auto w-40 grid grid-cols-2 rounded-full bg-[#141516] p-0.5 text-xs mb-3">
        {(['bet', 'auto'] as const).map(t => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={cn('h-6 rounded-full capitalize', tab === t ? 'bg-[#2c2d30] text-white' : 'text-neutral-400')}>{t === 'bet' ? 'Bet' : 'Auto'}</button>
        ))}
      </div>
      <div className="flex gap-2">
        <div className={cn('w-[46%] space-y-1.5', lockedInputs && 'opacity-50 pointer-events-none')}>
          <div className="flex items-center rounded-full bg-black h-9 px-1">
            <button type="button" onClick={() => setAmount(a => clamp(a - 10))} className="w-6 h-6 rounded-full border border-neutral-600 text-neutral-400 flex items-center justify-center"><Minus className="w-3 h-3" /></button>
            <input inputMode="numeric" value={amount} onChange={e => setAmount(Number(e.target.value.replace(/\D/g, '')) || 0)} onBlur={() => setAmount(clamp(amount))}
              className="flex-1 min-w-0 bg-transparent text-center text-white font-bold outline-none" />
            <button type="button" onClick={() => setAmount(a => clamp(a + 10))} className="w-6 h-6 rounded-full border border-neutral-600 text-neutral-400 flex items-center justify-center"><Plus className="w-3 h-3" /></button>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {[10, 100, 500, 1000].map(v => (
              <button key={v} type="button" onClick={() => setAmount(v)} className="h-5 rounded-full bg-[#141516] text-neutral-400 text-[11px]">{v.toLocaleString('en-IN')}</button>
            ))}
          </div>
        </div>
        <div className="flex-1 flex flex-col">
          {waiting && <p className="text-[10px] text-center text-neutral-400 mb-0.5">WAITING FOR NEXT ROUND</p>}
          <button type="button" disabled={busy} onClick={act}
            className={cn('flex-1 min-h-[60px] rounded-2xl border font-medium text-white leading-tight shadow-inner active:scale-[0.98] transition-transform disabled:opacity-80',
              cashing ? 'bg-[#d07206] border-[#ffbd71]' : waiting ? 'bg-[#cb011a] border-[#ff7d8f]' : 'bg-[#28a909] border-[#b2f2a3]')}>
            {cashing ? (
              <><span className="block text-lg">CASH OUT</span><span className="block text-xl font-bold">{fmt(mine!.amount * mult)}</span></>
            ) : waiting ? <span className="text-xl">CANCEL</span> : (
              <><span className="block text-lg">BET</span><span className="block text-lg">{fmt(amount)} coins</span></>
            )}
          </button>
        </div>
      </div>
      {tab === 'auto' && (
        <div className={cn('mt-3 pt-3 border-t border-neutral-800 flex items-center justify-between text-xs text-neutral-400', lockedInputs && 'opacity-50 pointer-events-none')}>
          <label className="flex items-center gap-2">
            <span>Auto Cash Out</span>
            <button type="button" onClick={() => setAutoOn(v => !v)} className={cn('w-9 h-5 rounded-full relative transition-colors', autoOn ? 'bg-[#60ae05]' : 'bg-neutral-600')}>
              <span className={cn('absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all', autoOn ? 'left-[18px]' : 'left-0.5')} />
            </button>
          </label>
          <div className={cn('flex items-center rounded-full bg-black h-7 px-3 gap-1', !autoOn && 'opacity-40')}>
            <input disabled={!autoOn} value={autoX} inputMode="decimal" onChange={e => setAutoX(e.target.value.replace(/[^\d.]/g, ''))}
              onBlur={() => setAutoX(Math.min(500, Math.max(1.01, Number(autoX) || 2)).toFixed(2))}
              className="w-14 bg-transparent text-white text-center font-bold outline-none" />
            <span>x</span>
          </div>
        </div>
      )}
      {mine?.status === 'placed' && mine.auto_cashout && (
        <p className="text-[10px] text-center text-neutral-500 mt-1.5">Auto cash out {Number(mine.auto_cashout).toFixed(2)}x</p>
      )}
    </div>
  );
};

type Phase = 'loading' | 'waiting' | 'flying' | 'crashed';

const AviatorGame: React.FC<PlayProps> = ({ coins, onCoins, onRound }) => {
  const [splash, setSplash] = useState(0);
  const [st, setSt] = useState<AviatorState | null>(null);
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<'all' | 'my' | 'top'>('all');
  const loading = useRef(false);
  const lastRound = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const s = await aviatorState();
      setOffset(s.now - Date.now());
      if (lastRound.current !== null && s.round.id !== lastRound.current) onRound();
      lastRound.current = s.round.id;
      setSt(s); onCoins(s.coins);
    } catch (e) { /* network blip: agle poll me */ }
    finally { loading.current = false; }
  }, [onCoins, onRound]);

  // loading splash (Daman jaisa 0% -> 100%)
  useEffect(() => {
    load();
    const t = setInterval(() => setSplash(p => (p >= 100 ? 100 : p + 7)), 70);
    return () => clearInterval(t);
  }, [load]);

  // animation frame
  useEffect(() => {
    let raf = 0;
    const loop = () => { setTick(t => (t + 1) % 1e9); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const now = Date.now() + offset;
  let phase: Phase = 'loading';
  let mult = 1;
  if (st) {
    if (now >= st.round.starts_at) { phase = 'flying'; mult = multAt(now - st.round.starts_at); }
    else if (st.prev && now - st.prev.crashed_at < 3000) { phase = 'crashed'; mult = Number(st.prev.crash); }
    else phase = 'waiting';
  }

  // polling: udte waqt jaldi (crash pata karne ke liye)
  useEffect(() => {
    const t = setInterval(() => load(), phase === 'flying' ? 700 : 1500);
    return () => clearInterval(t);
  }, [phase, load]);

  void tick;
  const waitTotal = 6000;
  const waitLeft = st ? Math.max(0, st.round.starts_at - now) : 0;
  const curve = Math.min(1, Math.log(mult) / Math.log(phase === 'flying' ? Math.max(2, mult * 1.15) : 2));
  const px = phase === 'flying' ? 8 + Math.min(1, (now - (st?.round.starts_at || now)) / 8000) * 72 : 80;
  const py = phase === 'flying' ? 12 + curve * 58 : 70;

  if (splash < 100 || !st) {
    return (
      <div className="min-h-[calc(100vh-48px)] bg-black flex flex-col items-center justify-center px-6 text-center">
        <Plane className="w-40 h-20" />
        <p className="text-[#e50539] text-5xl font-black italic tracking-tight">Aviator</p>
        <div className="w-56 h-1 bg-neutral-800 rounded-full mt-3 overflow-hidden"><div className="h-full bg-[#e50539]" style={{ width: `${splash}%` }} /></div>
        <p className="text-[#e50539] text-xs mt-1">{splash}%</p>
        <p className="text-neutral-300 text-sm mt-6"><span className="text-[#e50539] font-black italic">Aviator</span> sabke liye ek hi live round hai.</p>
        <p className="text-neutral-500 text-xs mt-2">Sirf coins se khela jata hai — real paisa na lagta hai na nikalta hai.</p>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-48px)] bg-[#0e0e0e] text-white pb-8">
      <div className="flex items-center justify-between px-3 h-10 bg-[#1b1c1d]">
        <span className="flex items-center gap-2"><span className="text-[#e50539] text-xl font-black italic">Aviator</span><HelpCircle className="w-4 h-4 text-neutral-500" /></span>
        <span className="flex items-center gap-3"><span className="text-[#28a909] font-bold tabular-nums">{fmt(coins)} <span className="text-neutral-400 text-xs">coins</span></span><Menu className="w-5 h-5 text-neutral-400" /></span>
      </div>
      <div className="flex gap-2 overflow-x-auto px-3 py-2 no-scrollbar text-xs font-bold">
        {st.history.map((m, i) => <span key={i} className={cn('shrink-0 rounded-full bg-black/60 px-2 py-0.5', histColor(Number(m)))}>{Number(m).toFixed(2)}x</span>)}
      </div>
      <div className="flex justify-between px-3 text-[10px] text-neutral-500"><span>Round ID: {st.round.id}</span><span>Players: {st.bets_count}</span></div>

      {/* sky */}
      <div className="mx-2 mt-1 relative h-56 rounded-2xl overflow-hidden border border-neutral-800 bg-[radial-gradient(ellipse_at_center,#3b0a63_0%,#120a1f_55%,#000_100%)]">
        <div className="absolute left-2 top-2 bottom-4 flex flex-col justify-between">{Array.from({ length: 8 }).map((_, i) => <span key={i} className="w-1 h-1 rounded-full bg-sky-400/70" />)}</div>
        <div className="absolute left-4 right-2 bottom-1.5 flex justify-between">{Array.from({ length: 10 }).map((_, i) => <span key={i} className="w-1 h-1 rounded-full bg-white/60" />)}</div>
        {phase === 'flying' && (
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
            <path d={`M4,96 Q${px * 0.6},96 ${px},${100 - py} L${px},96 Z`} fill="rgba(229,5,57,.35)" />
            <path d={`M4,96 Q${px * 0.6},96 ${px},${100 - py}`} stroke="#e50539" strokeWidth="1.2" fill="none" />
          </svg>
        )}
        {phase === 'flying' && <Plane className="absolute w-20 h-10 -translate-x-1/3 translate-y-1/2" style={{ left: `${px}%`, bottom: `${py}%` }} />}
        {phase === 'crashed' && <Plane className="absolute w-20 h-10 opacity-0 transition-all duration-700" style={{ left: '110%', bottom: '90%' }} />}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {phase === 'waiting' ? (
            <>
              <div className="w-12 h-12 rounded-full border-4 border-[#e50539] border-t-transparent animate-spin" />
              <p className="mt-3 text-lg font-bold tracking-wide">WAITING FOR NEXT ROUND</p>
              <div className="w-48 h-1.5 bg-neutral-800 rounded-full mt-2 overflow-hidden">
                <div className="h-full bg-[#e50539]" style={{ width: `${Math.min(100, (waitLeft / waitTotal) * 100)}%` }} />
              </div>
            </>
          ) : (
            <>
              {phase === 'crashed' && <p className="text-lg font-semibold mb-1">FLEW AWAY!</p>}
              <p className={cn('text-6xl font-black tabular-nums drop-shadow', phase === 'crashed' ? 'text-[#e50539]' : 'text-white')}>{mult.toFixed(2)}x</p>
            </>
          )}
        </div>
      </div>

      <div className="px-2 mt-2 space-y-2">
        <BetPanel slot={1} st={st} phase={phase} mult={mult} coins={coins} onDone={load} onCoins={onCoins} />
        <BetPanel slot={2} st={st} phase={phase} mult={mult} coins={coins} onDone={load} onCoins={onCoins} />
      </div>

      <div className="mx-2 mt-3 rounded-2xl bg-[#1b1c1d] p-2">
        <div className="mx-auto w-64 grid grid-cols-3 rounded-full bg-[#141516] p-0.5 text-xs">
          {([['all', 'All Bets'], ['my', 'My Bets'], ['top', 'Top']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={cn('h-6 rounded-full', tab === k ? 'bg-[#2c2d30] text-white' : 'text-neutral-400')}>{l}</button>
          ))}
        </div>
        {tab === 'all' && (
          <>
            <p className="text-xs mt-2 px-1 font-semibold">ALL BETS <span className="block text-neutral-400">{st.bets_count}</span></p>
            <div className="grid grid-cols-[1.3fr_1fr_0.7fr_1fr] text-[10px] text-neutral-500 px-2 mt-1"><span>User</span><span>Bet</span><span>X</span><span className="text-right">Cash out</span></div>
            {st.bets.length === 0 && <p className="text-center text-xs text-neutral-500 py-4">Is round me abhi koi bet nahi</p>}
            {st.bets.map((b, i) => (
              <div key={i} className={cn('grid grid-cols-[1.3fr_1fr_0.7fr_1fr] items-center text-xs px-2 py-1.5 mt-1 rounded-full', b.mult ? 'bg-[#123405] border border-[#427f00]' : 'bg-[#141516]')}>
                <span className="truncate">{b.user}{b.me ? ' (you)' : ''}</span><span>{fmt(b.amount)}</span>
                <span className="text-violet-400">{b.mult ? `${Number(b.mult).toFixed(2)}x` : ''}</span>
                <span className="text-right">{b.mult ? fmt(b.payout) : ''}</span>
              </div>
            ))}
          </>
        )}
        {tab === 'my' && (
          <div className="mt-2">
            {st.my_history.length === 0 && <p className="text-center text-xs text-neutral-500 py-4">Abhi koi bet nahi</p>}
            {st.my_history.map((b, i) => (
              <div key={i} className={cn('grid grid-cols-[1.3fr_1fr_0.7fr_1fr] items-center text-xs px-2 py-1.5 mt-1 rounded-full', b.status === 'cashed' ? 'bg-[#123405] border border-[#427f00]' : 'bg-[#141516]')}>
                <span className="text-neutral-400">{new Date(b.at).toLocaleTimeString()}</span><span>{fmt(b.amount)}</span>
                <span className="text-violet-400">{b.mult ? `${Number(b.mult).toFixed(2)}x` : '—'}</span>
                <span className="text-right">{b.status === 'cashed' ? fmt(b.payout) : '0'}</span>
              </div>
            ))}
          </div>
        )}
        {tab === 'top' && (
          <div className="mt-2">
            {st.top.length === 0 && <p className="text-center text-xs text-neutral-500 py-4">Aaj abhi koi top win nahi</p>}
            {st.top.map((b, i) => (
              <div key={i} className="flex items-center justify-between text-xs px-3 py-2 mt-1 rounded-xl bg-[#141516]">
                <span>{b.user}</span><span>Bet {fmt(b.amount)}</span><span className="text-pink-400 font-bold">{Number(b.mult).toFixed(2)}x</span><span className="text-[#28a909]">{fmt(b.payout)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default AviatorGame;
