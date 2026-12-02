// Pixelgram AI — awaaz se khulne wala voice assistant. Koi floating button nahi:
// app khula ho aur user "AI" (ya "hello pixelgram") bole to sheet neeche se khulti hai.
// Sheet me sawaal ka text aur spoken answer milta hai. Bahar ke sawaal ka jawab server wale AI (Gemini) se aata hai; key app me nahi.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ExternalLink, Mail, Facebook, Instagram, Youtube, Mic, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCall } from "@/contexts/CallContext";
import { useGroupCall } from "@/contexts/GroupCallContext";
import { answer, defaultSuggestions, speakableText, type BrainReply } from "@/lib/pixelgram-ai/brain.js";
import { getTopic, OWNER } from "@/lib/pixelgram-ai/knowledge.js";
import { listenForWake, listenOnce, speak, speechSupported, stopSpeaking, type Listener, type WakeListener } from "@/lib/pixelgram-ai/speech";
import { askOnline, type ChatMsg } from "@/lib/pixelgram-ai/online";
import { cn } from "@/lib/utils";

// Pages that use the mic themselves (recording) — AI stays quiet there.
const MIC_BUSY = [/^\/create-reel/, /^\/stories/, /^\/login/, /^\/register/, /^\/forgot-password/];
const LANG = "hi-IN"; // understands Hindi, Hinglish and Indian English

// "ruko / bas / chup / stop" — sirf AI ko chup karana hai, naya sawaal nahi.
const STOP = /^(ruko|ruk jao|bas|bas karo|chup|chup ho jao|stop|wait|रुको|रुक जाओ|बस|बस करो|चुप|चुप हो जाओ)[\s.!]*$/i;
const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
/** Mic ne jo suna usme se AI ki apni boli hui awaaz (echo) hatao; bacha hua user ka hai. */
function userPart(heard: string, spoken: string): string {
  if (STOP.test(heard.trim())) return heard.trim();
  const said = new Set(words(spoken));
  const mine = words(heard).filter((w) => !said.has(w));
  return mine.length >= 2 ? mine.join(" ") : "";
}

type Phase = "listening" | "thinking" | "answer";
type Turn = { q: string; r: BrainReply };

const PixelgramAssistant: React.FC = () => {
  const { user } = useAuth();
  const call = useCall();
  const group = useGroupCall();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("listening");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState<BrainReply | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const historyRef = useRef<ChatMsg[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const qRef = useRef<Listener | null>(null);
  const openRef = useRef(false);
  openRef.current = open;

  const inCall = (call.status !== "idle" && call.status !== "ended") || group.active;
  const allowed = !!user && !inCall && !MIC_BUSY.some((r) => r.test(location.pathname)) && speechSupported();

  const respond = useCallback(async (q: string) => {
    setHeard(q);
    setPhase("thinking");
    let r = answer(q);
    if (r.unknown) {
      // App ke bahar ka sawaal (ya jo offline nahi pata) — online AI se jawab
      const online = await askOnline([...historyRef.current, { role: "user", content: q }]);
      if (!openRef.current) return;
      if (online) r = { ...r, text: online, suggestions: [], unknown: false };
    }
    historyRef.current = [...historyRef.current, { role: "user" as const, content: q }, { role: "assistant" as const, content: r.text }].slice(-12);
    setTurns((t) => [...t, { q, r }]);
    setHeard("");
    setReply(r);
    setPhase("answer");
    // Bolte waqt bhi mic sunta hai: user beech me kuch bole to AI chup hokar naya sawaal sunta hai.
    const spoken = speakableText(r);
    let speaking = true;
    void speak(spoken, r.lang).finally(() => { speaking = false; if (openRef.current) setPhase((p) => (p === "answer" ? "listening" : p)); });
    const listen = async () => {
      let last = "";
      qRef.current = await listenOnce(LANG, (t) => {
        const u = speaking ? userPart(t, spoken) : t.trim();
        if (!u) return; // AI ki apni awaaz (echo) — ignore
        if (speaking) { speaking = false; void stopSpeaking(); }
        last = u; setPhase("listening"); setHeard(u);
      }, () => {
        if (!openRef.current) return;
        const q2 = last.trim();
        if (q2 && !STOP.test(q2)) respond(q2);
        else if (speaking || q2) void listen(); // abhi bol raha hai, ya "ruko" bola — sunte raho
        else setPhase("answer");
      });
    };
    await listen();
  }, []);

  const askFresh = useCallback(async () => {
    setPhase("listening");
    setHeard("");
    setReply(null);
    let last = "";
    qRef.current = await listenOnce(LANG, (t) => { last = t; setHeard(t); }, () => {
      if (!openRef.current) return;
      if (last.trim()) respond(last.trim());
      else setPhase("answer");
    });
  }, [respond]);

  // Unmount par mic aur awaaz band.
  useEffect(() => () => {
    qRef.current?.stop();
    void stopSpeaking();
  }, []);

  /** Wake phrase sunte hi turant kholo (koi "hello" nahi chahiye). */
  const openFast = useCallback((question: string, released: Promise<void>) => {
    if (openRef.current) return;
    setReply(null);
    setHeard("");
    setPhase("listening");
    setOpen(true);
    const q = (question || "").trim();
    // wake wala mic poori tarah chhoot jaye, phir sawaal ke liye naya mic khule
    void released.then(() => {
      if (!openRef.current) return;
      if (q) void respond(q);
      else void askFresh();
    });
  }, [respond, askFresh]);

  // Background wake: "AI" / "ai" (aur purana "hello pixelgram").
  // Sirf tab chalta hai jab assistant band ho, app screen par ho, call na ho, mic-busy page na ho.
  useEffect(() => {
    if (!allowed || open) return;
    let wake: WakeListener | null = null;

    const begin = () => {
      if (wake || openRef.current) return;
      if (document.visibilityState !== "visible") return;
      wake = listenForWake(LANG, (rest, released) => {
        wake = null;
        if (document.visibilityState !== "visible") return;
        openFast(rest, released);
      });
    };
    const end = () => { const w = wake; wake = null; void w?.stop(); };

    // app khulte hi lagbhag turant sunna shuru
    const startTimer = window.setTimeout(begin, 300);

    const onVisible = () => {
      // background me mic band
      if (document.visibilityState === "visible") begin();
      else end();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearTimeout(startTimer);
      end();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [allowed, open, openFast]);

  const close = useCallback(() => {
    qRef.current?.stop();
    stopSpeaking();
    setOpen(false);
    setHeard("");
    setReply(null);
    setTurns([]);
    historyRef.current = [];
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, heard, phase]);

  useEffect(() => { if (open && (!user || inCall)) close(); }, [open, user, inCall, close]);

  // Band hone par screen par kuch nahi dikhta (koi AI button nahi) — sirf awaaz se khulta hai.
  if (!open) return null;

  const hint = turns.length ? null : defaultSuggestions("hinglish");

  return (
    <div className="fixed inset-0 z-[80] flex items-end" role="dialog" aria-label="Pixelgram AI">
      <button type="button" aria-label="Close" onClick={close} className="absolute inset-0 bg-background/50 backdrop-blur-sm" />
      <div className="relative w-full animate-in slide-in-from-bottom duration-300 rounded-t-[28px] border-t border-border bg-card/95 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 text-card-foreground shadow-2xl backdrop-blur-xl">
        <div className={cn("pointer-events-none absolute inset-x-0 top-0 h-1 rounded-t-[28px] bg-gradient-to-r from-primary via-accent to-primary", phase !== "answer" && "animate-pulse")} />
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted" />
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Pixelgram AI</p>
          <button type="button" aria-label="Close" onClick={close} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
        </div>

        <div ref={scrollRef} className="max-h-[60vh] space-y-3 overflow-y-auto">
          {turns.map((t, i) => (
            <div key={i} className="space-y-2">
              <div className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground">{t.q}</p>
              </div>
              <div className="space-y-2">
                <p className="max-w-[90%] whitespace-pre-line rounded-2xl rounded-bl-sm bg-muted px-3 py-2 text-sm text-foreground">{t.r.text}</p>
                {t.r.topics.map((id) => (
                  <TopicCard key={id} id={id} onOpen={(route) => { close(); navigate(route); }} />
                ))}
                {t.r.showOwner && <OwnerCard />}
              </div>
            </div>
          ))}
          {(heard || phase === "thinking") ? (
            <div className="flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary/70 px-3 py-2 text-sm text-primary-foreground">{heard || "…"}</p>
            </div>
          ) : (!turns.length && phase === "listening" && (
            <p className="text-lg font-medium leading-snug">Boliye, kya poochna hai?</p>
          ))}
          {phase === "thinking" && <p className="text-xs text-muted-foreground animate-pulse">Soch raha hoon…</p>}
          {hint && phase === "listening" && !heard && (
            <p className="text-xs text-muted-foreground">Jaise: {hint.slice(0, 3).join(" • ")}</p>
          )}
        </div>

        <div className="mt-4 flex justify-center">
          <button
            type="button"
            aria-label="Phir se poochein"
            onClick={() => { qRef.current?.stop(); stopSpeaking(); askFresh(); }}
            className={cn("flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg", phase === "listening" && "animate-pulse ring-4 ring-primary/30")}
          >
            <Mic className="h-6 w-6" />
          </button>
        </div>
      </div>
    </div>
  );
};

const TopicCard: React.FC<{ id: string; onOpen: (route: string) => void }> = ({ id, onOpen }) => {
  const t = getTopic(id);
  if (!t) return null;
  return (
    <div className="rounded-2xl border border-border bg-background p-3">
      <p className="mb-2 text-sm font-semibold">{t.title}</p>
      <ol className="space-y-1.5">
        {t.steps.map((s, i) => (
          <li key={i} className="flex gap-2 text-sm">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      {t.notes?.map((n) => (
        <p key={n} className="mt-2 text-xs text-muted-foreground">{n}</p>
      ))}
      {t.route && (
        <button type="button" onClick={() => onOpen(t.route!)} className="mt-3 inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">
          Pixelgram me kholo <ExternalLink className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};

const OwnerCard: React.FC = () => (
  <div className="flex items-center gap-3 rounded-2xl border border-border bg-background p-3">
    <img src={OWNER.photo} alt={OWNER.name} className="h-14 w-14 rounded-full object-cover" />
    <div className="flex-1">
      <p className="text-sm font-semibold">{OWNER.name}</p>
      <p className="text-xs text-muted-foreground">{OWNER.role}</p>
      <div className="mt-2 flex gap-2">
        <a href={OWNER.links.facebook} target="_blank" rel="noreferrer" aria-label="Facebook" className="rounded-full bg-muted p-1.5"><Facebook className="h-4 w-4" /></a>
        <a href={OWNER.links.instagram} target="_blank" rel="noreferrer" aria-label="Instagram" className="rounded-full bg-muted p-1.5"><Instagram className="h-4 w-4" /></a>
        <a href={OWNER.links.youtube} target="_blank" rel="noreferrer" aria-label="YouTube" className="rounded-full bg-muted p-1.5"><Youtube className="h-4 w-4" /></a>
        <a href={`mailto:${OWNER.links.email}`} aria-label="Email" className="rounded-full bg-muted p-1.5"><Mail className="h-4 w-4" /></a>
      </div>
    </div>
  </div>
);

export default PixelgramAssistant;
