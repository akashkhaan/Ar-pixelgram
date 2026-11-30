import { useStatusBarOverlay } from '@/lib/statusBarOverlay';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import MobileLayout from '@/components/layouts/MobileLayout';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import useGoBack from '@/hooks/use-go-back';
import { withTimeout } from '@/lib/withTimeout';
import { getFollowersCount, getFollowingCount, getUserPosts, getUserReels } from '@/services/api';
import { getUserVideos } from '@/services/videos';
import { formatCompact, summarizeProfessionalStats, type ProfessionalStats } from '@/lib/profile/professionalStats';
import './professionalDashboard.css';

const IC: Record<string, string> = {
  film: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 3v18M17 3v18M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4"/>',
  vid: '<rect x="2" y="6" width="14" height="12" rx="3"/><path d="M16 10.5l6-3.5v10l-6-3.5"/>',
  heart: '<path d="M12 21s-8-5.2-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.8-8 11-8 11z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.4c2.2.6 3.5 2.6 3.5 5.6"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
};
const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: IC[name] }} />;

const spring = 'cubic-bezier(.2,.9,.25,1)';
const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* ignore */ } };
const ease = (u: number) => 1 - Math.pow(1 - u, 4);
function rise(el: Element | null, delay: number, y = 28) {
  el?.animate([{ transform: `translateY(${y}px) scale(.95)`, opacity: 0 }, { transform: 'translateY(-3px) scale(1.01)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 650, delay, easing: spring, fill: 'backwards' });
}
function sparks(x: number, y: number, h: number, n: number) {
  for (let k = 0; k < n; k++) {
    const d = document.createElement('i'); d.className = 'pd-fx'; const z = 5 + Math.random() * 6;
    d.style.cssText = `left:${x}px;top:${y}px;width:${z}px;height:${z}px;background:hsl(${(h + Math.random() * 80 - 20 + 360) % 360} 90% 62%)`; document.body.append(d);
    const a = Math.random() * 6.283, v = 30 + Math.random() * 60;
    d.animate([{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * v}px),calc(-50% + ${Math.sin(a) * v}px)) scale(0)`, opacity: 0 }], { duration: 600 + Math.random() * 400, easing: 'cubic-bezier(.15,.8,.3,1)' }).onfinish = () => d.remove();
  }
}

/** Number that counts up; `bump` re-runs the count. */
const CountUp: React.FC<{ to: number; dur: number; delay?: number; bump?: number }> = ({ to, dur, delay = 0, bump = 0 }) => {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t = setTimeout(() => {
      const S = performance.now();
      const f = (now: number) => { const u = Math.min(1, (now - S) / dur); setV(Math.round(to * ease(u))); if (u < 1) raf = requestAnimationFrame(f); };
      raf = requestAnimationFrame(f);
    }, bump ? 0 : delay);
    return () => { clearTimeout(t); cancelAnimationFrame(raf); };
  }, [to, dur, delay, bump]);
  return <>{v >= 10000 ? formatCompact(v) : v}</>;
};

/** Apne reels, videos aur posts ke asli numbers — sirf owner ko dikhte hain. */
const ProfessionalDashboardPage: React.FC = () => {
  const { user } = useAuth();
  useStatusBarOverlay(true);
  const navigate = useNavigate();
  const goBack = useGoBack('/profile');
  const [stats, setStats] = useState<ProfessionalStats | null>(null);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [bumps, setBumps] = useState<Record<string, number>>({});
  const [seg, setSeg] = useState('');
  const [showPop, setShowPop] = useState(false);
  const heroRef = useRef<HTMLElement>(null);
  const applyRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setFailed(false);
    try {
      const [posts, reels, videos, fc, fg] = await withTimeout(
        Promise.all([
          getUserPosts(user.id, user.id),
          getUserReels(user.id),
          getUserVideos(user.id, user.id),
          getFollowersCount(user.id),
          getFollowingCount(user.id),
        ]),
        20000,
      );
      setStats(summarizeProfessionalStats({ posts, reels, videos }));
      setFollowers(fc);
      setFollowing(fg);
    } catch (e) {
      console.error('professional dashboard load failed', e);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const cards = stats
    ? [
        { icon: 'film', label: 'Reel views', value: stats.reelViews, h: 262, seg: 'fa' },
        { icon: 'vid', label: 'Video views', value: stats.videoViews, h: 330, seg: 'fb' },
        { icon: 'heart', label: 'Total likes', value: stats.totalLikes, h: 350 },
        { icon: 'users', label: 'Followers', value: followers, h: 205 },
        { icon: 'users', label: 'Following', value: following, h: 170 },
        { icon: 'eye', label: 'Total content', value: stats.contentCount, h: 38 },
      ]
    : [];

  // Entrance animation once data is shown.
  useEffect(() => {
    const root = rootRef.current;
    if (!stats || !root) return;
    rise(heroRef.current, 60, 34);
    root.querySelector('.ln')?.animate([{ strokeDashoffset: 420 }, { strokeDashoffset: 0 }], { duration: 1400, delay: 500, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
    root.querySelector('.fi')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: 1500, fill: 'forwards' });
    root.querySelector('.split .a')?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 900, delay: 700, easing: spring, fill: 'backwards' });
    root.querySelector('.split .b')?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 700, delay: 1000, easing: spring, fill: 'backwards' });
    root.querySelectorAll('.st').forEach((el, i) => {
      rise(el, 260 + i * 80, 30);
      el.querySelector('.ic')?.animate([{ transform: 'scale(0) rotate(-90deg)' }, { transform: 'scale(1.15) rotate(6deg)', offset: 0.6 }, { transform: 'none' }], { duration: 700, delay: 420 + i * 80, easing: 'cubic-bezier(.34,1.5,.5,1)', fill: 'backwards' });
    });
    rise(root.querySelector('.promo'), 1000, 18);
    rise(applyRef.current, 1120, 18);
    root.querySelector('h2')?.animate([{ opacity: 0, transform: 'translateX(-16px)' }, { opacity: 1, transform: 'none' }], { duration: 500, delay: 900, easing: spring, fill: 'backwards' });
    root.querySelectorAll('.tp').forEach((el, i) => el.animate([{ transform: 'translateX(40px) scale(.96)', opacity: 0 }, { transform: 'translateX(-4px)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 650, delay: 1000 + i * 110, easing: spring, fill: 'backwards' }));
  }, [stats]);

  const tapStat = (label: string, h: number, b: HTMLButtonElement, e: React.MouseEvent) => {
    buzz(10);
    const r = b.getBoundingClientRect(), z = Math.max(r.width, 140), rp = document.createElement('i'); rp.className = 'rp';
    rp.style.cssText = `width:${z}px;height:${z}px;left:${(e.clientX || r.left + 30) - r.left - z / 2}px;top:${(e.clientY || r.top + 30) - r.top - z / 2}px`;
    b.append(rp); rp.animate([{ transform: 'scale(0)', opacity: 0.4 }, { transform: 'scale(1.4)', opacity: 0 }], { duration: 600, easing: 'ease-out' }).onfinish = () => rp.remove();
    const ic = b.querySelector('.ic');
    ic?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25) rotate(-10deg)', offset: 0.4 }, { transform: 'scale(.95)', offset: 0.7 }, { transform: 'scale(1)' }], { duration: 560, easing: 'cubic-bezier(.34,1.7,.5,1)' });
    if (ic) { const c = ic.getBoundingClientRect(); sparks(c.left + c.width / 2, c.top + c.height / 2, h, 9); }
    b.querySelector('b')?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' });
    setBumps((p) => ({ ...p, [label]: (p[label] || 0) + 1 }));
  };

  // Hero soft 3D tilt
  const rafRef = useRef(0);
  const tilt = (e: React.PointerEvent) => {
    const hero = heroRef.current; if (!hero) return;
    const r = hero.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    const tx = (py - 0.5) * -10, ty = (px - 0.5) * 12;
    hero.style.setProperty('--px', px * 100 + '%'); hero.style.setProperty('--py', py * 100 + '%');
    if (!rafRef.current) rafRef.current = requestAnimationFrame(() => { rafRef.current = 0; hero.style.transition = 'none'; hero.style.transform = `perspective(900px) rotateX(${tx}deg) rotateY(${ty}deg) scale(1.01)`; });
  };
  const untilt = () => { const hero = heroRef.current; if (!hero) return; hero.style.transition = 'transform .6s cubic-bezier(.34,1.5,.5,1)'; hero.style.transform = ''; };

  const onApply = (e: React.MouseEvent) => {
    e.stopPropagation(); buzz([12, 30, 12]);
    const ap = applyRef.current; if (!ap) return;
    const r = ap.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top;
    ['🪙', '💰', '✨', '🪙', '💸', '🪙', '✨', '💰'].forEach((c) => {
      const d = document.createElement('i'); d.className = 'pd-fx'; d.textContent = c; d.style.cssText = `left:${x}px;top:${y}px;font-style:normal;font-size:${16 + Math.random() * 10}px;border-radius:0`; document.body.append(d);
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, v = 60 + Math.random() * 90;
      d.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * v}px),calc(-50% + ${Math.sin(a) * v}px)) scale(1.1) rotate(${(Math.random() - 0.5) * 200}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * v * 1.1}px),calc(-50% + ${Math.sin(a) * v + 90}px)) scale(.6)`, opacity: 0 }], { duration: 1000 + Math.random() * 400, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = () => d.remove();
    });
    ap.animate([{ transform: 'scale(1)' }, { transform: 'scale(.94)', offset: 0.25 }, { transform: 'scale(1.04)', offset: 0.6 }, { transform: 'scale(1)' }], { duration: 480, easing: 'cubic-bezier(.34,1.7,.5,1)' });
    setShowPop(true);
  };

  return (
    <MobileLayout hideHeader hideNav>
      <div className="pd" ref={rootRef}>
        <svg width="0" height="0" style={{ position: 'absolute' }}><defs><linearGradient id="sf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".45" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient></defs></svg>

        <header className="bar">
          <button className="bk" type="button" onClick={goBack} aria-label="Go back"><svg viewBox="0 0 24 24"><path d="M19 12H5M12 19l-7-7 7-7" /></svg></button>
          <h1>Professional dashboard</h1>
        </header>

        {loading ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="w-7 h-7 animate-spin text-muted-foreground" />
          </div>
        ) : failed || !stats ? (
          <div className="flex flex-col items-center justify-center py-20 text-center px-6">
            <p className="text-sm text-muted-foreground">Dashboard load nahi ho paaya. Internet check karke dobara try karein.</p>
            <Button onClick={load} className="mt-4 rounded-xl font-bold px-8">Retry</Button>
          </div>
        ) : (
          <main className="wrap">
            <section className="hero" ref={heroRef}
              onPointerDown={(e) => { tilt(e); buzz(6); }}
              onPointerMove={(e) => { if (e.buttons || e.pointerType === 'touch') tilt(e); }}
              onPointerUp={untilt} onPointerCancel={untilt} onPointerLeave={untilt}>
              <i className="o o1" /><i className="o o2" /><i className="sheen" />
              <svg className="spark" viewBox="0 0 220 90" preserveAspectRatio="none"><path className="fi" d="M0 80 C25 70 35 52 60 56 S100 78 125 48 S175 40 220 8 V90 H0z" /><path className="ln" d="M0 80 C25 70 35 52 60 56 S100 78 125 48 S175 40 220 8" /></svg>
              <div className="hl"><span className="tg"><svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8M15 7h6v6" /></svg></span>Total views</div>
              <div className="big" onClick={() => setBumps((p) => ({ ...p, __big: (p.__big || 0) + 1 }))}>
                <CountUp to={stats.totalViews} dur={bumps.__big ? 900 : 1300} delay={350} bump={bumps.__big} />
              </div>
              <p className="d">Pichhle 30 din me daale gaye reels &amp; videos par {formatCompact(stats.recentViews)} views</p>
              <div className={`split ${seg}`}>
                <i className="a" style={{ flex: Math.max(stats.reelViews, 1) }} />
                <i className="b" style={{ flex: Math.max(stats.videoViews, 1) }} />
              </div>
              <div className="promo"><span className="co">🪙</span><p>10k follower complete to apply your account monetize and earn money <b>START now</b></p></div>
              <button className="apply" ref={applyRef} type="button" onClick={onApply}>Apply<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>
            </section>

            <div className="grid">
              {cards.map((c, i) => (
                <button key={c.label} type="button" className="st" style={{ ['--h' as string]: c.h } as React.CSSProperties}
                  onClick={(e) => tapStat(c.label, c.h, e.currentTarget, e)}
                  onPointerDown={() => c.seg && setSeg(c.seg)}
                  onPointerUp={() => setSeg('')} onPointerCancel={() => setSeg('')} onPointerLeave={() => setSeg('')}>
                  <span className="ic"><Icon name={c.icon} /></span>
                  <b><CountUp to={c.value} dur={bumps[c.label] ? 650 : 1000} delay={480 + i * 80} bump={bumps[c.label]} /></b>
                  <span className="lb">{c.label}</span>
                </button>
              ))}
            </div>

            <h2>Top content</h2>
            {stats.top.length === 0 ? (
              <p className="tp" style={{ justifyContent: 'center', color: 'var(--mut)', fontSize: 13.5, fontWeight: 600, padding: 16 }}>
                Abhi kisi reel ya video par views nahi hain.
              </p>
            ) : (
              <div className="tops">
                {stats.top.map((item) => {
                  const h = item.kind === 'reel' ? 262 : 330;
                  return (
                    <button key={`${item.kind}-${item.id}`} type="button" className="tp" style={{ ['--h' as string]: h } as React.CSSProperties}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect(); sparks(e.clientX || r.left + 40, e.clientY || r.top + 30, h, 10); buzz(8);
                        navigate(item.kind === 'reel' ? `/reels?r=${item.id}` : `/videos/${item.id}`);
                      }}>
                      <span className="th">
                        {item.thumbnail ? <img src={item.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" /> : <Icon name={item.kind === 'reel' ? 'film' : 'play'} />}
                      </span>
                      <span className="tx"><b>{item.title}</b><span className="s">{item.kind === 'reel' ? 'Reel' : 'Video'} · {formatCompact(item.views)} views</span></span>
                    </button>
                  );
                })}
              </div>
            )}
          </main>
        )}

        {showPop && (
          <div className="pd-pop" role="dialog" aria-modal="true" onClick={() => setShowPop(false)}>
            <div className="card" onClick={(e) => e.stopPropagation()}>
              <div className="em">🔒</div>
              <h3>Your account 10k followers not complete</h3>
              <p>Aapke account me abhi 10k followers nahi huye hain. Jab 10k followers ho jayenge tab try karein.</p>
              <button type="button" onClick={() => setShowPop(false)}>OK</button>
            </div>
          </div>
        )}
      </div>
    </MobileLayout>
  );
};

export default ProfessionalDashboardPage;
