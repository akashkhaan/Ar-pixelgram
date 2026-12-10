import React, { useCallback, useEffect, useRef, useState } from 'react';
import './app-update-sheet.css';
import {
  AppUpdate, fetchUpdate, isNewer, supportsInAppUpdate, whatsNewSince,
  type InstalledInfo, type ReleaseNotes, type UpdateManifest,
} from '@/services/appUpdate';

/** App khula ho to har 5 minute, aur app par wapas aate hi check (kam se kam 20s gap). */
const CHECK_EVERY_MS = 2 * 60 * 1000;
const MIN_GAP_MS = 20 * 1000;
/** "X" dabane ke baad usi version ke liye itni der dobara nahi poochhte. */
const SNOOZE_MS = 60 * 60 * 1000;
type Phase = 'idle' | 'downloading' | 'installing' | 'needPermission' | 'error';
/** Update shuru karte waqt yahan target version save hota hai; naya app khulte hi "Update ho gaya!" dikhta hai. */
const PENDING_KEY = 'pixelgram-update-pending';

/**
 * Public "pixelgram-updates" repo me naya APK aate hi app ke andar
 * "kya naya hai" list + neeche Update button dikhata hai. Update app ke andar hi
 * download hoke purane app ke upar install hota hai — login IDs nahi hatti.
 */
const AppUpdateSheet: React.FC = () => {
  const [installed, setInstalled] = useState<InstalledInfo | null>(null);
  const [manifest, setManifest] = useState<UpdateManifest | null>(null);
  const [notes, setNotes] = useState<ReleaseNotes[]>([]);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState('');
  const lastCheck = useRef(0);
  const checking = useRef(false);
  const dismissed = useRef<{ code: number; at: number }>({ code: 0, at: 0 });
  const [shown, setShown] = useState(false); // slide-up animation
  const [doneName, setDoneName] = useState<string | null>(null);
  const [title, setTitle] = useState('Naya update aaya hai');
  const [typing, setTyping] = useState(false);
  const [dragY, setDragY] = useState(0);
  const dragStart = useRef<number | null>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const typeTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const check = useCallback(async () => {
    if (!supportsInAppUpdate() || checking.current) return;
    if (lastCheck.current && Date.now() - lastCheck.current < MIN_GAP_MS) return;
    checking.current = true;
    lastCheck.current = Date.now();
    try {
      const info = await AppUpdate.getInfo();
      setInstalled(info);
      // Pichla update install hoke naya app khula? to "Update ho gaya!" dikhao
      try {
        const pending = Number(localStorage.getItem(PENDING_KEY) || 0);
        if (pending && info.versionCode >= pending) {
          localStorage.removeItem(PENDING_KEY);
          setDoneName(info.versionName);
          setOpen(true);
          return;
        }
      } catch { /* storage band */ }
      const latest = await fetchUpdate();
      if (latest && isNewer(latest, info.versionCode)) {
        setNotes(whatsNewSince(latest, info.versionCode));
        setManifest((prev) => (prev?.versionCode === latest.versionCode ? prev : latest));
        const d = dismissed.current;
        if (d.code !== latest.versionCode || Date.now() - d.at > SNOOZE_MS) setOpen(true);
      }
    } catch (e) {
      console.warn('Update check failed', e);
    } finally {
      checking.current = false;
    }
  }, []);

  useEffect(() => {
    if (!supportsInAppUpdate()) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void check(); }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [check]);

  useEffect(() => {
    if (!supportsInAppUpdate()) return;
    const t = setTimeout(check, 2500);
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVisible);
    let handle: { remove: () => Promise<void> } | undefined;
    AppUpdate.addListener('progress', (p) => { if (p.percent >= 0) setPercent(p.percent); })
      .then((h) => { handle = h; }).catch(() => {});
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onVisible); void handle?.remove(); };
  }, [check]);

  // Settings se "allow" karke wapas aaye to dobara Update dabane ki zaroorat na pade
  useEffect(() => {
    if (phase !== 'needPermission') return;
    const onVisible = async () => {
      if (document.visibilityState !== 'visible') return;
      const { allowed } = await AppUpdate.canInstall().catch(() => ({ allowed: false }));
      if (allowed) void startUpdate();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Title typewriter effect (HTML jaisa)
  const typeTitle = (text: string) => {
    clearInterval(typeTimer.current);
    let i = 0;
    setTyping(true);
    setTitle('');
    typeTimer.current = setInterval(() => {
      i += 1;
      setTitle(text.slice(0, i));
      if (i >= text.length) {
        clearInterval(typeTimer.current);
        setTimeout(() => setTyping(false), 700);
      }
    }, 32);
  };
  useEffect(() => () => clearInterval(typeTimer.current), []);

  // Open hote hi neeche se slide-up + halka vibration
  useEffect(() => {
    if (!open) { setShown(false); return; }
    const t = setTimeout(() => {
      setShown(true);
      try { navigator.vibrate?.(12); } catch { /* ignore */ }
    }, 30);
    return () => clearTimeout(t);
  }, [open]);

  const canDismiss = phase !== 'downloading';
  const close = () => {
    if (!canDismiss) return;
    if (manifest && !doneName) dismissed.current = { code: manifest.versionCode, at: Date.now() };
    setShown(false);
    setTimeout(() => {
      setOpen(false);
      setDragY(0);
      if (doneName) setDoneName(null);
    }, 450);
  };

  // Rang-birangi chingariyaan (burst)
  const burst = (x: number, y: number, n: number, r: number) => {
    const host = rootRef.current;
    if (!host) return;
    const colors = ['#6d3bff', '#c13bd8', '#ff5c8a', '#ffb86b', '#5ad1ff'];
    for (let i = 0; i < n; i++) {
      const d = document.createElement('i');
      const a = (Math.PI * 2 * i) / n + Math.random() * 0.5;
      const k = r * (0.55 + Math.random() * 0.6);
      const z = 5 + Math.random() * 6;
      d.style.cssText = `position:fixed;z-index:10002;pointer-events:none;border-radius:${Math.random() > 0.5 ? '50%' : '2px'};width:${z}px;height:${z}px;background:${colors[i % 5]};left:${x}px;top:${y}px`;
      host.appendChild(d);
      const anim = d.animate(
        [
          { transform: 'translate(0,0) scale(1)', opacity: 1 },
          { transform: `translate(${Math.cos(a) * k}px,${Math.sin(a) * k + 30}px) rotate(${Math.random() * 540}deg) scale(.4)`, opacity: 0 },
        ],
        { duration: 800 + Math.random() * 400, easing: 'cubic-bezier(.1,.8,.3,1)' },
      );
      anim.onfinish = () => d.remove();
    }
  };

  const onCta = (e: React.MouseEvent<HTMLButtonElement>) => {
    const b = ctaRef.current;
    if (b) {
      const r = b.getBoundingClientRect();
      const s = Math.max(r.width, r.height);
      const d = document.createElement('span');
      d.className = 'rip';
      d.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
      b.appendChild(d);
      setTimeout(() => d.remove(), 650);
    }
    burst(e.clientX, e.clientY, 14, 80);
    void startUpdate();
  };

  // Neeche swipe karke band karo
  const onPointerDown = (e: React.PointerEvent) => {
    if (!canDismiss) return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragStart.current = e.clientY;
    setDragY(0);
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (dragStart.current === null) return;
      setDragY(Math.max(0, e.clientY - dragStart.current));
    };
    const up = () => {
      if (dragStart.current === null) return;
      dragStart.current = null;
      setDragY((dy) => {
        if (dy > 100) setTimeout(close, 0);
        return 0;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  });

  // Done screen par confetti
  useEffect(() => {
    if (!doneName || !shown) return;
    try { navigator.vibrate?.([20, 40, 20]); } catch { /* ignore */ }
    const t = setTimeout(() => {
      const ok = rootRef.current?.querySelector('.ok');
      if (!ok) return;
      const o = ok.getBoundingClientRect();
      burst(o.left + o.width / 2, o.top + o.height / 2, 36, 150);
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneName, shown]);

  const startUpdate = async () => {
    if (!manifest) return;
    setError('');
    const { allowed } = await AppUpdate.canInstall().catch(() => ({ allowed: true }));
    if (!allowed) {
      setPhase('needPermission');
      await AppUpdate.openInstallSettings().catch(() => {});
      return;
    }
    setPercent(0);
    setPhase('downloading');
    typeTitle('Download ho raha hai…');
    try { localStorage.setItem(PENDING_KEY, String(manifest.versionCode)); } catch { /* ignore */ }
    try {
      await AppUpdate.downloadAndInstall({ versionCode: manifest.versionCode, url: manifest.apkUrl, sha256: manifest.sha256 });
      setPhase('installing');
      typeTitle('Download pura ho gaya');
    } catch (e: any) {
      try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
      setPhase('error');
      typeTitle('Update ruk gaya');
      setError(e?.message || 'Update download nahi hua. Internet check karke dobara try karo.');
    }
  };

  if (!open || !installed || (!manifest && !doneName)) return null;
  const busy = phase === 'downloading';
  const pct = Math.max(0, Math.min(100, percent));
  const releases = manifest
    ? (notes.length ? notes : [{ versionCode: manifest.versionCode, versionName: manifest.versionName, notes: ['Bug fixes aur improvements'] }])
    : [];
  const sub = busy
    ? `${pct}% ho gaya`
    : phase === 'installing'
      ? 'Install karne ke liye taiyar'
      : `Version ${manifest?.versionName ?? ''} · aapke paas ${installed.versionName}`;
  const ctaText = busy
    ? (pct >= 100 ? 'Download pura ho gaya' : `Download ho raha hai… ${pct}%`)
    : phase === 'installing' ? 'Dobara install karo' : phase === 'error' ? 'Dobara try karo' : 'Update karo';

  return (
    <div className="pg-upd" ref={rootRef} role="dialog" aria-modal="true" aria-label="App update">
      <div className={`dim${shown ? ' on' : ''}`} onClick={close} />
      <div
        className={`sheet${shown ? ' up' : ''}${dragStart.current !== null ? ' drag' : ''}`}
        style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
        onPointerDown={onPointerDown}
      >
        <div className="grab" />
        {doneName ? (
          <div className="done">
            <div className="ok"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></div>
            <h3>Update ho gaya!</h3>
            <p>Pixelgram {doneName} ab ready hai.</p>
            <button className="cta" type="button" onClick={close}><span>Pixelgram kholo</span></button>
          </div>
        ) : (
          <div>
            <div className="hd stg" style={{ '--i': 0 } as React.CSSProperties}>
              <div className={`ico${busy ? ' busy' : ''}`}>
                <svg className="ring" viewBox="0 0 64 64">
                  <defs>
                    <linearGradient id="pg-upd-rg" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0" stopColor="#6d3bff" /><stop offset=".6" stopColor="#c13bd8" /><stop offset="1" stopColor="#ff5c8a" />
                    </linearGradient>
                  </defs>
                  <circle className="bg" cx="32" cy="32" r="28" />
                  <circle className="fg" cx="32" cy="32" r="28" style={{ strokeDashoffset: 176 * (1 - pct / 100) }} />
                </svg>
                <svg viewBox="0 0 24 24"><path d="M9.5 4l1.4 3.6L14.5 9l-3.6 1.4L9.5 14l-1.4-3.6L4.5 9l3.6-1.4zM17 12l.9 2.1L20 15l-2.1.9L17 18l-.9-2.1L14 15l2.1-.9zM17.5 3l.6 1.4L19.5 5l-1.4.6-.6 1.4-.6-1.4L15.5 5l1.4-.6z" /></svg>
              </div>
              <div className="tt">
                <h3 className={typing ? 'ty' : undefined}>{title}</h3>
                <p>{sub}</p>
              </div>
              {canDismiss && (
                <button className="x" type="button" aria-label="Close" onClick={close}>
                  <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              )}
            </div>

            <div className="what stg" style={{ '--i': 1 } as React.CSSProperties}>
              <h4>Kya naya hai</h4>
              {releases.map((r) => (
                <div key={r.versionCode} className="rel">
                  {releases.length > 1 && <p className="ver">Version {r.versionName}</p>}
                  <ul>{r.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                </div>
              ))}
            </div>

            <div className="stg" style={{ '--i': 2 } as React.CSSProperties}>
              <div className={`prog${busy ? ' show' : ''}`}><i style={{ width: `${pct}%` }} /></div>
              <button
                ref={ctaRef}
                className={`cta${busy ? ' busy' : ''}`}
                style={busy ? ({ '--p': `${pct}%` } as React.CSSProperties) : undefined}
                type="button"
                disabled={busy}
                onClick={onCta}
              >
                <svg viewBox="0 0 24 24"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" /></svg>
                <span>{ctaText}</span>
              </button>
              {phase === 'installing' && <p className="note on">Install screen par “Update” dabao. Aapki login IDs safe rahengi.</p>}
              {phase === 'needPermission' && <p className="note on">Settings me Pixelgram ke liye “Install unknown apps” ON karo, phir wapas aao — update apne aap shuru ho jayega.</p>}
              {phase === 'error' && <p className="note on err">{error}</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AppUpdateSheet;
