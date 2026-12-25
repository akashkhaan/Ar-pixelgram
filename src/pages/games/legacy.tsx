import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { minesCashout, minesReveal, minesStart, playGame } from '@/services/games';

// Purane Mines aur Lucky Spin (waise hi), naye Daman-style lobby se khulte hain.
const BET_CHIPS = [10, 50, 100, 500, 1000];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const fmt = (n: number) => Math.floor(n || 0).toLocaleString('en-IN');
export interface GameProps { coins: number; onCoins: (c: number) => void; onRound: () => void }

const BetPicker: React.FC<{ bet: number; setBet: (n: number) => void; disabled?: boolean; coins: number }> = ({ bet, setBet, disabled, coins }) => (
  <div className="space-y-2">
    <p className="text-xs font-semibold text-muted-foreground">Bet (coins)</p>
    <div className="flex gap-2 flex-wrap">
      {BET_CHIPS.map(c => (
        <button
          key={c}
          type="button"
          disabled={disabled || c > coins}
          onClick={() => setBet(c)}
          className={cn(
            'px-3.5 py-1.5 rounded-full text-sm font-bold border transition-all active:scale-95 disabled:opacity-40',
            bet === c ? 'bg-amber-400 text-black border-amber-400' : 'bg-card border-border text-foreground',
          )}
        >
          {c}
        </button>
      ))}
    </div>
  </div>
);

const ResultBanner: React.FC<{ text: string | null; win?: boolean }> = ({ text, win }) =>
  text ? (
    <div className={cn('rounded-xl px-4 py-3 text-center text-sm font-bold animate-in fade-in zoom-in-95',
      win ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400')}>
      {text}
    </div>
  ) : null;

// ---------------- Mines ----------------
const Mines: React.FC<GameProps> = ({ coins, onCoins, onRound }) => {
  const [bet, setBet] = useState(10);
  const [count, setCount] = useState(3);
  const [round, setRound] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<number[]>([]);
  const [mines, setMines] = useState<number[]>([]);
  const [boom, setBoom] = useState<number | null>(null);
  const [mult, setMult] = useState(0);
  const [nextMult, setNextMult] = useState(0);
  const [res, setRes] = useState<{ text: string; win: boolean } | null>(null);

  const start = async () => {
    setBusy(true); setRes(null); setOpened([]); setMines([]); setBoom(null); setMult(0);
    try {
      const r = await minesStart(bet, count);
      setRound(r.round_id); setNextMult(r.next_multiplier); onCoins(r.coins);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };

  const open = async (cell: number) => {
    if (!round || busy || opened.includes(cell)) return;
    setBusy(true);
    try {
      const r = await minesReveal(round, cell);
      if (r.boom) {
        setBoom(cell); setMines(r.mines || []); setRound(null);
        setRes({ win: false, text: 'Boom! 💣 Mine mil gayi, bet gaya' });
        onCoins(r.coins); onRound();
      } else if (r.cashed_out) {
        setOpened(o => [...o, cell]); setMines(r.mines || []); setRound(null);
        setRes({ win: true, text: `Saare diamond mil gaye! +${fmt(r.payout)} coins` });
        onCoins(r.coins); onRound();
      } else {
        setOpened(o => [...o, cell]); setMult(r.multiplier); setNextMult(r.next_multiplier);
      }
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };

  const cashout = async () => {
    if (!round || busy) return;
    setBusy(true);
    try {
      const r = await minesCashout(round);
      setMines(r.mines || []); setRound(null);
      setRes({ win: true, text: `Cashout ${r.multiplier}x! +${fmt(r.payout)} coins` });
      onCoins(r.coins); onRound();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-5 gap-2 rounded-2xl bg-card border border-border p-3">
        {Array.from({ length: 25 }).map((_, i) => {
          const isOpen = opened.includes(i);
          const isMine = mines.includes(i);
          const reveal = !round && (isMine || isOpen);
          return (
            <button key={i} type="button" disabled={!round || busy || isOpen} onClick={() => open(i)}
              className={cn('aspect-square rounded-xl text-2xl flex items-center justify-center transition-all active:scale-90',
                isOpen ? 'bg-emerald-500/20' : boom === i ? 'bg-rose-500/40' : reveal ? 'bg-muted' : round ? 'bg-amber-400/80 hover:bg-amber-400' : 'bg-muted/70')}>
              {isOpen ? '💎' : reveal && isMine ? '💣' : ''}
            </button>
          );
        })}
      </div>
      <ResultBanner text={res?.text || null} win={res?.win} />
      {round ? (
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Abhi: <b className="text-foreground">{mult ? `${mult}x` : '-'}</b></span>
            <span className="text-muted-foreground">Agla box: <b className="text-foreground">{nextMult}x</b></span>
          </div>
          <Button disabled={busy || opened.length === 0} onClick={cashout} className="w-full h-12 bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-base">
            Cashout {opened.length ? `${fmt(bet * mult)} coins` : ''}
          </Button>
        </div>
      ) : (
        <>
          <BetPicker bet={bet} setBet={setBet} disabled={busy} coins={coins} />
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">Mines</p>
            <div className="flex gap-2">
              {[1, 3, 5, 10].map(m => (
                <button key={m} type="button" onClick={() => setCount(m)}
                  className={cn('px-3.5 py-1.5 rounded-full text-sm font-bold border active:scale-95',
                    count === m ? 'bg-amber-400 text-black border-amber-400' : 'bg-card border-border text-foreground')}>
                  {m} 💣
                </button>
              ))}
            </div>
          </div>
          <Button disabled={busy} onClick={start} className="w-full h-12 bg-amber-500 hover:bg-amber-600 text-black font-bold text-base">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : `Start · Bet ${bet}`}
          </Button>
        </>
      )}
    </div>
  );
};

// ---------------- Lucky Spin ----------------
const WHEEL = [0, 0.5, 1.5, 0.2, 2, 0.5, 1.2, 0, 3, 0.5, 1.2, 0.5];
const WHEEL_COLORS = ['#334155', '#ec4899', '#8b5cf6', '#0ea5e9', '#f59e0b', '#ec4899', '#10b981', '#334155', '#ef4444', '#ec4899', '#10b981', '#0ea5e9'];
const Spin: React.FC<GameProps> = ({ coins, onCoins, onRound }) => {
  const [bet, setBet] = useState(10);
  const [busy, setBusy] = useState(false);
  const [angle, setAngle] = useState(0);
  const [res, setRes] = useState<{ text: string; win: boolean } | null>(null);
  const seg = 360 / WHEEL.length;
  const gradient = `conic-gradient(${WHEEL_COLORS.map((c, i) => `${c} ${i * seg}deg ${(i + 1) * seg}deg`).join(',')})`;

  const spin = async () => {
    if (busy) return;
    setBusy(true); setRes(null);
    try {
      const r = await playGame('spin', bet, '');
      // pointer upar hai: segment ka center upar laane ke liye wheel ghumao
      const targetMod = 360 - (r.segment * seg + seg / 2);
      setAngle(a => a - (a % 360) + 360 * 5 + targetMod);
      await sleep(3200);
      setRes({ win: r.payout > 0, text: r.payout > 0 ? `${r.multiplier}x! +${fmt(r.payout)} coins` : '0x — is baar kuch nahi mila' });
      onCoins(r.coins); onRound();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="relative mx-auto w-64 h-64">
        <div className="absolute left-1/2 -top-1 -translate-x-1/2 z-10 w-0 h-0 border-l-[10px] border-r-[10px] border-t-[18px] border-l-transparent border-r-transparent border-t-amber-400 drop-shadow" />
        <div className="w-full h-full rounded-full border-4 border-amber-400 shadow-xl relative"
          style={{ background: gradient, transform: `rotate(${angle}deg)`, transition: busy ? 'transform 3.1s cubic-bezier(0.17, 0.67, 0.12, 0.99)' : 'none' }}>
          {WHEEL.map((m, i) => (
            <span key={i} className="absolute left-1/2 top-1/2 text-white text-xs font-black"
              style={{ transform: `rotate(${i * seg + seg / 2}deg) translateY(-104px) translateX(-50%)`, transformOrigin: '0 0' }}>
              {m}x
            </span>
          ))}
        </div>
        <div className="absolute inset-0 m-auto w-12 h-12 rounded-full bg-amber-400 border-4 border-background flex items-center justify-center text-lg">🎯</div>
      </div>
      <ResultBanner text={res?.text || null} win={res?.win} />
      <BetPicker bet={bet} setBet={setBet} disabled={busy} coins={coins} />
      <Button disabled={busy} onClick={spin} className="w-full h-12 bg-fuchsia-500 hover:bg-fuchsia-600 text-white font-bold text-base">
        {busy ? 'Ghoom raha hai…' : `Spin · Bet ${bet}`}
      </Button>
    </div>
  );
};

export { Mines, Spin };
