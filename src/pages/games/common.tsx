import React, { useEffect } from 'react';
import { ArrowLeft, Coins, Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

export const fmt = (n: number) => Math.floor(Number(n) || 0).toLocaleString('en-IN');
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export interface PlayProps { coins: number; onCoins: (c: number) => void; onRound: () => void }

/** Daman jaisa upar ka safed bar: back + beech me game ka naam */
export const GameTopBar: React.FC<{ title: string; onBack: () => void; right?: React.ReactNode }> = ({ title, onBack, right }) => (
  <div className="sticky top-0 z-40 bg-white text-neutral-900 border-b border-neutral-200" style={{ paddingTop: 'var(--pg-status-bar, 0px)' }}>
    <div className="relative h-12 flex items-center px-2">
      <button type="button" onClick={onBack} aria-label="Back" className="w-10 h-10 flex items-center justify-center rounded-full active:bg-neutral-100">
        <ArrowLeft className="w-5 h-5" />
      </button>
      <h1 className="flex-1 text-center font-semibold text-[17px] pr-10 truncate">{title}</h1>
      {right}
    </div>
  </div>
);

export const CoinPill: React.FC<{ coins: number | null; className?: string }> = ({ coins, className }) => (
  <span className={cn('inline-flex items-center gap-1 rounded-full bg-amber-400/20 text-amber-500 px-2.5 py-1 text-sm font-black tabular-nums', className)}>
    <Coins className="w-4 h-4" />{coins == null ? '…' : fmt(coins)}
  </span>
);

/** Bet amount: - [amount] +  aur quick chips */
export const BetStepper: React.FC<{
  value: number; onChange: (n: number) => void; disabled?: boolean; min?: number; max?: number; chips?: number[]; dark?: boolean;
}> = ({ value, onChange, disabled, min = 10, max = 1000, chips = [10, 50, 100, 500, 1000], dark }) => {
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.floor(n || 0)));
  return (
    <div className="space-y-2">
      <div className={cn('flex items-center rounded-full h-10 px-1', dark ? 'bg-black/50' : 'bg-neutral-100')}>
        <button type="button" disabled={disabled} onClick={() => onChange(clamp(value - (value > 100 ? 50 : 10)))}
          className={cn('w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-40', dark ? 'bg-white/10 text-white' : 'bg-white text-neutral-700')}>
          <Minus className="w-4 h-4" />
        </button>
        <input inputMode="numeric" disabled={disabled} value={value}
          onChange={e => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
          onBlur={() => onChange(clamp(value))}
          className={cn('flex-1 min-w-0 bg-transparent text-center font-bold text-base outline-none', dark ? 'text-white' : 'text-neutral-900')} />
        <button type="button" disabled={disabled} onClick={() => onChange(clamp(value + (value >= 100 ? 50 : 10)))}
          className={cn('w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-40', dark ? 'bg-white/10 text-white' : 'bg-white text-neutral-700')}>
          <Plus className="w-4 h-4" />
        </button>
      </div>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${chips.length}, minmax(0,1fr))` }}>
        {chips.map(c => (
          <button key={c} type="button" disabled={disabled} onClick={() => onChange(clamp(c))}
            className={cn('h-7 rounded-full text-xs font-bold disabled:opacity-40',
              value === c ? 'bg-amber-400 text-black' : dark ? 'bg-black/40 text-white/80' : 'bg-neutral-100 text-neutral-700')}>
            {c}
          </button>
        ))}
      </div>
    </div>
  );
};

/** Jeet/haar popup (Daman jaisa) — 3 sec me khud band */
export const ResultPopup: React.FC<{
  data: { win: boolean; title?: string; lines?: string[]; amount?: number } | null; onClose: () => void;
}> = ({ data, onClose }) => {
  useEffect(() => {
    if (!data) return;
    const t = setTimeout(onClose, 3200);
    return () => clearTimeout(t);
  }, [data, onClose]);
  if (!data) return null;
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 px-8" onClick={onClose}>
      <div className={cn('w-full max-w-[300px] rounded-3xl p-5 text-center text-white shadow-2xl animate-in zoom-in-90 fade-in',
        data.win ? 'bg-gradient-to-b from-amber-400 via-orange-500 to-rose-500' : 'bg-gradient-to-b from-slate-500 to-slate-700')}>
        <div className="text-5xl mb-1">{data.win ? '🏆' : '😔'}</div>
        <p className="text-2xl font-black">{data.title || (data.win ? 'Congratulations' : 'Sorry')}</p>
        {data.lines?.map((l, i) => <p key={i} className="text-sm opacity-90 mt-1">{l}</p>)}
        <div className="mt-3 rounded-2xl bg-white text-neutral-900 py-3">
          <p className="text-xs text-neutral-500">{data.win ? 'Bonus' : 'Result'}</p>
          <p className={cn('text-2xl font-black', data.win ? 'text-rose-500' : 'text-neutral-700')}>
            {data.win ? `+${fmt(data.amount || 0)} coins` : 'Lose'}
          </p>
        </div>
        <p className="text-[11px] mt-3 opacity-80">3 second me band ho jayega</p>
      </div>
    </div>
  );
};

/** Card (0..51) -> rank, suit */
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
export const PlayingCard: React.FC<{ card: number | null; small?: boolean; hidden?: boolean }> = ({ card, small, hidden }) => {
  if (card == null || hidden) {
    return <div className={cn('rounded-lg bg-gradient-to-br from-rose-700 to-rose-900 border-2 border-white/80 shadow', small ? 'w-8 h-11' : 'w-16 h-24')} />;
  }
  const r = RANKS[card % 13]; const s = SUITS[Math.floor(card / 13) % 4];
  const red = s === '♥' || s === '♦';
  return (
    <div className={cn('rounded-lg bg-white border border-neutral-300 shadow flex flex-col items-center justify-center font-black leading-none animate-in zoom-in-75',
      red ? 'text-rose-600' : 'text-neutral-900', small ? 'w-8 h-11 text-[11px]' : 'w-16 h-24 text-2xl')}>
      <span>{r}</span><span className={small ? 'text-xs' : 'text-3xl'}>{s}</span>
    </div>
  );
};
