import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BadgeCheck, Coins, Gift, Loader2, Gamepad2, Info } from 'lucide-react';
import { toast } from 'sonner';
import MobileLayout from '@/components/layouts/MobileLayout';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/contexts/AuthContext';
import useGoBack from '@/hooks/use-go-back';
import { cn } from '@/lib/utils';
import {
  BLUE_TICK_COINS, claimDaily, getGameHistory, getWallet, minesCashout, minesReveal, minesStart,
  playGame, requestBlueTickWithCoins, type GameWallet,
} from '@/services/games';

type GameId = 'wingo' | 'aviator' | 'k3' | 'mines' | 'spin';

const GAMES: { id: GameId; name: string; desc: string; emoji: string; grad: string }[] = [
  { id: 'wingo', name: 'Win Go', desc: 'Colour aur number guess karo', emoji: '🎨', grad: 'from-emerald-500 via-violet-500 to-rose-500' },
  { id: 'aviator', name: 'Aviator', desc: 'Plane udne se pehle cashout', emoji: '✈️', grad: 'from-rose-600 to-orange-500' },
  { id: 'k3', name: 'K3 Dice', desc: '3 dice: Big / Small / Odd / Even', emoji: '🎲', grad: 'from-sky-500 to-indigo-600' },
  { id: 'mines', name: 'Mines', desc: 'Diamond kholo, mine se bacho', emoji: '💎', grad: 'from-amber-500 to-yellow-400' },
  { id: 'spin', name: 'Lucky Spin', desc: 'Wheel ghumao, multiplier jeeto', emoji: '🎡', grad: 'from-fuchsia-500 to-pink-500' },
];

const GAME_NAME: Record<string, string> = { wingo: 'Win Go', aviator: 'Aviator', k3: 'K3 Dice', mines: 'Mines', spin: 'Lucky Spin' };
const BET_CHIPS = [10, 50, 100, 500, 1000];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const fmt = (n: number) => Math.floor(n || 0).toLocaleString('en-IN');

// ---------------- shared ----------------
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

interface GameProps { coins: number; onCoins: (c: number) => void; onRound: () => void }

// ---------------- Win Go ----------------
const ballColor = (n: number) =>
  n === 0 ? 'bg-gradient-to-br from-rose-500 to-violet-500' :
  n === 5 ? 'bg-gradient-to-br from-emerald-500 to-violet-500' :
  n % 2 === 1 ? 'bg-emerald-500' : 'bg-rose-500';

const WinGo: React.FC<GameProps> = ({ coins, onCoins, onRound }) => {
  const [bet, setBet] = useState(10);
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState<number | null>(null);
  const [res, setRes] = useState<{ n: number; text: string; win: boolean } | null>(null);
  const [recent, setRecent] = useState<number[]>([]);

  const play = async (choice: string) => {
    if (busy) return;
    setBusy(true); setRes(null);
    const spin = setInterval(() => setRolling(Math.floor(Math.random() * 10)), 80);
    try {
      const [r] = await Promise.all([playGame('wingo', bet, choice), sleep(1400)]);
      clearInterval(spin);
      setRolling(r.number);
      setRecent(prev => [r.number, ...prev].slice(0, 10));
      setRes({ n: r.number, win: r.win, text: r.win ? `Jeet gaye! +${fmt(r.payout)} coins (${r.multiplier}x)` : `Haar gaye. Result: ${r.number}` });
      onCoins(r.coins); onRound();
    } catch (e) {
      clearInterval(spin); setRolling(null);
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-card border border-border p-5 flex flex-col items-center gap-2">
        <div className={cn('w-24 h-24 rounded-full flex items-center justify-center text-5xl font-black text-white shadow-lg',
          rolling === null ? 'bg-muted text-muted-foreground' : ballColor(rolling), busy && 'animate-pulse')}>
          {rolling === null ? '?' : rolling}
        </div>
        {recent.length > 0 && (
          <div className="flex gap-1 mt-1">
            {recent.map((n, i) => <span key={i} className={cn('w-6 h-6 rounded-full text-[11px] font-bold text-white flex items-center justify-center', ballColor(n))}>{n}</span>)}
          </div>
        )}
      </div>
      <ResultBanner text={res?.text || null} win={res?.win} />
      <BetPicker bet={bet} setBet={setBet} disabled={busy} coins={coins} />
      <div className="grid grid-cols-3 gap-2">
        <Button disabled={busy} onClick={() => play('green')} className="h-12 bg-emerald-500 hover:bg-emerald-600 text-white font-bold">Green 2x</Button>
        <Button disabled={busy} onClick={() => play('violet')} className="h-12 bg-violet-500 hover:bg-violet-600 text-white font-bold">Violet 4.5x</Button>
        <Button disabled={busy} onClick={() => play('red')} className="h-12 bg-rose-500 hover:bg-rose-600 text-white font-bold">Red 2x</Button>
      </div>
      <div className="grid grid-cols-5 gap-2">
        {Array.from({ length: 10 }).map((_, n) => (
          <button key={n} type="button" disabled={busy} onClick={() => play(String(n))}
            className={cn('aspect-square rounded-full text-white text-lg font-black shadow active:scale-90 transition-transform disabled:opacity-60', ballColor(n))}>
            {n}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-center text-muted-foreground">Number sahi = 9x</p>
      <div className="grid grid-cols-2 gap-2">
        <Button disabled={busy} onClick={() => play('big')} className="h-11 bg-amber-500 hover:bg-amber-600 text-black font-bold">Big (5-9) 1.96x</Button>
        <Button disabled={busy} onClick={() => play('small')} className="h-11 bg-sky-500 hover:bg-sky-600 text-white font-bold">Small (0-4) 1.96x</Button>
      </div>
    </div>
  );
};

// ---------------- Aviator ----------------
const Aviator: React.FC<GameProps> = ({ coins, onCoins, onRound }) => {
  const [bet, setBet] = useState(10);
  const [target, setTarget] = useState(2);
  const [busy, setBusy] = useState(false);
  const [mult, setMult] = useState(1);
  const [phase, setPhase] = useState<'idle' | 'flying' | 'cashed' | 'crashed'>('idle');
  const [res, setRes] = useState<{ text: string; win: boolean } | null>(null);
  const raf = useRef<number | undefined>(undefined);

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);

  const fly = async () => {
    if (busy) return;
    setBusy(true); setRes(null); setMult(1); setPhase('flying');
    try {
      const r = await playGame('aviator', bet, target.toFixed(2));
      const stop = r.win ? Number(r.target) : Number(r.crash);
      const start = performance.now();
      await new Promise<void>(resolve => {
        const tick = (t: number) => {
          const m = Math.exp(0.22 * ((t - start) / 1000));
          if (m >= stop) { setMult(stop); resolve(); return; }
          setMult(m);
          raf.current = requestAnimationFrame(tick);
        };
        raf.current = requestAnimationFrame(tick);
      });
      setPhase(r.win ? 'cashed' : 'crashed');
      setRes(r.win
        ? { win: true, text: `Cashout ${Number(r.target).toFixed(2)}x par! +${fmt(r.payout)} coins (plane ${Number(r.crash).toFixed(2)}x tak gaya)` }
        : { win: false, text: `Plane ${Number(r.crash).toFixed(2)}x par ud gaya 💥` });
      onCoins(r.coins); onRound();
    } catch (e) {
      setPhase('idle');
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  };

  const progress = Math.min(1, Math.log(mult) / Math.log(Math.max(target * 1.3, 2)));
  return (
    <div className="space-y-4">
      <div className="relative h-48 rounded-2xl overflow-hidden bg-gradient-to-br from-slate-900 via-slate-800 to-rose-950 border border-border">
        <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 60" preserveAspectRatio="none">
          <path d={`M0,60 Q${progress * 60},${60 - progress * 10} ${progress * 90},${60 - progress * 50}`} stroke="#f43f5e" strokeWidth="1.2" fill="none" />
        </svg>
        <span className={cn('absolute text-3xl transition-none', phase === 'crashed' && 'opacity-30')}
          style={{ left: `calc(${progress * 85}% )`, bottom: `${progress * 75}%` }}>✈️</span>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={cn('text-5xl font-black tabular-nums',
            phase === 'crashed' ? 'text-rose-400' : phase === 'cashed' ? 'text-emerald-400' : 'text-white')}>
            {mult.toFixed(2)}x
          </span>
          {phase === 'crashed' && <span className="text-rose-300 text-sm font-bold mt-1">FLEW AWAY</span>}
          {phase === 'cashed' && <span className="text-emerald-300 text-sm font-bold mt-1">CASHED OUT</span>}
        </div>
      </div>
      <ResultBanner text={res?.text || null} win={res?.win} />
      <BetPicker bet={bet} setBet={setBet} disabled={busy} coins={coins} />
      <div className="space-y-2">
        <p className="text-xs font-semibold text-muted-foreground">Auto cashout</p>
        <div className="flex gap-2 flex-wrap">
          {[1.5, 2, 3, 5, 10].map(t => (
            <button key={t} type="button" disabled={busy} onClick={() => setTarget(t)}
              className={cn('px-3.5 py-1.5 rounded-full text-sm font-bold border active:scale-95',
                target === t ? 'bg-rose-500 text-white border-rose-500' : 'bg-card border-border text-foreground')}>
              {t}x
            </button>
          ))}
        </div>
      </div>
      <Button disabled={busy} onClick={fly} className="w-full h-12 bg-rose-500 hover:bg-rose-600 text-white font-bold text-base">
        {busy ? 'Ud raha hai…' : `Bet ${bet} · ${target}x par cashout`}
      </Button>
    </div>
  );
};

// ---------------- K3 Dice ----------------
const DIE = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const K3: React.FC<GameProps> = ({ coins, onCoins, onRound }) => {
  const [bet, setBet] = useState(10);
  const [busy, setBusy] = useState(false);
  const [dice, setDice] = useState<number[]>([1, 1, 1]);
  const [res, setRes] = useState<{ text: string; win: boolean } | null>(null);

  const play = async (choice: string) => {
    if (busy) return;
    setBusy(true); setRes(null);
    const roll = setInterval(() => setDice([1, 2, 3].map(() => 1 + Math.floor(Math.random() * 6))), 90);
    try {
      const [r] = await Promise.all([playGame('k3', bet, choice), sleep(1300)]);
      clearInterval(roll);
      setDice(r.dice);
      setRes({ win: r.win, text: `Total ${r.sum} · ${r.win ? `Jeet! +${fmt(r.payout)} coins` : 'Haar gaye'}` });
      onCoins(r.coins); onRound();
    } catch (e) { clearInterval(roll); toast.error((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-gradient-to-br from-sky-600 to-indigo-700 p-6 flex justify-center gap-3">
        {dice.map((d, i) => (
          <span key={i} className={cn('text-6xl leading-none text-white drop-shadow', busy && 'animate-bounce')} style={{ animationDelay: `${i * 90}ms` }}>
            {DIE[d - 1]}
          </span>
        ))}
      </div>
      <ResultBanner text={res?.text || null} win={res?.win} />
      <BetPicker bet={bet} setBet={setBet} disabled={busy} coins={coins} />
      <div className="grid grid-cols-2 gap-2">
        <Button disabled={busy} onClick={() => play('big')} className="h-12 bg-amber-500 hover:bg-amber-600 text-black font-bold">Big (11-18)</Button>
        <Button disabled={busy} onClick={() => play('small')} className="h-12 bg-sky-500 hover:bg-sky-600 text-white font-bold">Small (3-10)</Button>
        <Button disabled={busy} onClick={() => play('odd')} className="h-12 bg-violet-500 hover:bg-violet-600 text-white font-bold">Odd</Button>
        <Button disabled={busy} onClick={() => play('even')} className="h-12 bg-emerald-500 hover:bg-emerald-600 text-white font-bold">Even</Button>
      </div>
      <p className="text-[11px] text-center text-muted-foreground">Har option par jeet = 1.94x</p>
    </div>
  );
};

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

// ---------------- Page ----------------
const GamesPage: React.FC = () => {
  const { user } = useAuth();
  const goBack = useGoBack('/home');
  const [wallet, setWallet] = useState<GameWallet | null>(null);
  const [game, setGame] = useState<GameId | null>(null);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof getGameHistory>>>([]);
  const [claiming, setClaiming] = useState(false);
  const [confirmTick, setConfirmTick] = useState(false);
  const [requesting, setRequesting] = useState(false);

  const load = useCallback(async () => {
    try { setWallet(await getWallet()); } catch (e) { toast.error((e as Error).message); }
  }, []);
  const loadHistory = useCallback(() => { getGameHistory(15).then(setHistory).catch(() => {}); }, []);

  useEffect(() => { if (user) { load(); loadHistory(); } }, [user, load, loadHistory]);

  const onCoins = (c: number) => setWallet(w => (w ? { ...w, coins: c } : w));

  const daily = async () => {
    setClaiming(true);
    try { const r = await claimDaily(); toast.success(`+${r.bonus} coins daily bonus!`); await load(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setClaiming(false); }
  };

  const requestTick = async () => {
    setRequesting(true);
    try {
      await requestBlueTickWithCoins();
      toast.success('Blue Tick request bhej di! Admin review karega.');
      await load();
    } catch (e) { toast.error((e as Error).message); }
    finally { setRequesting(false); setConfirmTick(false); }
  };

  const back = () => { if (game) setGame(null); else goBack(); };
  const coins = wallet?.coins ?? 0;
  const pct = Math.min(100, (coins / BLUE_TICK_COINS) * 100);
  const current = GAMES.find(g => g.id === game);
  const props: GameProps = { coins, onCoins, onRound: loadHistory };

  return (
    <MobileLayout hideHeader hideNav>
      <div className="min-h-screen pb-10" style={{ paddingTop: 'var(--pg-status-bar, 0px)' }}>
        <div className="sticky top-0 z-30 flex items-center gap-3 px-4 py-3 bg-background/90 backdrop-blur border-b border-border/50">
          <button type="button" onClick={back} aria-label="Back" className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-muted">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="flex-1 text-lg font-bold flex items-center gap-2">
            {current ? <><span>{current.emoji}</span>{current.name}</> : <><Gamepad2 className="w-5 h-5" />Games</>}
          </h1>
          <span className="flex items-center gap-1.5 rounded-full bg-amber-400/15 text-amber-600 dark:text-amber-400 px-3 py-1.5 text-sm font-black tabular-nums">
            <Coins className="w-4 h-4" />{wallet ? fmt(coins) : '…'}
          </span>
        </div>

        <div className="p-4 space-y-5">
          {game === 'wingo' && <WinGo {...props} />}
          {game === 'aviator' && <Aviator {...props} />}
          {game === 'k3' && <K3 {...props} />}
          {game === 'mines' && <Mines {...props} />}
          {game === 'spin' && <Spin {...props} />}

          {!game && (
            <>
              <div className="rounded-2xl p-4 text-white bg-gradient-to-br from-sky-500 via-indigo-500 to-fuchsia-500 shadow-lg space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs opacity-80">Mere coins</p>
                    <p className="text-3xl font-black tabular-nums flex items-center gap-2"><Coins className="w-7 h-7" />{wallet ? fmt(coins) : '…'}</p>
                  </div>
                  <Button size="sm" disabled={!wallet?.daily_ready || claiming} onClick={daily}
                    className="bg-white text-indigo-700 hover:bg-white/90 font-bold gap-1">
                    {claiming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Gift className="w-4 h-4" />}
                    {wallet?.daily_ready ? '+200 Daily' : 'Kal milega'}
                  </Button>
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1 opacity-90">
                    <span className="flex items-center gap-1"><BadgeCheck className="w-3.5 h-3.5" />Blue Tick</span>
                    <span>{fmt(Math.min(coins, BLUE_TICK_COINS))} / {fmt(BLUE_TICK_COINS)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-white/25 overflow-hidden"><div className="h-full bg-white rounded-full transition-all" style={{ width: `${pct}%` }} /></div>
                </div>
                {wallet?.tick_pending ? (
                  <div className="rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold text-center">Blue Tick request review me hai ⏳</div>
                ) : (
                  <Button disabled={coins < BLUE_TICK_COINS} onClick={() => setConfirmTick(true)}
                    className="w-full bg-white text-indigo-700 hover:bg-white/90 font-bold gap-1.5 disabled:opacity-60">
                    <BadgeCheck className="w-4 h-4" />Review Blue Tick · {fmt(BLUE_TICK_COINS)} coins
                  </Button>
                )}
              </div>

              <div className="flex items-start gap-2 rounded-xl bg-muted/60 px-3 py-2.5 text-xs text-muted-foreground">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Yahan real paisa nahi lagta aur coins nikal nahi sakte. Coins sirf khel kar milte hain aur sirf Blue Tick ke liye use hote hain.</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {GAMES.map(g => (
                  <button key={g.id} type="button" onClick={() => setGame(g.id)}
                    className={cn('rounded-2xl p-4 text-left text-white bg-gradient-to-br shadow-md active:scale-95 transition-transform min-h-[120px] flex flex-col justify-between', g.grad)}>
                    <span className="text-4xl">{g.emoji}</span>
                    <span>
                      <span className="block font-black text-base">{g.name}</span>
                      <span className="block text-[11px] opacity-90 leading-tight">{g.desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          {history.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-bold">Recent games</p>
              <div className="rounded-xl border border-border divide-y divide-border bg-card">
                {history.map(h => (
                  <div key={h.id} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span className="text-muted-foreground">{GAME_NAME[h.game] || h.game} · bet {fmt(h.bet)}</span>
                    <span className={cn('font-bold tabular-nums', h.payout > 0 ? 'text-emerald-500' : 'text-rose-500')}>
                      {h.payout > 0 ? `+${fmt(h.payout)}` : `-${fmt(h.bet)}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <AlertDialog open={confirmTick} onOpenChange={setConfirmTick}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>5000 coins se Blue Tick?</AlertDialogTitle>
            <AlertDialogDescription>
              5000 coins abhi kat jayenge aur request admin ke paas jayegi. Admin reject kare to coins wapas mil jayenge.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={requesting}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={requesting} onClick={e => { e.preventDefault(); requestTick(); }}>
              {requesting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Request bhejo'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </MobileLayout>
  );
};

export default GamesPage;
