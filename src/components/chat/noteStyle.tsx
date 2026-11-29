const PGN_CSS = `
.pgn-modal{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:1rem;background:rgba(0,0,0,.6);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);animation:pgnFade .35s both;perspective:1200px}
.pgn-card{width:100%;max-width:24rem;color:#fff;background:linear-gradient(#1a1730,#13111f)!important;border:0!important;border-radius:1.6rem!important;box-shadow:0 30px 70px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.1)!important;animation:pgnPop .6s cubic-bezier(.2,1.4,.4,1) both;font-family:"Plus Jakarta Sans",system-ui,sans-serif}
.pgn-card .border-b,.pgn-card .border-t{border-color:rgba(255,255,255,.06)!important}
.pgn-card .bg-card,.pgn-card .bg-card\/90{background:transparent}
.pgn-card .text-foreground{color:#fff}.pgn-card .text-muted-foreground{color:#8f8da6}
.pgn-ib{width:2rem;height:2rem;border-radius:50%!important;background:#1b1929!important;color:#c2bfdc!important;display:grid!important;place-items:center;padding:0!important;transition:transform .15s}.pgn-ib:active{transform:scale(.86)}
.pgn-shr{background:linear-gradient(110deg,#f0449a,#8b4cf0)!important;color:#fff!important;font-weight:800!important;border-radius:1rem!important;transition:opacity .3s,transform .3s cubic-bezier(.2,1.7,.4,1)}.pgn-shr:not(:disabled){transform:scale(1.04)}
.pgn-bub{background:#262240!important;border:0!important;border-radius:1.2rem!important;box-shadow:0 10px 24px rgba(0,0,0,.35)!important}
.pgn-bub>.rotate-45{background:#262240!important;border:0!important}
.pgn-bub textarea::placeholder{color:#7d7b94}
.pgn-bub.v{animation:pgnFl 3s ease-in-out infinite}
.pgn-bub.pgn-die{animation:pgnDie .5s forwards!important}
.pgn-card.pgn-out{animation:pgnOut .45s cubic-bezier(.5,0,.7,.4) forwards}
.pgn-mus{background:#1b1929!important;border:0!important;border-radius:1rem!important;color:#c9c3ee!important}
.pgn-chip{background:#1b1929!important;border:0!important;color:#fff!important}
.pgn-seen{background:#17152a!important;border:0!important}
.pgn-dust{position:fixed;z-index:60;pointer-events:none;border-radius:50%}
@keyframes pgnFade{from{opacity:0}}
@keyframes pgnPop{from{transform:scale(.7) translateY(2rem) rotateX(25deg);opacity:0}}
@keyframes pgnOut{to{transform:translateY(-3rem) scale(.6);opacity:0;filter:blur(6px)}}
@keyframes pgnFl{50%{transform:translateY(-3px)}}
@keyframes pgnDie{to{opacity:0;transform:scale(.6) translateY(-14px);filter:blur(10px)}}
`;

export function pgnDust(el: Element | null, cols = ["#8b6bff", "#e056c0", "#fff", "#33d8f4"]) {
  if (!el || typeof document === "undefined") return;
  const b = el.getBoundingClientRect();
  for (let i = 0; i < 28; i++) {
    const d = document.createElement("i");
    d.className = "pgn-dust";
    const z = 3 + Math.random() * 5;
    d.style.cssText = `width:${z}px;height:${z}px;background:${cols[i % cols.length]};left:${b.left + Math.random() * b.width}px;top:${b.top + Math.random() * b.height}px`;
    document.body.appendChild(d);
    d.animate(
      [{ transform: "none", opacity: 1 }, { transform: `translate(${(Math.random() - 0.5) * 80}px,${-30 - Math.random() * 60}px) scale(.3)`, opacity: 0 }],
      { duration: 700 + Math.random() * 400, easing: "cubic-bezier(.2,.8,.4,1)" }
    ).onfinish = () => d.remove();
  }
}

export const PgnStyle = () => <style>{PGN_CSS}</style>;
