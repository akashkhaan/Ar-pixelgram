import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Coins, Gift, Info, Loader2, RefreshCw } from 'lucide-react';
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
  BLUE_TICK_COINS, claimDaily, getGameHistory, getWallet, requestBlueTickWithCoins, type GameWallet,
} from '@/services/games';
import { CATEGORIES, GAME_BY_ID, GAME_LIST, type GameInfo } from './catalog';

const fmt = (n: number) => Math.floor(n || 0).toLocaleString('en-IN');

// Daman jaisa lamba game card (art + naam + RTP)
const GameCard: React.FC<{ g: GameInfo; onOpen: (g: GameInfo) => void; tall?: boolean }> = ({ g, onOpen, tall }) => (
  <button type="button" onClick={() => onOpen(g)} className="text-left active:scale-95 transition-transform">
    <div className={cn('relative rounded-xl overflow-hidden bg-gradient-to-br shadow-md flex flex-col items-center justify-center', g.grad, tall ? 'aspect-[3/4]' : 'aspect-square')}>
      <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,.35),transparent_55%)]" />
      <span className={cn('relative drop-shadow-[0_4px_8px_rgba(0,0,0,.45)]', tall ? 'text-6xl' : 'text-5xl')}>{g.art}</span>
      <span className="relative mt-2 px-1 text-center text-white font-black uppercase tracking-tight leading-none drop-shadow text-[13px]">{g.name}</span>
    </div>
    {tall && (
      <div className="mt-1 flex items-center rounded-full bg-rose-50 overflow-hidden text-[10px] font-bold">
        <span className="bg-rose-500 text-white px-1.5 py-0.5">RTP</span>
        <span className="flex-1 text-right pr-1.5 text-rose-500">{g.rtp}</span>
      </div>
    )}
  </button>
);

const Section: React.FC<{ title: string; count: number; onAll?: () => void; children: React.ReactNode }> = ({ title, count, onAll, children }) => (
  <section className="space-y-2">
    <div className="flex items-center justify-between">
      <h2 className="font-bold text-neutral-900 flex items-center gap-1.5"><span className="w-1 h-4 rounded-full bg-rose-500" />{title}</h2>
      {onAll && <button type="button" onClick={onAll} className="text-[11px] rounded-md border border-rose-200 text-rose-500 px-2 py-0.5">All {count} ›</button>}
    </div>
    {children}
  </section>
);

const GamesPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const goBack = useGoBack('/home');
  const [wallet, setWallet] = useState<GameWallet | null>(null);
  const [cat, setCat] = useState<typeof CATEGORIES[number]['id']>('popular');
  const [join, setJoin] = useState<GameInfo | null>(null);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof getGameHistory>>>([]);
  const [claiming, setClaiming] = useState(false);
  const [confirmTick, setConfirmTick] = useState(false);
  const [requesting, setRequesting] = useState(false);

  const load = useCallback(async () => {
    try { setWallet(await getWallet()); } catch (e) { toast.error((e as Error).message); }
  }, []);
  useEffect(() => {
    if (!user) return;
    load();
    getGameHistory(15).then(setHistory).catch(() => {});
  }, [user, load]);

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

  const coins = wallet?.coins ?? 0;
  const pct = Math.min(100, (coins / BLUE_TICK_COINS) * 100);
  const byCat = (c: string) => GAME_LIST.filter(g => g.category === c);
  const popular = GAME_LIST.filter(g => g.popular);
  const open = (g: GameInfo) => setJoin(g);

  return (
    <MobileLayout hideHeader hideNav>
      <div className="min-h-screen bg-[#f7f8ff] pb-10">
        {/* header */}
        <div className="sticky top-0 z-30 bg-gradient-to-r from-[#f95959] to-[#ff9a8e] text-white" style={{ paddingTop: 'var(--pg-status-bar, 0px)' }}>
          <div className="flex items-center gap-2 px-2 h-12">
            <button type="button" onClick={goBack} aria-label="Back" className="w-10 h-10 rounded-full flex items-center justify-center active:bg-white/20"><ArrowLeft className="w-5 h-5" /></button>
            <h1 className="flex-1 text-lg font-black italic tracking-tight">Pixelgram Games</h1>
            <span className="flex items-center gap-1 rounded-full bg-white/20 px-3 py-1 text-sm font-black tabular-nums"><Coins className="w-4 h-4" />{wallet ? fmt(coins) : '…'}</span>
            <button type="button" aria-label="Refresh" onClick={load} className="w-8 h-8 flex items-center justify-center"><RefreshCw className="w-4 h-4" /></button>
          </div>
          {/* category tabs (Daman jaisa) */}
          <div className="flex gap-1 px-2 pb-2 overflow-x-auto no-scrollbar">
            {CATEGORIES.map(c => (
              <button key={c.id} type="button" onClick={() => setCat(c.id)}
                className={cn('shrink-0 min-w-[64px] rounded-xl px-2 py-1.5 flex flex-col items-center text-[11px] font-semibold transition-colors',
                  cat === c.id ? 'bg-white text-rose-500 shadow' : 'text-white/90')}>
                <span className="text-xl leading-none">{c.icon}</span>{c.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 space-y-5">
          {/* wallet + blue tick */}
          <div className="rounded-2xl p-4 text-white bg-gradient-to-br from-sky-500 via-indigo-500 to-fuchsia-500 shadow-lg space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs opacity-80">Mere coins</p>
                <p className="text-3xl font-black tabular-nums flex items-center gap-2"><Coins className="w-7 h-7" />{wallet ? fmt(coins) : '…'}</p>
              </div>
              <Button size="sm" disabled={!wallet?.daily_ready || claiming} onClick={daily} className="bg-white text-indigo-700 hover:bg-white/90 font-bold gap-1">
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
              <Button disabled={coins < BLUE_TICK_COINS} onClick={() => setConfirmTick(true)} className="w-full bg-white text-indigo-700 hover:bg-white/90 font-bold gap-1.5 disabled:opacity-60">
                <BadgeCheck className="w-4 h-4" />Review Blue Tick · {fmt(BLUE_TICK_COINS)} coins
              </Button>
            )}
          </div>

          {cat === 'popular' ? (
            <>
              <div className="grid grid-cols-4 gap-2">
                {CATEGORIES.slice(1).map(c => (
                  <button key={c.id} type="button" onClick={() => setCat(c.id)}
                    className="rounded-xl bg-gradient-to-b from-rose-400 to-rose-500 text-white py-2.5 flex flex-col items-center text-xs font-bold shadow active:scale-95">
                    <span className="text-2xl">{c.icon}</span>{c.label}
                  </button>
                ))}
              </div>
              <Section title="Platform recommendation" count={popular.length}>
                <div className="grid grid-cols-3 gap-2.5">{popular.map(g => <GameCard key={g.id} g={g} onOpen={open} tall />)}</div>
              </Section>
              <Section title="Lottery" count={byCat('lottery').length} onAll={() => setCat('lottery')}>
                <div className="grid grid-cols-3 gap-2.5">{byCat('lottery').slice(0, 3).map(g => <GameCard key={g.id} g={g} onOpen={open} />)}</div>
              </Section>
              <Section title="Original" count={byCat('original').length} onAll={() => setCat('original')}>
                <div className="grid grid-cols-3 gap-2.5">{byCat('original').slice(0, 6).map(g => <GameCard key={g.id} g={g} onOpen={open} />)}</div>
              </Section>
              <Section title="Casino" count={byCat('casino').length} onAll={() => setCat('casino')}>
                <div className="grid grid-cols-3 gap-2.5">{byCat('casino').map(g => <GameCard key={g.id} g={g} onOpen={open} />)}</div>
              </Section>
              <Section title="Slots" count={byCat('slots').length} onAll={() => setCat('slots')}>
                <div className="grid grid-cols-3 gap-2.5">{byCat('slots').map(g => <GameCard key={g.id} g={g} onOpen={open} />)}</div>
              </Section>
            </>
          ) : (
            <Section title={CATEGORIES.find(c => c.id === cat)!.label} count={byCat(cat).length}>
              <div className="space-y-2.5">
                {byCat(cat).map(g => (
                  <button key={g.id} type="button" onClick={() => open(g)}
                    className={cn('w-full rounded-2xl bg-gradient-to-r text-white p-4 flex items-center gap-4 shadow-md active:scale-[0.98] transition-transform', g.grad)}>
                    <span className="text-5xl drop-shadow">{g.art}</span>
                    <span className="flex-1 text-left">
                      <span className="block font-black text-lg">{g.name}</span>
                      <span className="block text-xs opacity-90">{g.desc}</span>
                    </span>
                    <span className="text-[10px] font-bold rounded-full bg-black/25 px-2 py-1">RTP {g.rtp}</span>
                  </button>
                ))}
              </div>
            </Section>
          )}

          <div className="flex items-start gap-2 rounded-xl bg-white px-3 py-2.5 text-xs text-neutral-500 shadow-sm">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Yahan real paisa nahi lagta aur coins nikal nahi sakte. Coins sirf khel kar milte hain aur sirf Blue Tick ke liye use hote hain.</span>
          </div>

          {history.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-bold text-neutral-900">Recent games</p>
              <div className="rounded-xl divide-y divide-neutral-100 bg-white shadow-sm">
                {history.map(h => (
                  <div key={h.id} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span className="text-neutral-500">{GAME_BY_ID[h.game]?.name || ({ moneycoming: 'Money Coming', slot: 'Money Coming' } as any)[h.game] || h.game} · bet {fmt(h.bet)}</span>
                    <span className={cn('font-bold tabular-nums', h.payout > 0 ? 'text-emerald-500' : 'text-rose-500')}>{h.payout > 0 ? `+${fmt(h.payout)}` : `-${fmt(h.bet)}`}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Daman jaisa "Tips" join popup */}
      {join && (
        <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center px-10" onClick={() => setJoin(null)}>
          <div className="w-full max-w-[300px] rounded-2xl bg-white text-neutral-900 overflow-hidden animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
            <div className="px-5 pt-5 pb-4 text-center">
              <p className="font-semibold">Tips</p>
              <p className="text-sm text-neutral-500 mt-3">Are you sure you want to join the game?</p>
            </div>
            <div className="grid grid-cols-2 border-t border-neutral-100 h-12 text-sm">
              <button type="button" onClick={() => setJoin(null)} className="text-neutral-600">Cancel</button>
              <button type="button" onClick={() => { const g = join; setJoin(null); navigate(`/games/${g.id}`); }} className="text-sky-500 font-semibold border-l border-neutral-100">Confirm</button>
            </div>
          </div>
        </div>
      )}

      <AlertDialog open={confirmTick} onOpenChange={setConfirmTick}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>5000 coins se Blue Tick?</AlertDialogTitle>
            <AlertDialogDescription>5000 coins abhi kat jayenge aur request admin ke paas jayegi. Admin reject kare to coins wapas mil jayenge.</AlertDialogDescription>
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
