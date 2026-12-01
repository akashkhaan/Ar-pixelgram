// Pixelgram AI — mic button se khulne wala voice assistant. Background me mic nahi chalta:
// app open karte hi speech engine ke repeated start/stop se tick-tick sound na aaye.
// Sheet me sawaal ka text aur spoken answer milta hai. Runs fully inside the app: no AI key.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ExternalLink, Mail, Facebook, Instagram, Youtube, Mic, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCall } from "@/contexts/CallContext";
import { useGroupCall } from "@/contexts/GroupCallContext";
import { answer, defaultSuggestions, speakableText, type BrainReply } from "@/lib/pixelgram-ai/brain.js";
import { getTopic, OWNER } from "@/lib/pixelgram-ai/knowledge.js";
import { listenOnce, listenLoop, speak, speechSupported, stopSpeaking, type Listener } from "@/lib/pixelgram-ai/speech";
import { isWake, parseAiWake, parseWake } from "@/lib/pixelgram-ai/wake.js";
import { cn } from "@/lib/utils";

// Pages that use the mic themselves (recording) — AI stays quiet there.
const MIC_BUSY = [/^\/create-reel/, /^\/stories/, /^\/login/, /^\/register/, /^\/forgot-password/];
const LANG = "hi-IN"; // understands Hindi, Hinglish and Indian English

type Phase = "listening" | "thinking" | "answer";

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
  const qRef = useRef<Listener | null>(null);
  const openRef = useRef(false);
  openRef.current = open;

  const inCall = (call.status !== "idle" && call.status !== "ended") || group.active;
  const allowed = !!user && !inCall && !MIC_BUSY.some((r) => r.test(location.pathname)) && speechSupported();

  const respond = useCallback(async (q: string) => {
    setHeard(q);
    setPhase("thinking");
    const r = answer(q);
    setReply(r);
    setPhase("answer");
    await speak(speakableText(r), r.lang);
    if (!openRef.current) return;
    // Listen for a follow-up question.
    setPhase("listening");
    setHeard("");
    let last = "";
    qRef.current = await listenOnce(LANG, (t) => { last = t; setHeard(t); }, () => {
      if (!openRef.current) return;
      if (last.trim()) respond(last.trim());
      else setPhase("answer");
    });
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

  // App khulne par background mic kabhi na chale. Speech engine ke baar-baar
  // start/stop hone se Android par poori app me tick-tick sound aati thi.
  // Assistant aur mic ab sirf user ke tap par start honge.
  useEffect(() => () => {
    qRef.current?.stop();
    void stopSpeaking();
  }, []);

  /** Wake phrase sunte hi turant kholo (koi "hello" nahi chahiye). */
  const openFast = useCallback((question?: string) => {
    if (openRef.current) return;
    setReply(null);
    setHeard("");
    setPhase("listening");
    setOpen(true);
    const q = (question || "").trim();
    if (q) void respond(q);
    else void askFresh();
  }, [respond, askFresh]);

  // Background wake: "AI" / "ai" / "एआई" (aur purana "hello pixelgram").
  // Sirf tab chalta hai jab assistant band ho, call na ho, mic-busy page na ho.
  useEffect(() => {
    if (!allowed || open) return;
    let stopped = false;
    let loop: Listener | null = null;
    let startTimer: number | undefined;

    const begin = () => {
      if (stopped || openRef.current || loop) return;
      if (document.visibilityState !== "visible") return;
      loop = listenLoop(LANG, (text, final) => {
        if (stopped || openRef.current) return;
        if (document.visibilityState !== "visible") return;
        if (!isWake(text)) return;
        const ai = parseAiWake(text);
        const helloRest = parseWake(text);
        const rest = ai?.rest || helloRest || "";
        // "ai" bina final ke bhi turant kholo; sawaal ho to final ka intezaar
        if (!final && rest.length >= 8) return;
        stopped = true;
        loop?.stop();
        loop = null;
        openFast(rest);
      });
    };

    const stopLoop = () => { loop?.stop(); loop = null; };

    // app khulte hi turant mic na khule (tick sound / battery) — 1.2s baad
    startTimer = window.setTimeout(begin, 1200);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        if (!openRef.current && !loop) begin();
      } else {
        // background me mic band — battery aur tick sound se bacho
        stopLoop();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopped = true;
      if (startTimer) window.clearTimeout(startTimer);
      stopLoop();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [allowed, open, openFast]);

  const close = useCallback(() => {
    qRef.current?.stop();
    stopSpeaking();
    setOpen(false);
    setHeard("");
    setReply(null);
  }, []);

  useEffect(() => { if (open && (!user || inCall)) close(); }, [open, user, inCall, close]);

  if (!open) {
    if (!allowed) return null;
    return (
      <button
        type="button"
        aria-label="Open Pixelgram AI"
        onClick={() => openFast()}
        className="fixed bottom-24 right-4 z-[60] flex h-10 items-center gap-1.5 rounded-full bg-primary px-3.5 text-primary-foreground shadow-lg ring-4 ring-primary/20 transition-transform active:scale-95"
      >
        <Mic className="h-4 w-4" />
        <span className="text-[13px] font-extrabold tracking-wide">AI</span>
      </button>
    );
  }

  const hint = reply ? null : defaultSuggestions("hinglish");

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

        <div className="max-h-[60vh] space-y-3 overflow-y-auto">
          <p className="text-lg font-medium leading-snug">
            {heard || (phase === "listening" ? "Sirf “AI” bolo — main khud khul jaunga" : "")}
          </p>
          {reply && (
            <div className="space-y-2">
              <p className="text-base text-foreground/90">{reply.text}</p>
              {reply.topics.map((id) => (
                <TopicCard key={id} id={id} onOpen={(route) => { close(); navigate(route); }} />
              ))}
              {reply.showOwner && <OwnerCard />}
            </div>
          )}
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
