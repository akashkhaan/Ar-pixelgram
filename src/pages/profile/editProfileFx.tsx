import React, { useEffect, useRef, useState } from 'react';

export const buzz = (p: number | number[]) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
let AC: AudioContext | undefined;
export function tone(list: [number, number][]) {
  try {
    AC = AC || new ((window as any).AudioContext || (window as any).webkitAudioContext)();
    const ac = AC!;
    list.forEach(([f, t]) => {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ac.destination);
      const T = ac.currentTime + t; g.gain.setValueAtTime(.0001, T); g.gain.exponentialRampToValueAtTime(.06, T + .02); g.gain.exponentialRampToValueAtTime(.0001, T + .16); o.start(T); o.stop(T + .18);
    });
  } catch {}
}
export function sparks(x: number, y: number, h: number, n: number, emo?: string[]) {
  for (let k = 0; k < n; k++) {
    const d = document.createElement('i'); d.className = 'ep-pt';
    if (emo) { d.textContent = emo[k % emo.length]; d.style.cssText = `left:${x}px;top:${y}px;font-style:normal;font-size:${14 + Math.random() * 10}px`; }
    else { const z = 5 + Math.random() * 7; d.style.cssText = `left:${x}px;top:${y}px;width:${z}px;height:${z}px;border-radius:${Math.random() > .5 ? '50%' : '2px'};background:hsl(${(h + Math.random() * 120 - 20 + 360) % 360} 90% 62%)`; }
    document.body.append(d);
    const a = Math.random() * 6.283, v = 40 + Math.random() * 90;
    d.animate([{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * v}px),calc(-50% + ${Math.sin(a) * v}px)) scale(.9) rotate(${Math.random() * 300}deg)`, opacity: 1, offset: .55 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * v * 1.1}px),calc(-50% + ${Math.sin(a) * v + 60}px)) scale(.3)`, opacity: 0 }], { duration: 800 + Math.random() * 500, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = () => d.remove();
  }
}
export const center = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };

export const EP_CSS = `
.ep{--text:#14172b;--mut:#7b8099;--line:#e8eaf5;--tint:#f4f5fb;--g1:#6a5cff;--g2:#ff5fa2;--sp:cubic-bezier(.2,.9,.25,1.05);font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,"Noto Color Emoji",sans-serif;color:var(--text);background:#fff;min-height:100%;max-width:560px;margin:0 auto;padding:4px 18px max(36px,env(safe-area-inset-bottom))}
.ep *,.eps *{box-sizing:border-box}
.ep button,.eps button{font-family:inherit;color:inherit;border:0;background:transparent;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation;text-align:left}
.ep input,.ep textarea,.eps input{font-family:inherit;color:inherit}
.ep svg,.eps svg{fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.ep .bk{display:inline-flex;align-items:center;gap:8px;padding:8px 0;color:var(--mut);font-weight:700;font-size:14px}
.ep .bk svg{width:19px;height:19px;stroke-width:2.1}
.ep h1{font-size:24px;font-weight:800;letter-spacing:-.03em;margin:6px 0 4px}
.ep .avw{display:flex;flex-direction:column;align-items:center;gap:10px;margin:14px 0 6px}
.ep .av{position:relative;width:96px;height:96px;border-radius:50%;display:grid;place-items:center;font-size:42px;font-weight:800;color:#fff;text-align:center;background:linear-gradient(140deg,#c14bd8,#7a4dff);box-shadow:0 0 0 5px #ece8ff,0 16px 26px -14px rgba(122,77,255,.9)}
.ep .av img{position:absolute;inset:0;width:100%;height:100%;border-radius:50%;object-fit:cover}
.ep .cam{position:absolute;right:-2px;bottom:-2px;width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,var(--g1),#8a5cff);border:3px solid #fff;display:grid;place-items:center;color:#fff}
.ep .cam svg{width:15px;height:15px}
.ep .avw small{font-size:12.5px;color:var(--mut);font-weight:600}
.ep .shake{animation:ep-shk .45s}
@keyframes ep-shk{20%{transform:translateX(-8px)}40%{transform:translateX(8px)}60%{transform:translateX(-5px)}80%{transform:translateX(5px)}}
.ep .fl{display:block;margin-top:16px}
.ep .fl>span.t{display:block;font-size:13.5px;font-weight:800;margin:0 0 7px 2px}
.ep .in{display:flex;align-items:center;gap:8px;min-height:48px;border:1.5px solid var(--line);border-radius:16px;background:#fbfbfe;padding:0 14px;transition:border-color .2s,box-shadow .2s,background .2s}
.ep .in:focus-within{border-color:var(--g1);background:#fff;box-shadow:0 0 0 4px rgba(106,92,255,.12)}
.ep .in input,.ep .in textarea{flex:1;min-width:0;border:0;background:none;outline:none;font-size:15px;font-weight:600}
.ep .in .pre{color:var(--mut);font-weight:700;font-size:15px}
.ep .in.ta{align-items:flex-start;padding:12px 14px}
.ep .in textarea{resize:none;height:84px;line-height:1.45}
.ep .hint{font-size:12px;font-weight:700;margin:6px 0 0 2px}
.ep .cnt{text-align:right;font-size:12px;font-weight:700;color:var(--mut);margin-top:6px;padding-right:2px;font-variant-numeric:tabular-nums}
.ep .cnt.hot{color:#ff5a3c}
.ep .cnt span{display:inline-block;animation:ep-tk .3s cubic-bezier(.34,1.8,.5,1)}
@keyframes ep-tk{from{transform:translateY(-6px);opacity:.3}}
.ep .dob{width:100%;justify-content:space-between;cursor:pointer}
.ep .dob .v{font-size:15px;font-weight:600}
.ep .dob .v.flip{animation:ep-fp .5s cubic-bezier(.2,.9,.25,1.1)}
@keyframes ep-fp{from{transform:translateY(10px) rotateX(70deg);opacity:0}}
.ep .dob svg{width:18px;height:18px;color:var(--mut);transition:transform .3s}
.ep .dob.open svg{transform:rotate(180deg)}
.ep .rowc,.eps .rowc{display:flex;align-items:center;gap:12px;width:100%;margin-top:14px;padding:12px 14px;border-radius:20px;background:#fff;box-shadow:0 0 0 1.5px var(--line),0 10px 20px -16px rgba(60,50,160,.5);transition:transform .15s}
.ep button.rowc:active{transform:scale(.98)}
.ep .ri,.eps .ri{flex:none;width:42px;height:42px;border-radius:50%;display:grid;place-items:center;color:var(--g1);background:#efeaff}
.ep .ri svg,.eps .ri svg{width:20px;height:20px}
.ep .rt,.eps .rt{flex:1;min-width:0}
.ep .rt b,.eps .rt b{display:block;font-size:15px;font-weight:800;letter-spacing:-.01em}
.ep .rt span,.eps .rt span{display:block;font-size:12.5px;color:var(--mut);font-weight:600;margin-top:2px;line-height:1.35}
.ep .bdg{flex:none;min-width:26px;height:24px;padding:0 8px;border-radius:12px;background:#efeaff;color:var(--g1);font-size:12.5px;font-weight:800;display:grid;place-items:center}
.ep .bdg.bump{animation:ep-bp .5s cubic-bezier(.34,1.9,.5,1)}
@keyframes ep-bp{from{transform:scale(.4)}}
.ep .chev{width:18px;height:18px;color:#9aa0bb;flex:none}
.ep .sw{position:relative;flex:none;width:48px;height:28px;border-radius:14px;background:#d9dcec;transition:background .25s}
.ep .sw::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 2px 5px rgba(20,23,43,.3);transition:transform .35s cubic-bezier(.34,1.7,.5,1)}
.ep .sw.on{background:linear-gradient(120deg,var(--g1),var(--g2))}
.ep .sw.on::after{transform:translateX(20px)}
.ep .save{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:52px;margin-top:22px;border-radius:18px;overflow:hidden;color:#fff;font-weight:800;font-size:15.5px;text-align:center;background:linear-gradient(120deg,var(--g1),#a64bdc 60%,var(--g2));box-shadow:0 16px 26px -14px rgba(106,92,255,.9);transition:transform .15s,width .5s var(--sp),border-radius .5s}
.ep .save:active{transform:scale(.98)}
.ep .save::after{content:"";position:absolute;top:0;bottom:0;left:0;width:40%;background:linear-gradient(110deg,transparent,rgba(255,255,255,.45),transparent);transform:translateX(-150%);animation:ep-sh 4s ease-in-out 1.6s infinite}
@keyframes ep-sh{30%,100%{transform:translateX(380%)}}
.ep .save .lb{transition:opacity .2s,transform .3s}
.ep .save .spn,.ep .save .ok{position:absolute;opacity:0;transform:scale(.4);transition:opacity .2s,transform .4s cubic-bezier(.34,1.8,.5,1)}
.ep .save .spn{width:24px;height:24px;border-radius:50%;border:3px solid rgba(255,255,255,.35);border-top-color:#fff;animation:ep-spin .7s linear infinite}
@keyframes ep-spin{to{transform:rotate(360deg)}}
.ep .save .ok svg{width:26px;height:26px;stroke-width:3}
.ep .save.busy,.ep .save.done{width:52px;margin-left:auto;margin-right:auto;border-radius:26px}
.ep .save.busy .lb,.ep .save.done .lb{opacity:0;transform:scale(.6)}
.ep .save.busy .spn{opacity:1;transform:none}
.ep .save.done .ok{opacity:1;transform:none}
.ep .save.done{background:linear-gradient(120deg,#16b87a,#0fa3a8)}
.ep-scr{position:fixed;inset:0;z-index:100;background:rgba(20,23,43,.42);opacity:0;pointer-events:none;transition:opacity .35s}
.ep-scr.on{opacity:1;pointer-events:auto}
.eps{--text:#14172b;--mut:#7b8099;--line:#e8eaf5;--tint:#f4f5fb;--g1:#6a5cff;--g2:#ff5fa2;--sp:cubic-bezier(.2,.9,.25,1.05);font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--text);position:fixed;left:0;right:0;bottom:0;z-index:101;max-width:560px;margin:0 auto;max-height:92%;overflow-y:auto;overscroll-behavior:contain;background:#fff;border-radius:28px 28px 0 0;padding:10px 18px max(18px,env(safe-area-inset-bottom));box-shadow:0 -24px 60px -24px rgba(60,50,160,.5);transform:translateY(106%);transition:transform .6s var(--sp);scrollbar-width:none}
.eps::-webkit-scrollbar{display:none}
.eps.on{transform:none}
.eps .grab{width:44px;height:5px;border-radius:3px;background:#dcdff0;margin:0 auto 12px}
.eps .sh-h{display:flex;align-items:center;gap:12px;padding-bottom:12px;border-bottom:1px solid var(--line)}
.eps .sh-h .ri{width:40px;height:40px}
.eps .sh-h .rt b{font-size:17px}
.eps .xx{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;flex:none}
.eps .xx:active{background:var(--tint)}.eps .xx svg{width:19px;height:19px;stroke-width:2.3}
.eps .lk{margin-top:14px;opacity:0;transform:translateY(22px)}
.eps.on .lk{opacity:1;transform:none;transition:opacity .5s,transform .65s var(--sp);transition-delay:calc(.22s + var(--k) * 70ms)}
.eps .lh{display:flex;align-items:center;justify-content:space-between;margin-bottom:7px}
.eps .lh b{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:800}
.eps .lh b svg{width:15px;height:15px}
.eps .clr{display:flex;align-items:center;gap:4px;font-size:12px;font-weight:800;color:#ff4d5e !important;padding:2px 4px;transition:opacity .2s,transform .2s}
.eps .clr svg{width:13px;height:13px}
.eps .clr.hid{opacity:0;pointer-events:none;transform:scale(.8)}
.eps .lin{display:flex;align-items:center;gap:10px;height:46px;border:1.5px solid var(--line);border-radius:14px;background:#fbfbfe;padding:0 12px;transition:border-color .2s,box-shadow .2s}
.eps .lin:focus-within{border-color:var(--g1);background:#fff;box-shadow:0 0 0 4px rgba(106,92,255,.12)}
.eps .lin>svg{width:19px;height:19px;color:#6d7391;flex:none}
.eps .lin input{flex:1;min-width:0;border:0;background:none;outline:none;font-size:14px;font-weight:600}
.eps .tip{margin-top:16px;padding:11px 13px;border-radius:14px;background:var(--tint);font-size:12.5px;line-height:1.5;font-weight:500;color:#5b6078}
.eps .tip b{color:var(--text);font-weight:800}
.eps .btns{display:flex;gap:12px;margin-top:16px}
.eps .btns button{flex:1;height:50px;border-radius:16px;font-weight:800;font-size:15px;text-align:center;transition:transform .15s;display:flex;align-items:center;justify-content:center;gap:6px}
.eps .btns button:active{transform:scale(.97)}
.eps .b1{background:var(--tint) !important}
.eps .b2{color:#fff !important;background:linear-gradient(120deg,var(--g1),#a64bdc 60%,var(--g2)) !important;box-shadow:0 14px 22px -12px rgba(106,92,255,.9)}
.eps.dp{max-width:360px;bottom:50%;border-radius:28px;padding:0;overflow:hidden;transform:translateY(60px) scale(.92);opacity:0;pointer-events:none;transition:transform .55s var(--sp),opacity .3s;max-height:none;margin-bottom:-250px}
.eps.dp.on{transform:none;opacity:1;pointer-events:auto}
.eps .dh{padding:16px 20px 14px;color:#fff;background:linear-gradient(130deg,var(--g1),#a64bdc 55%,var(--g2))}
.eps .dh button{display:block;font-size:14px;font-weight:700;color:rgba(255,255,255,.8)}
.eps .dh .big{font-size:30px;font-weight:800;letter-spacing:-.02em;margin-top:2px;line-height:1.2}
.eps .dh .big.flip{animation:ep-fp .45s cubic-bezier(.2,.9,.25,1.1)}
.eps .dn{display:flex;align-items:center;justify-content:space-between;padding:12px 14px 4px}
.eps .dn b{font-size:14.5px;font-weight:800}
.eps .dn button{width:38px;height:38px;border-radius:50%;display:grid;place-items:center}
.eps .dn button:active{background:var(--tint)}.eps .dn svg{width:20px;height:20px;stroke-width:2.4}
.eps .cal{position:relative;padding:0 12px;height:268px;overflow:hidden}
.eps .pg{position:absolute;left:12px;right:12px;top:0}
.eps .pg.in1{animation:ep-pgr .36s var(--sp)}.eps .pg.in-1{animation:ep-pgl .36s var(--sp)}
@keyframes ep-pgr{from{transform:translateX(40px);opacity:0}}@keyframes ep-pgl{from{transform:translateX(-40px);opacity:0}}
.eps .wk,.eps .ds{display:grid;grid-template-columns:repeat(7,1fr);text-align:center}
.eps .wk span{font-size:12px;font-weight:800;color:var(--mut);padding:8px 0}
.eps .ds button{position:relative;height:40px;display:grid;place-items:center;font-size:14px;font-weight:700;border-radius:50%;text-align:center}
.eps .ds button i{position:absolute;inset:3px 0;margin:0 auto;aspect-ratio:1;max-height:34px;border-radius:50%;background:transparent;transform:scale(.5);transition:transform .35s cubic-bezier(.34,1.8,.5,1),background .2s;z-index:0}
.eps .ds button span{position:relative;z-index:1;transition:color .2s}
.eps .ds button.td i{box-shadow:inset 0 0 0 1.8px var(--g1)}
.eps .ds button.sl i{background:linear-gradient(135deg,var(--g1),var(--g2));transform:scale(1);box-shadow:none}
.eps .ds button.sl span{color:#fff}
.eps .ds button:not(.sl):active i{background:#efeaff;transform:scale(1)}
.eps .yg{position:absolute;inset:0;padding:6px 12px;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;overflow-y:auto;background:#fff;align-content:start;scrollbar-width:none;opacity:0;transform:scale(.96);pointer-events:none;transition:opacity .25s,transform .35s var(--sp);z-index:2}
.eps .yg::-webkit-scrollbar{display:none}
.eps .yg.on{opacity:1;transform:none;pointer-events:auto}
.eps .yg button{height:40px;border-radius:14px;text-align:center;font-weight:700;font-size:14px}
.eps .yg button.sl{background:linear-gradient(135deg,var(--g1),var(--g2));color:#fff}
.eps .da{display:flex;justify-content:flex-end;gap:6px;padding:6px 14px 14px}
.eps .da button{padding:10px 16px;border-radius:12px;font-weight:800;font-size:14px;color:var(--g1);text-align:center}
.eps .da button:first-child{margin-right:auto;color:var(--mut)}
.eps .da button:active{background:var(--tint)}
.ep-pt{position:fixed;z-index:9999;pointer-events:none}
`;

const MON = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const WD = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const same = (a: Date | null, b: Date | null) => !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const parseDob = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
export const fmtDob = (d: Date) => String(d.getDate()).padStart(2, '0') + ' ' + MON[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear();
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const DobPicker: React.FC<{ open: boolean; value: string; onClose: () => void; onSet: (v: string) => void }> = ({ open, value, onClose, onSet }) => {
  const today = new Date();
  const [tmp, setTmp] = useState<Date | null>(null);
  const [vy, setVy] = useState(today.getFullYear());
  const [vm, setVm] = useState(today.getMonth());
  const [dir, setDir] = useState(0);
  const [key, setKey] = useState(0);
  const [yrs, setYrs] = useState(false);
  const [flip, setFlip] = useState(0);
  const ygRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const s = parseDob(value); setTmp(s);
    const b = s || today; setVy(b.getFullYear()); setVm(b.getMonth()); setYrs(false); setDir(0); setKey(k => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => { if (yrs && ygRef.current) { const t = ygRef.current.querySelector('.sl') as HTMLElement | null; if (t) ygRef.current.scrollTop = t.offsetTop - 80; } }, [yrs]);
  const go = (d: number) => { let m = vm + d, y = vy; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } setVm(m); setVy(y); setDir(d); setKey(k => k + 1); };
  const hd = tmp || today;
  const first = (new Date(vy, vm, 1).getDay() + 6) % 7, n = new Date(vy, vm + 1, 0).getDate();
  const years: number[] = []; for (let y = today.getFullYear(); y >= 1940; y--) years.push(y);
  return (
    <section className={`eps dp${open ? ' on' : ''}`} aria-hidden={!open}>
      <div className="dh"><button type="button" onClick={() => setYrs(v => !v)}>{hd.getFullYear()}</button><div className="big flip" key={flip}>{WD[hd.getDay()]}, {hd.getDate()} {MON[hd.getMonth()].slice(0, 3)}</div></div>
      <div className="dn">
        <button type="button" aria-label="Previous month" onClick={() => go(-1)}><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6" /></svg></button>
        <b>{MON[vm]} {vy}</b>
        <button type="button" aria-label="Next month" onClick={() => go(1)}><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" /></svg></button>
      </div>
      <div className="cal">
        <div className={`pg${dir ? ' in' + dir : ''}`} key={key}>
          <div className="wk">{['M','T','W','T','F','S','S'].map((x, i) => <span key={i}>{x}</span>)}</div>
          <div className="ds">
            {Array.from({ length: first }).map((_, i) => <span key={'e' + i} />)}
            {Array.from({ length: n }).map((_, i) => { const dt = new Date(vy, vm, i + 1); return (
              <button key={i} type="button" className={`${same(dt, today) ? 'td ' : ''}${same(dt, tmp) ? 'sl' : ''}`} onClick={e => { setTmp(dt); setFlip(f => f + 1); buzz(8); const c = center(e.currentTarget); sparks(c.x, c.y, 285, 8); }}><i /><span>{i + 1}</span></button>
            ); })}
          </div>
        </div>
        <div className={`yg${yrs ? ' on' : ''}`} ref={ygRef}>
          {years.map(y => <button key={y} type="button" className={y === vy ? 'sl' : ''} onClick={() => { setVy(y); setYrs(false); setDir(0); setKey(k => k + 1); buzz(8); }}>{y}</button>)}
        </div>
      </div>
      <div className="da">
        <button type="button" onClick={() => { onSet(''); onClose(); }}>Clear</button>
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" onClick={() => { if (tmp) { onSet(iso(tmp)); tone([[660, 0], [990, .08]]); buzz([10, 30]); } onClose(); }}>Set</button>
      </div>
    </section>
  );
};
