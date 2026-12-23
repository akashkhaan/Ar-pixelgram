import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, BatteryCharging, Rocket, Check } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCall } from '@/contexts/CallContext';
import { useGroupCall } from '@/contexts/GroupCallContext';
import {
  getBackgroundPushStatus,
  isBackgroundPushSupported,
  openAutoStart,
  openNotificationSettings,
  requestIgnoreBattery,
  type BackgroundPushStatus,
} from '@/services/backgroundPush';

const AUTOSTART_KEY = 'pg_bgpush_autostart_done_v1';
const SNOOZE_KEY = 'pg_bgpush_snooze_until_v1';
const SNOOZE_MS = 12 * 60 * 60 * 1000;

type StepId = 'notif' | 'battery' | 'autostart';

/**
 * App band (recents se hata diya) hone par bhi message aur call ka notification aaye,
 * iske liye user se ek-ek tap me zaroori phone permissions le leta hai.
 */
const BackgroundPushSetup: React.FC = () => {
  const { user } = useAuth();
  const call = useCall();
  const group = useGroupCall();
  const [status, setStatus] = useState<BackgroundPushStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [autoStartDone, setAutoStartDone] = useState(() => localStorage.getItem(AUTOSTART_KEY) === '1');
  const showTimer = useRef<number | null>(null);

  const inCall = call.status !== 'idle' && call.status !== 'ended' ? true : group.active || !!group.incoming;

  const steps = (s: BackgroundPushStatus | null, asDone: boolean) => {
    if (!s) return [] as { id: StepId; done: boolean }[];
    const list: { id: StepId; done: boolean }[] = [];
    if (!s.notificationsEnabled) list.push({ id: 'notif', done: false });
    list.push({ id: 'battery', done: s.ignoringBattery });
    if (s.aggressiveMaker || s.hasAutoStartPage) list.push({ id: 'autostart', done: asDone });
    return list;
  };

  const refresh = useCallback(async () => {
    const s = await getBackgroundPushStatus();
    setStatus(s);
    return s;
  }, []);

  // Login ke baad aur har baar app wapas khulne par check karo.
  useEffect(() => {
    if (!user || !isBackgroundPushSupported()) return;
    let alive = true;
    const check = async () => {
      const s = await refresh();
      if (!alive || !s) return;
      const pending = steps(s, localStorage.getItem(AUTOSTART_KEY) === '1').some(x => !x.done);
      if (!pending) { setOpen(false); return; }
      const snoozed = Number(localStorage.getItem(SNOOZE_KEY) || 0) > Date.now();
      if (snoozed) return;
      if (showTimer.current) window.clearTimeout(showTimer.current);
      showTimer.current = window.setTimeout(() => alive && setOpen(true), 3500);
    };
    void check();
    const onVis = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVis);
      if (showTimer.current) window.clearTimeout(showTimer.current);
    };
  }, [user, refresh]);

  const list = steps(status, autoStartDone);
  const allDone = list.length > 0 && list.every(x => x.done);

  useEffect(() => {
    if (allDone && open) {
      const t = window.setTimeout(() => setOpen(false), 1200);
      return () => window.clearTimeout(t);
    }
  }, [allDone, open]);

  if (!open || !user || inCall || list.length === 0) return null;

  const run = async (id: StepId) => {
    if (id === 'notif') await openNotificationSettings();
    if (id === 'battery') await requestIgnoreBattery();
    if (id === 'autostart') {
      await openAutoStart();
      localStorage.setItem(AUTOSTART_KEY, '1');
      setAutoStartDone(true);
    }
  };

  const next = list.find(x => !x.done);

  const meta: Record<StepId, { icon: React.ReactNode; title: string; hint: string; btn: string }> = {
    notif: {
      icon: <BellRing className="h-5 w-5" />,
      title: 'Notifications on karo',
      hint: 'Pixelgram ke notifications allow karo.',
      btn: 'On karo',
    },
    battery: {
      icon: <BatteryCharging className="h-5 w-5" />,
      title: 'Battery restriction hatao',
      hint: 'Popup aayega — bas "Allow" dabana hai.',
      btn: 'Allow karo',
    },
    autostart: {
      icon: <Rocket className="h-5 w-5" />,
      title: 'Auto-start on karo',
      hint: `List me Pixelgram ka switch on karo, phir wapas aao.${status?.manufacturer ? ` (${status.manufacturer})` : ''}`,
      btn: 'Kholo',
    },
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 sm:items-center">
      <div className="w-full max-w-md rounded-t-3xl bg-[#14121a] p-5 pb-7 text-white shadow-2xl sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
        <h2 className="text-lg font-semibold">App band ho tab bhi message aur call aaye</h2>
        <p className="mt-1 text-sm text-white/60">
          Aapka phone band apps ke notification rok deta hai. Bas {list.filter(x => !x.done).length || 'ye'} tap karo — ek hi baar.
        </p>

        <div className="mt-4 space-y-2">
          {list.map((s, i) => {
            const m = meta[s.id];
            return (
              <div key={s.id} className="flex items-center gap-3 rounded-2xl bg-white/5 p-3">
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${s.done ? 'bg-green-500/20 text-green-400' : 'bg-white/10'}`}>
                  {s.done ? <Check className="h-5 w-5" /> : m.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{i + 1}. {m.title}</div>
                  <div className="text-xs text-white/50">{m.hint}</div>
                </div>
                {!s.done && (
                  <button
                    type="button"
                    onClick={() => void run(s.id)}
                    className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium active:scale-95"
                  >
                    {m.btn}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {allDone ? (
          <div className="mt-5 rounded-full bg-green-600 py-3 text-center text-sm font-semibold">Ho gaya ✓</div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => next && void run(next.id)}
              className="mt-5 w-full rounded-full bg-gradient-to-r from-pink-500 to-violet-600 py-3 text-sm font-semibold active:scale-[0.98]"
            >
              {next ? meta[next.id].btn : 'Theek hai'}
            </button>
            <button
              type="button"
              onClick={() => {
                localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS));
                setOpen(false);
              }}
              className="mt-2 w-full py-2 text-xs text-white/50"
            >
              Baad me
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default BackgroundPushSetup;
