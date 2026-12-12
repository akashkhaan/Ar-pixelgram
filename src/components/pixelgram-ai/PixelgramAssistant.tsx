// Pixelgram AI — awaaz se khulne wala assistant. Koi floating button ya mic icon nahi.
// Naya Siri-style orb neeche se aata hai aur jawab milte hi glass panel me badal jata hai.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useCall } from "@/contexts/CallContext";
import { useGroupCall } from "@/contexts/GroupCallContext";
import { answer, speakableText } from "@/lib/pixelgram-ai/brain.js";
import { endTalk, listenForWake, listenOnce, prepareTalk, speak, speechSupported, stopSpeaking, takeTalkAudio, type Listener, type WakeListener } from "@/lib/pixelgram-ai/speech";
import { quietSound, restoreSound } from "@/lib/pixelgram-ai/quietMic";
import { keepScreenAwake } from "@/lib/pixelgram-ai/screenAwake";
import { waitForQuestion } from "@/lib/pixelgram-ai/questionListener.js";
import { askOnline, askVoice, editPhoto, generateImages, realIndiaNow, warmOnline, type ChatMsg, type PhotoEditResult } from "@/lib/pixelgram-ai/online";
import { editedLookSubject, parsePhotoEditRequest } from "@/lib/pixelgram-ai/photoEdit.js";
import GallerySheet from "@/components/reels/GallerySheet";
import { canUseInAppGallery, savePhotoToGallery } from "@/services/deviceGallery";
import { parseVoiceCommand } from "@/lib/pixelgram-ai/voiceCommand.js";
import { OWNER } from "@/lib/pixelgram-ai/knowledge.js";
import { imageUrls, parseImageRequest } from "@/lib/pixelgram-ai/imageRequest.js";
import { answerDateTime, festivalOnlinePrompt } from "@/lib/pixelgram-ai/dateTime.js";
import { accountReply, isOwnAccountRequest } from "@/lib/pixelgram-ai/accountRequest.js";
import { getOwnAssistantAccount, type AssistantAccount } from "@/lib/pixelgram-ai/account";
import { extractLinks, googleLink, isWebRequest } from "@/lib/pixelgram-ai/webLinks.js";
import "./pixelgram-assistant.css";

// Pages that use the mic themselves (recording) — AI stays quiet there.
const MIC_BUSY = [/^\/create-reel/, /^\/stories/, /^\/login/, /^\/register/, /^\/forgot-password/];
const LANG = "hi-IN";
const GREETING_TEXT = "Hello, main Pixelgram AI hoon. Main aapki kya help karun?";
const GREETING_SPEAK = "हेलो, मैं पिक्सेलग्राम AI हूँ। मैं आपकी क्या मदद करूँ?";

// "ruko / bas / chup / stop" — sirf AI ko chup karana hai, naya sawaal nahi.
const STOP = /^(ruko|ruk jao|bas|bas karo|chup|chup ho jao|stop|wait|रुको|रुक जाओ|बस|बस करो|चुप|चुप हो जाओ)[\s.!]*$/i;

type Phase = "listening" | "thinking" | "answer";
type Drag = { y: number; dy: number; last: number; time: number; velocity: number };

const AnimatedReply: React.FC<{ text: string }> = ({ text }) => {
  const tokens = text.split(/(\s+)/).filter(Boolean);
  const wordCount = tokens.filter((token) => !/^\s+$/.test(token)).length;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const [shown, setShown] = useState(reduced ? wordCount : 0);
  const [finished, setFinished] = useState(reduced);

  useEffect(() => {
    if (reduced || !wordCount) {
      setShown(wordCount);
      setFinished(true);
      return;
    }
    let current = 0;
    let finishTimer: number | undefined;
    const timer = window.setInterval(() => {
      current += 1;
      setShown(current);
      if (current >= wordCount) {
        window.clearInterval(timer);
        finishTimer = window.setTimeout(() => setFinished(true), 300);
      }
    }, 70);
    return () => {
      window.clearInterval(timer);
      if (finishTimer !== undefined) window.clearTimeout(finishTimer);
    };
  }, [reduced, wordCount]);

  let wordIndex = -1;
  return (
    <p className="pg-ai-msg">
      {tokens.map((token, index) => {
        if (/^\s+$/.test(token)) return <span className="pg-ai-space" key={index}>{token}</span>;
        wordIndex += 1;
        const visible = wordIndex < shown;
        const current = !finished && wordIndex === shown - 1;
        return (
          <span
            className={`pg-ai-word${visible ? " pg-ai-on" : ""}${current ? " pg-ai-now" : ""}`}
            key={index}
          >
            {token}
          </span>
        );
      })}
    </p>
  );
};

const PixelgramAssistant: React.FC = () => {
  const { user } = useAuth();
  const call = useCall();
  const group = useGroupCall();
  const location = useLocation();
  const [rendered, setRendered] = useState(false);
  const [open, setOpen] = useState(false);
  const [entered, setEntered] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [phase, setPhase] = useState<Phase>("listening");
  const [heard, setHeard] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyVersion, setReplyVersion] = useState(0);
  const [showOwner, setShowOwner] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [gen, setGen] = useState<{ count: number; pct: number; src?: string } | null>(null);
  const [account, setAccount] = useState<AssistantAccount | null>(null);
  const [links, setLinks] = useState<string[]>([]);
  const [micStuck, setMicStuck] = useState(false);
  // "meri photo edit karo" — gallery khuli hai, user photo chunega.
  const [editAsk, setEditAsk] = useState<string | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const historyRef = useRef<ChatMsg[]>([]);
  const qRef = useRef<Listener | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const chatRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const openRef = useRef(false);
  openRef.current = open;
  const galleryOpenRef = useRef(false);
  galleryOpenRef.current = galleryOpen;
  const imagesRef = useRef<string[]>([]);
  imagesRef.current = images;
  const respondRef = useRef<(q: string, typed?: boolean) => void>(() => {});

  const inCall = (call.status !== "idle" && call.status !== "ended") || group.active;
  const allowed = !!user && !inCall && !MIC_BUSY.some((r) => r.test(location.pathname)) && speechSupported();

  const closeRef = useRef<() => void>(() => {});

  /** Jawab ke baad mic phir chalu — jab tak user AI band na kare. */
  const listenAgain = useCallback(async () => {
    setPhase("listening");
    await quietSound();
    if (!openRef.current) { void restoreSound(); return; }
    qRef.current = waitForQuestion(listenOnce, LANG, (t) => { setHeard(t); }, (q2) => {
      if (!openRef.current) return;
      respondRef.current(q2);
    }, (t) => STOP.test(t));
  }, []);

  /** Chhota jawab dikhao + bolo, phir sunna jaari. */
  const replyAndListen = useCallback(async (text: string) => {
    qRef.current?.stop();
    setHeard("");
    setReplyText(text);
    setReplyVersion((v) => v + 1);
    setExpanded(true);
    setPhase("answer");
    await restoreSound();
    if (!openRef.current) return;
    await speak(text, "hinglish").catch(() => {});
    if (!openRef.current) return;
    await listenAgain();
  }, [listenAgain]);

  const respond = useCallback(async (spoken: string, typed = false) => {
    qRef.current?.stop();
    let q = spoken;
    // ChatGPT voice jaisa: asli awaaz Gemini sunta hai (offline engine Hindi galat sunta hai).
    let voiceReply = "";
    // "ab ja / band ho / chala ja" — server ka wait kiye bina turant band.
    if (parseVoiceCommand(spoken, { galleryOpen: galleryOpenRef.current })?.type === "ai-close") {
      closeRef.current();
      return;
    }
    if (!typed) {
      setHeard(spoken);
      setPhase("thinking");
      const audio = await takeTalkAudio();
      if (!openRef.current) return;
      if (audio) {
        const v = await askVoice(audio, historyRef.current, spoken);
        if (!openRef.current) return;
        if (v && !v.heard) { setHeard(""); await listenAgain(); return; } // sirf shor tha
        if (v) { q = v.heard; voiceReply = v.reply; }
      }
    }
    setHeard(q);

    // Seedhe hukm pehle: gallery kholo/band karo, download karo, AI band karo.
    const cmd = parseVoiceCommand(q, { galleryOpen: galleryOpenRef.current, hasImage: imagesRef.current.length > 0 });
    if (cmd?.type === "ai-close") { closeRef.current(); return; }
    if (cmd?.type === "gallery-close") {
      setGalleryOpen(false);
      setEditAsk(null);
      await replyAndListen("Gallery band kar di. Ab boliye, kya karna hai?");
      return;
    }
    if (cmd?.type === "gallery-open") {
      setEditAsk(cmd.instruction);
      setImages([]); setLinks([]); setShowOwner(false); setAccount(null);
      if (canUseInAppGallery()) setGalleryOpen(true);
      else fileInputRef.current?.click();
      await replyAndListen("Gallery khul gayi. Jo photo edit karni hai use chuniye.");
      return;
    }
    if (cmd?.type === "download") {
      const pics = imagesRef.current;
      if (!pics.length) { await replyAndListen("Abhi download karne ke liye koi photo nahi hai. Pehle photo banwaiye ya edit karwaiye."); return; }
      setPhase("thinking");
      let ok = 0;
      for (const src of pics) {
        try { if (await savePhotoToGallery(src)) ok += 1; } catch { /* agli photo */ }
      }
      await replyAndListen(ok ? `${ok > 1 ? `${ok} photos` : "Photo"} aapke phone ki gallery me save ho gayi.` : "Photo save nahi ho payi. Dobara boliye.");
      return;
    }

    setAccount(null);
    setPhase("thinking");
    let r = answer(q);
    const accountAsk = isOwnAccountRequest(q);
    let timeReply = answerDateTime(q, new Date(), r.lang);
    if (timeReply) {
      const now = await realIndiaNow();
      if (!openRef.current) return;
      timeReply = answerDateTime(q, now, r.lang);
    }
    if (timeReply) r = { ...r, text: timeReply, topics: [], suggestions: [], unknown: false };
    let ownAccount: AssistantAccount | null = null;

    // Account ka private data online AI ko nahi bhejte; app ka logged-in session hi ginti laata hai.
    if (accountAsk) {
      try {
        if (!user?.id) throw new Error("Login required");
        ownAccount = await getOwnAssistantAccount(user.id);
        if (!openRef.current) return;
        r = { ...r, text: accountReply(ownAccount, r.lang), topics: [], suggestions: [], unknown: false };
      } catch {
        if (!openRef.current) return;
        ownAccount = null;
        r = { ...r, text: r.lang === "en" ? "I couldn't load your account details. Please check the internet and ask again." : "Account details load nahi ho payi. Internet check karke dobara poochhiye.", topics: [], suggestions: [], unknown: false };
      }
    }

    const editReq = !accountAsk && !timeReply && !r.showOwner ? parsePhotoEditRequest(q) : null;
    if (editReq?.own) {
      // Upload maangne ke bajay seedha gallery kholo; photo chunte hi edit shuru.
      setEditAsk(editReq.instruction);
      setImages([]); setLinks([]); setShowOwner(false); setAccount(null);
      if (canUseInAppGallery()) setGalleryOpen(true);
      else fileInputRef.current?.click();
      r = { ...r, text: r.lang === "en" ? "Gallery is open. Tap the photo you want me to edit." : "Gallery khul gayi. Jo photo edit karni hai us par tap kijiye.", topics: [], suggestions: [], unknown: false };
    }
    const imgReq = editReq && !editReq.own
      ? { count: editReq.count, subject: editedLookSubject(editReq.subject) }
      : !editReq && !accountAsk && !timeReply ? parseImageRequest(q) : null;
    let pics: string[] = [];
    if (imgReq && !r.showOwner) {
      // ChatGPT jaisa: photo ke size ka box, 1% se 100% tak asli chalti progress.
      setReplyText(r.lang === "en" ? `Creating ${imgReq.count} photo${imgReq.count > 1 ? "s" : ""}...` : `${imgReq.count} photo bana raha hoon...`);
      setReplyVersion((v) => v + 1);
      setImages([]); setLinks([]); setShowOwner(false);
      setExpanded(true);
      setGen({ count: imgReq.count, pct: 1 });
      const expectMs = 9_000 + imgReq.count * 5_000;
      const t0 = Date.now();
      const tick = window.setInterval(() => {
        const frac = (Date.now() - t0) / expectMs;
        const pct = Math.min(99, Math.max(1, Math.round(frac < 1 ? frac * 90 : 90 + (1 - Math.exp(-(frac - 1))) * 9)));
        setGen((g) => (g ? { ...g, pct: Math.max(g.pct, pct) } : g));
      }, 200);
      try {
        pics = await generateImages(imgReq.subject, imgReq.count);
      } finally {
        window.clearInterval(tick);
      }
      setGen((g) => (g ? { ...g, pct: 100 } : g));
      await new Promise((res) => setTimeout(res, 350));
      setGen(null);
      if (!openRef.current) return;
      if (!pics.length) pics = imageUrls(imgReq);
      r = { ...r, text: r.lang === "en" ? `Here are ${pics.length} photos for you.` : `Ye rahe aapke ${pics.length} photos.`, topics: [], suggestions: [], unknown: false };
    }
    const webAsk = isWebRequest(q) && !r.showOwner && !accountAsk && !timeReply && pics.length === 0 && !editReq;
    let offline = false;
    // ChatGPT jaisa: har aam sawaal asli AI samjhe. Offline keyword-jawab sirf internet na ho tab.
    const special = accountAsk || !!timeReply || !!editReq || pics.length > 0 || !!r.showOwner || !!r.secret;
    if (!special) {
      const festivalPrompt = festivalOnlinePrompt(q, await realIndiaNow());
      const appHint = r.topics.length ? `\n\n(Pixelgram app ki jaankari — sirf tab use karo jab sawaal sach me isi ke baare me ho: ${speakableText(r)})` : "";
      const ask = festivalPrompt || (webAsk ? `${q}\n(Official website ka poora URL https:// ke saath zaroor likho.)` : `${q}${appHint}`);
      const online = voiceReply && !festivalPrompt && !webAsk && !r.topics.length
        ? voiceReply
        : await askOnline([...historyRef.current, { role: "user", content: ask }]);
      if (!openRef.current) return;
      if (online) r = { ...r, text: online, topics: [], suggestions: [], unknown: false };
      else offline = r.unknown === true;
    }
    const found = extractLinks(r.text);
    const replyLinks = pics.length || ownAccount || editReq ? [] : (found.length ? found : (webAsk || offline || r.unknown) ? [googleLink(q)] : []);
    historyRef.current = [...historyRef.current, { role: "user" as const, content: q }, { role: "assistant" as const, content: r.text }].slice(-12);
    const fullReply = speakableText(r);
    setHeard("");
    setReplyText(fullReply);
    setShowOwner(!!r.showOwner);
    setImages(pics);
    setAccount(ownAccount);
    setLinks(replyLinks);
    setReplyVersion((version) => version + 1);
    setExpanded(true);
    setPhase("answer");
    // AI bolte waqt mic band; bolna khatam hote hi chuppi me bhi sunta rahega.
    qRef.current?.stop();
    await restoreSound();
    if (!openRef.current) return;
    await speak(fullReply, r.lang).catch(() => {});
    if (!openRef.current) return;
    await listenAgain();
  }, [user?.id, listenAgain, replyAndListen]);
  respondRef.current = (q2: string, typed?: boolean) => { void respond(q2, typed); };

  /** Gallery se chuni photo ko edit karo — progress box, phir edited photo dikhao aur bolo. */
  const editPicked = useCallback(async (file: File) => {
    const instruction = editAsk || "photo edit karo";
    const preview = URL.createObjectURL(file);
    setGalleryOpen(false);
    setEditAsk(null);
    qRef.current?.stop();
    void stopSpeaking();
    setPhase("thinking");
    setReplyText("Photo edit kar raha hoon...");
    setReplyVersion((v) => v + 1);
    setImages([]); setLinks([]); setShowOwner(false); setAccount(null);
    setExpanded(true);
    setGen({ count: 1, pct: 1, src: preview });
    const expectMs = 15_000;
    const t0 = Date.now();
    const tick = window.setInterval(() => {
      const frac = (Date.now() - t0) / expectMs;
      const pct = Math.min(99, Math.max(1, Math.round(frac < 1 ? frac * 90 : 90 + (1 - Math.exp(-(frac - 1))) * 9)));
      setGen((g) => (g ? { ...g, pct: Math.max(g.pct, pct) } : g));
    }, 200);
    let out: string | null = null;
    let why: PhotoEditResult["reason"] = "server";
    try {
      const res = await editPhoto(file, instruction);
      out = res.image; why = res.reason;
    } finally {
      window.clearInterval(tick);
      window.setTimeout(() => URL.revokeObjectURL(preview), 1500);
    }
    setGen((g) => (g ? { ...g, pct: 100 } : g));
    await new Promise((res) => setTimeout(res, 300));
    setGen(null);
    if (!openRef.current) return;
    const text = out ? "Ye rahi aapki edit ki hui photo. Download karna ho to boliye — download karo."
      : why === "network" ? "Server tak photo nahi pahunchi. Thodi der me dobara photo chuniye."
      : why === "limit" ? "AI photo service ki limit abhi khatam hai, isliye edit nahi ho payi. Ye internet ki problem nahi hai."
      : why === "blocked" ? "Ye edit AI ne safety ki wajah se mana kar diya. Koi aur edit boliye."
      : "AI photo service ne abhi edit nahi kiya. Ye internet ki problem nahi hai — thodi der me dobara try kijiye.";
    setReplyText(text);
    setImages(out ? [out] : []);
    setReplyVersion((v) => v + 1);
    setPhase("answer");
    historyRef.current = [...historyRef.current, { role: "assistant" as const, content: text }].slice(-12);
    await restoreSound();
    if (!openRef.current) return;
    await speak(text, "hinglish").catch(() => {});
    if (!openRef.current) return;
    await listenAgain();
  }, [editAsk, listenAgain]);

  const askFresh = useCallback(async () => {
    qRef.current?.stop();
    setPhase("listening");
    setHeard("");
    await quietSound();
    if (!openRef.current) { void restoreSound(); return; }
    qRef.current = waitForQuestion(listenOnce, LANG, (t) => { setHeard(t); }, (question) => {
      if (!openRef.current) return;
      void respond(question);
    });
  }, [respond]);

  useEffect(() => () => {
    qRef.current?.stop();
    void endTalk();
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    void stopSpeaking();
    void restoreSound();
  }, []);

  /** Wake phrase sunte hi naya orb kholo; mic release ke baad sawaal sunno. */
  const openFast = useCallback((question: string, released: Promise<void>) => {
    if (openRef.current) return;
    warmOnline();
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setReplyText("");
    setHeard("");
    setExpanded(false);
    setEntered(false);
    setPhase("listening");
    setRendered(true);
    setOpen(true);
    const q = (question || "").trim();
    // Wake engine mic der se chhode to bhi sunna shuru ho — warna orb khula
    // rehta hai aur "bol nahi raha" lagta hai.
    const freed = Promise.race([released, new Promise<void>((r) => setTimeout(r, 450))]);
    void freed.then(() => {
      if (!openRef.current) return;
      if (q) { void respond(q); return; }
      // Khulte hi greeting; isi dauraan mic taiyaar ho jaata hai, phir pehli baat hi sun leta hai.
      void (async () => {
        setReplyText(GREETING_TEXT);
        setReplyVersion((v) => v + 1);
        setPhase("answer");
        await prepareTalk();
        if (!openRef.current) return;
        await speak(GREETING_SPEAK, "hinglish").catch(() => {});
        if (openRef.current) void askFresh();
      })();
    });
  }, [respond, askFresh]);

  // Background wake: "AI" / "ai" (aur "hello pixelgram"). UI band ho to kuch nahi dikhta.
  useEffect(() => {
    if (!allowed || open || rendered) return;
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

    const startTimer = window.setTimeout(begin, 300);
    const onVisible = () => {
      if (document.visibilityState === "visible") begin();
      else end();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearTimeout(startTimer);
      end();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [allowed, open, rendered, openFast]);

  // APK resume par listening ke dauran recognition beeps phir se chup rakho.
  useEffect(() => {
    if (!open || phase !== "listening") return;
    const onVisible = () => {
      if (document.visibilityState === "visible" && openRef.current) void quietSound();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [open, phase]);

  // 3 second tak kuch sunai na de to hint dikhao (mic busy/fail hone par).
  useEffect(() => {
    if (!open || phase !== "listening") { setMicStuck(false); return; }
    const t = window.setTimeout(() => { if (!heard.trim()) setMicStuck(true); }, 3000);
    return () => window.clearTimeout(t);
  }, [open, phase, heard]);

  const close = useCallback(() => {
    openRef.current = false;
    qRef.current?.stop();
    void stopSpeaking();
    void restoreSound();
    void endTalk();
    setOpen(false);
    setEntered(false);
    setHeard("");
    setGalleryOpen(false);
    setEditAsk(null);
    dragRef.current = null;
    setDragging(false);
    if (sheetRef.current) sheetRef.current.style.transform = "";
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setRendered(false);
      setExpanded(false);
      setReplyText("");
      setAccount(null);
      historyRef.current = [];
      closeTimerRef.current = null;
    }, 1000);
  }, []);

  closeRef.current = close;

  useEffect(() => { if (open && (!user || inCall)) close(); }, [open, user, inCall, close]);

  // AI khula ho tab tak phone ki screen band na ho.
  useEffect(() => {
    if (!open) return;
    keepScreenAwake(true);
    return () => keepScreenAwake(false);
  }, [open]);

  // Orb neeche se aaye; browser ko initial position paint karne ka ek frame milta hai.
  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, [open]);

  // AI tab tak khula rahe jab tak user khud band na kare (awaaz se "ab jao / AI band karo",
  // neeche swipe, ya Escape). Gallery band karne ya bahar tap karne se AI gayab nahi hota.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (galleryOpenRef.current) setGalleryOpen(false);
      else close();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  const fitSheet = useCallback(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    if (!expanded) {
      sheet.style.height = "56px";
      return;
    }
    const contentHeight = innerRef.current?.offsetHeight ?? 118;
    const maxHeight = Math.round(window.innerHeight * 0.78);
    sheet.style.height = `${Math.min(Math.max(contentHeight, 118), maxHeight)}px`;
    window.requestAnimationFrame(() => {
      if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
    });
  }, [expanded]);

  useEffect(() => {
    if (!rendered) return;
    fitSheet();
    const inner = innerRef.current;
    const observer = inner && typeof ResizeObserver !== "undefined" ? new ResizeObserver(fitSheet) : null;
    if (inner && observer) observer.observe(inner);
    window.addEventListener("resize", fitSheet);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", fitSheet);
    };
  }, [rendered, replyText, images, account, links, showOwner, fitSheet]);

  const onDragStart = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = { y: event.clientY, dy: 0, last: event.clientY, time: performance.now(), velocity: 0 };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onDragMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dy = event.clientY - drag.y;
    drag.dy = dy < 0 ? dy * 0.15 : dy;
    const now = performance.now();
    drag.velocity = (event.clientY - drag.last) / Math.max(1, now - drag.time);
    drag.last = event.clientY;
    drag.time = now;
    if (sheetRef.current) sheetRef.current.style.transform = `translate(-50%, ${drag.dy}px)`;
  };

  const onDragEnd = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);
    if (sheetRef.current) sheetRef.current.style.transform = "";
    if (drag.dy > (sheetRef.current?.offsetHeight ?? 56) * 0.3 || drag.velocity > 0.7) close();
  };

  // Band hone par screen par kuch nahi dikhta — sirf awaaz se khulta hai.
  if (!rendered) return null;

  return (
    <div className={`pg-ai-root${entered ? " pg-ai-open" : ""} pg-ai-state-${phase}`}>
      <span className="pg-ai-sr-only" aria-live="polite">{heard}</span>
      <section
        ref={sheetRef}
        className={`pg-ai-sheet${expanded ? " pg-ai-expanded" : ""}${dragging ? " pg-ai-dragging" : ""} pg-ai-${phase}`}
        role="dialog"
        aria-modal="false"
        aria-label="Pixelgram AI"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <div className="pg-ai-clip">
          <div className="pg-ai-veil" />
          <div ref={chatRef} className="pg-ai-chat" aria-live="polite">
            <div ref={innerRef} className="pg-ai-inner">
              {replyText && <AnimatedReply key={replyVersion} text={replyText} />}
              {gen && (
                <div className="pg-ai-extras" onPointerDown={(e) => e.stopPropagation()}>
                  <div className={`pg-ai-images${gen.count === 1 ? " pg-ai-images-one" : ""}`} aria-label={`Photo ban rahi hai ${gen.pct}%`}>
                    {Array.from({ length: gen.count }, (_, i) => (
                      <div key={i} className="pg-ai-gen">
                        {gen.src && <img className="pg-ai-gen-src" src={gen.src} alt="" style={{ filter: `blur(${Math.max(0, 14 - gen.pct / 7)}px) saturate(${0.6 + gen.pct / 250})` }} />}
                        <div className="pg-ai-gen-fill" style={{ height: `${gen.pct}%` }} />
                        <span>{gen.pct}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {!gen && editAsk && (
                <div className="pg-ai-extras" onPointerDown={(e) => e.stopPropagation()}>
                  <div className="pg-ai-owner-links">
                    <button type="button" onClick={() => (canUseInAppGallery() ? setGalleryOpen(true) : fileInputRef.current?.click())}>
                      Gallery se photo chuno
                    </button>
                  </div>
                </div>
              )}
              {!gen && (showOwner || account || images.length > 0 || links.length > 0) && (
                <div className="pg-ai-extras" onPointerDown={(e) => e.stopPropagation()}>
                  {account && (
                    <div className="pg-ai-account" aria-label="Aapka account">
                      <div className="pg-ai-account-person">
                        {account.avatarUrl ? (
                          <img src={account.avatarUrl} alt={account.fullName} onLoad={fitSheet} />
                        ) : (
                          <span className="pg-ai-account-avatar" aria-hidden="true">{(account.fullName || account.username).charAt(0).toUpperCase()}</span>
                        )}
                        <div className="pg-ai-account-name">
                          <strong>{account.fullName}</strong>
                          <span>@{account.username}</span>
                        </div>
                      </div>
                      <div className="pg-ai-account-stats">
                        <span><strong>{account.followers}</strong>Followers</span>
                        <span><strong>{account.following}</strong>Following</span>
                        <span><strong>{account.posts}</strong>Posts</span>
                        <span><strong>{account.reels}</strong>Reels</span>
                        <span><strong>{account.videos}</strong>Videos</span>
                      </div>
                    </div>
                  )}
                  {showOwner && (
                    <div className="pg-ai-owner-links">
                      <a href={OWNER.links.facebook} target="_blank" rel="noopener noreferrer">Facebook</a>
                      <a href={OWNER.links.instagram} target="_blank" rel="noopener noreferrer">Instagram</a>
                      <a href={OWNER.links.youtube} target="_blank" rel="noopener noreferrer">YouTube</a>
                      <a href={`mailto:${OWNER.links.email}`}>Email</a>
                    </div>
                  )}
                  {links.length > 0 && (
                    <div className="pg-ai-owner-links">
                      {links.map((href) => (
                        <a key={href} href={href} target="_blank" rel="noopener noreferrer">
                          {href.startsWith("https://www.google.com/search") ? "Google par dekho" : href.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").slice(0, 40)}
                        </a>
                      ))}
                    </div>
                  )}
                  {images.length > 0 && (
                    <>
                      <div className={`pg-ai-images${images.length === 1 ? " pg-ai-images-one" : ""}`}>
                        {images.map((src, i) => (
                          <a key={i} href={src} target="_blank" rel="noopener noreferrer">
                            <img src={src} alt={`Photo ${i + 1}`} loading="lazy" onLoad={fitSheet} />
                          </a>
                        ))}
                      </div>
                      <div className="pg-ai-owner-links">
                        <button type="button" onClick={() => respondRef.current("download karo", true)}>Download</button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="pg-ai-orb" aria-hidden="true" />
        <div className="pg-ai-beam" aria-hidden="true" />
        {phase === "listening" && micStuck && (
          <button
            type="button"
            className="pg-ai-retry"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => { setMicStuck(false); void askFresh(); }}
          >
            Sun nahi paya — dobara boliye
          </button>
        )}
      </section>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void editPicked(f);
        }}
      />
      <GallerySheet
        open={galleryOpen}
        only="image"
        onClose={() => setGalleryOpen(false)}
        onPick={(f, type) => { if (type === "image") void editPicked(f); }}
        onBrowseFiles={() => { setGalleryOpen(false); fileInputRef.current?.click(); }}
      />
    </div>
  );
};

export default PixelgramAssistant;
