import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Search,
  Copy,
  Check,
  Plus,
  Share2,
  Loader2,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { getMessagedProfiles, sendMessage, type Profile } from '@/services/api';
import { supabase } from '@/db/supabase';
import { toast } from 'sonner';
import GlassSearch from '@/components/common/GlassSearch';
import { toPreviewShareUrl, warmShareServer } from '@/lib/shareLinks';
import { WhatsAppIcon, FacebookIcon, TelegramIcon, XIcon } from '@/components/common/ShareIcons';
import { shareReelToWhatsAppStatus } from '@/lib/whatsappStatus';
import { createSharedStory } from '@/services/api';
import type { SharedStoryRef, SharedStoryKind } from '@/lib/storyShare';

interface InstagramShareSheetProps {
  open: boolean;
  onClose: () => void;
  url: string;
  title?: string;
  mediaType?: 'post' | 'reel' | 'video';
  thumbnailUrl?: string;
  /** Reel ki video file — "WhatsApp Status" button ke liye */
  videoUrl?: string;
  /** Reel banane wale ka username/DP — status video par chhapne ke liye */
  creatorUsername?: string | null;
  creatorAvatarUrl?: string | null;
  /** "Add to your story" ke liye content ka id (reel/post/video) */
  contentId?: string;
  /** Content kis user ka hai */
  ownerId?: string | null;
  /** Story par dikhne wala gana */
  musicTitle?: string | null;
  musicArtist?: string | null;
  musicArtworkUrl?: string | null;
  musicPreviewUrl?: string | null;
  musicTrackId?: string | null;
  musicStartMs?: number | null;
  /** Post caption ka snippet (sticker par chhota sa dikhta hai) */
  snippet?: string | null;
}

export const InstagramShareSheet: React.FC<InstagramShareSheetProps> = ({
  open,
  onClose,
  url,
  title = 'Pixelgram',
  mediaType = 'post',
  thumbnailUrl,
  videoUrl,
  creatorUsername,
  creatorAvatarUrl,
  contentId,
  ownerId,
  musicTitle,
  musicArtist,
  musicArtworkUrl,
  musicPreviewUrl,
  musicTrackId,
  musicStartMs,
  snippet,
}) => {
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [messagedFriends, setMessagedFriends] = useState<Profile[]>([]);
  const [searchResults, setSearchResults] = useState<Profile[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [searching, setSearching] = useState(false);
  const [sentMap, setSentMap] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [storyBusy, setStoryBusy] = useState(false);
  const [storyAdded, setStoryAdded] = useState(false);
  const [shown, setShown] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const rcRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const dropRef = useRef<(el: HTMLElement) => void>(() => {});
  const fx = useMemo(() => makeFx(() => ({ rc: rcRef.current, hint: hintRef.current, toast: toastRef.current, flash: flashRef.current, root: rootRef.current })), []);
  const [origin, setOrigin] = useState({ x: 0, y: 0, r: 2000 });
  useEffect(() => {
    if (!open) { setShown(false); setStoryAdded(false); return; }
    const W = window.innerWidth, H = window.innerHeight;
    const bc = lastTap || { x: W * 0.85, y: H * 0.6 };
    setOrigin({ x: bc.x, y: bc.y, r: Math.hypot(Math.max(bc.x, W - bc.x), Math.max(bc.y, H - bc.y)) + 30 });
    const t = requestAnimationFrame(() => { setShown(true); fx.open(bc); });
    const unbind = fx.bindDrag((el) => dropRef.current(el));
    const nt = setTimeout(() => fx.nudge(), 1900);
    return () => { cancelAnimationFrame(t); clearTimeout(nt); unbind(); };
  }, [open, fx]);

  // WhatsApp/Facebook par photo ke saath dikhne wala link (chat DM me app ka link hi jata hai)
  const externalUrl = useMemo(() => toPreviewShareUrl(url), [url]);
  useEffect(() => {
    if (open) warmShareServer();
  }, [open]);

  // Fetch ONLY users with whom the current user has chatted/messaged
  useEffect(() => {
    if (!open || !user) return;
    setLoadingFriends(true);
    setQuery('');
    setSearchResults([]);
    setSentMap({});

    (async () => {
      try {
        const messaged = await getMessagedProfiles(user.id);
        const valid = (messaged || []).filter((p) => p && p.user_id !== user.id);
        setMessagedFriends(valid);
      } catch (err) {
        console.error('Failed to load messaged friends for share:', err);
      } finally {
        setLoadingFriends(false);
      }
    })();
  }, [open, user]);

  // Debounced remote search for any accounts when search query is entered
  useEffect(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed || !user) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const { data: remoteProfiles, error } = await supabase
          .from('profiles')
          .select('*')
          .neq('user_id', user.id)
          .or(`username.ilike.%${trimmed}%,full_name.ilike.%${trimmed}%`)
          .limit(25);

        if (!error && remoteProfiles) {
          setSearchResults(remoteProfiles as Profile[]);
        }
      } catch (err) {
        console.error('Failed to search profiles for share:', err);
      } finally {
        setSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [query, user]);

  // Default view: ONLY messaged accounts
  // When searching: matching messaged accounts FIRST, followed by any other searched accounts
  const displayedFriends = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return messagedFriends;
    }

    const seen = new Set<string>();
    const list: Profile[] = [];

    // 1. Matches from already messaged contacts
    for (const f of messagedFriends) {
      if (
        f.username?.toLowerCase().includes(trimmed) ||
        f.full_name?.toLowerCase().includes(trimmed)
      ) {
        seen.add(f.user_id);
        list.push(f);
      }
    }

    // 2. Additional matches from search
    for (const f of searchResults) {
      if (!seen.has(f.user_id)) {
        seen.add(f.user_id);
        list.push(f);
      }
    }

    return list;
  }, [query, messagedFriends, searchResults]);

  if (!open) return null;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(externalUrl);
      setCopied(true);
      toast.success('Link copied to clipboard!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Failed to copy link');
    }
  };

  const handleSendDM = async (friend: Profile) => {
    if (!user || sentMap[friend.user_id]) return;
    try {
      const msg = `Check out this ${mediaType} on Pixelgram:
${url}`;
      await sendMessage(friend.user_id, msg);
      setSentMap((prev) => ({ ...prev, [friend.user_id]: true }));

      // Add to messaged list if not present so it stays in recent list
      setMessagedFriends((prev) => {
        if (prev.some((p) => p.user_id === friend.user_id)) return prev;
        return [friend, ...prev];
      });

      toast.success(`Sent to @${friend.username}`);
    } catch {
      toast.error('Failed to send message');
    }
  };

  // APK me navigator.share nahi hota, isliye Capacitor Share plugin pehle try
  // karte hain. Pehle yahan seedha "copy" ho jaata tha — isliye share options
  // khulte hi nahi the.
  const handleNativeShare = async () => {
    const sharePayload = {
      title,
      text: `Check out this ${mediaType} on Pixelgram`,
      url: externalUrl,
      dialogTitle: 'Share to',
    };

    // 1) Native (Android intent chooser) — APK ke liye
    try {
      const { Share } = await import('@capacitor/share');
      // canShare() ek object deta hai: { value: boolean }
      const capability = await Share.canShare();
      const canShare = typeof capability === 'boolean' ? capability : Boolean(capability?.value);
      if (canShare) {
        await Share.share(sharePayload);
        return;
      }
    } catch (err) {
      // user ne cancel kiya to chup raho
      if (err instanceof Error && /cancel|abort|dismiss/i.test(err.message)) return;
    }

    // 2) Browser / PWA ka OS share sheet
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share(sharePayload);
        return;
      } catch (err) {
        // user ne cancel kiya to chup raho, warna neeche fallback
        if (err instanceof Error && /abort|cancel/i.test(err.message)) return;
      }
    }

    // 3) Kuch bhi na chale to copy + saaf message
    await handleCopyLink();
  };

  const handleWhatsAppStatus = async () => {
    if (!videoUrl || statusBusy) return;
    setStatusBusy(true);
    const toastId = toast.loading('Reel WhatsApp Status ke liye taiyaar ho rahi hai…');
    try {
      const result = await shareReelToWhatsAppStatus(videoUrl, externalUrl, {
        username: creatorUsername,
        avatarUrl: creatorAvatarUrl,
      });
      if (result === 'opened') {
        toast.success('WhatsApp khul gaya — Status lagayein ✨', { id: toastId });
        onClose();
      } else if (result === 'shared' || result === 'completed') {
        toast.success('WhatsApp status par lagaya gaya ✨', { id: toastId });
        onClose();
      } else if (result === 'cancelled') {
        toast.dismiss(toastId);
      } else if (result === 'no_whatsapp') {
        toast.error('Phone me WhatsApp nahi mila', { id: toastId });
      } else if (result === 'fallback') {
        toast.message('Video share nahi ho paya, WhatsApp me link bheja ja raha hai', { id: toastId });
      } else {
        toast.error('Reel download nahi ho payi, dobara try karo', { id: toastId });
      }
    } finally {
      setStatusBusy(false);
    }
  };

  const shareText = encodeURIComponent(`Check out this ${mediaType} on Pixelgram: ${externalUrl}`);
  const encodedUrl = encodeURIComponent(externalUrl);

  const statusChannel =
    mediaType === 'reel' && videoUrl
      ? [
          {
            name: 'WhatsApp Status',
            color: '#25D366',
            isStatus: true,
            action: handleWhatsAppStatus,
          },
        ]
      : [];

  const socialChannels: Array<{
    name: string;
    color: string;
    Icon?: React.FC<{ className?: string }>;
    isCopy?: boolean;
    isMore?: boolean;
    isStatus?: boolean;
    action: () => void;
  }> = [
    ...statusChannel,
    {
      name: 'WhatsApp',
      color: '#25D366',
      Icon: WhatsAppIcon,
      action: () => window.open(`https://api.whatsapp.com/send?text=${shareText}`, '_blank'),
    },
    {
      name: 'Facebook',
      color: '#1877F2',
      Icon: FacebookIcon,
      action: () => window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`, '_blank'),
    },
    {
      name: 'Telegram',
      color: '#229ED9',
      Icon: TelegramIcon,
      action: () => window.open(`https://t.me/share/url?url=${encodedUrl}&text=${encodeURIComponent(`Check out this ${mediaType} on Pixelgram:`)}`, '_blank'),
    },
    {
      name: 'X (Twitter)',
      color: '#000000',
      Icon: XIcon,
      action: () => window.open(`https://twitter.com/intent/tweet?url=${encodedUrl}&text=${shareText}`, '_blank'),
    },
    {
      name: 'Copy Link',
      color: '#6366f1',
      isCopy: true,
      action: handleCopyLink,
    },
    {
      name: 'More...',
      color: '#8b5cf6',
      isMore: true,
      action: handleNativeShare,
    },
  ];

  // ---- HTML wala design: animation helpers (sirf dikhawat, logic same) ----
  const hueOf = (s?: string | null) => {
    let h = 0;
    for (const ch of s || 'u') h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  };

  const handleAddStory = async (btn: HTMLElement | null) => {
    if (storyBusy || storyAdded || !contentId) return;
    if (!user) { toast.error('Login zaroori hai'); return; }
    setStoryBusy(true);
    fx.addStoryFly(btn);
    try {
      const kind: SharedStoryKind = mediaType === 'reel' ? 'reel' : mediaType === 'video' ? 'video' : 'post';
      const ref: SharedStoryRef = {
        kind,
        id: contentId,
        ownerId: ownerId || null,
        ownerUsername: creatorUsername || null,
        ownerAvatarUrl: creatorAvatarUrl || null,
        title: musicTitle || null,
        artist: musicArtist || null,
        artworkUrl: musicArtworkUrl || null,
        previewUrl: musicPreviewUrl || null,
        trackId: musicTrackId || null,
        startMs: musicStartMs || 0,
        thumbnailUrl: thumbnailUrl || null,
        mediaUrl: videoUrl || (mediaType === 'post' ? thumbnailUrl || null : null),
        snippet: snippet || null,
      };
      await createSharedStory(ref);
      setStoryAdded(true);
      fx.storyBurst(btn);
    } catch (err) {
      console.error('story share failed', err);
      toast.error('Story par nahi laga, dobara try karein');
    } finally {
      setStoryBusy(false);
    }
  };

  const sendFriend = (f: Profile, ava: HTMLElement | null, viaDrop = false) => {
    if (!user || sentMap[f.user_id]) return;
    if (!viaDrop) fx.sendTo(ava, hueOf(f.username), () => fx.landRing(ava));
    handleSendDM(f);
  };

  const runChannel = (item: { action: () => void }, ai: HTMLElement | null, viaDrop = false) => {
    if (!viaDrop) fx.sendTo(ai, 200, () => ai?.closest('.pgs-ap')?.classList.add('sent'));
    item.action();
  };

  // drag & drop se drop hua target -> asli kaam
  const onDropTarget = (el: HTMLElement) => {
    const uid = el.dataset.uid;
    const app = el.dataset.app;
    if (el.dataset.story) { handleAddStory(el.closest('.pgs-ap') as HTMLElement); return; }
    if (uid) {
      const f = displayedFriends.find((p) => p.user_id === uid);
      if (f) { fx.celebrate(el, hueOf(f.username), () => fx.landRing(el)); sendFriend(f, el, true); }
      return;
    }
    if (app) {
      const item = socialChannels.find((c) => c.name === app);
      if (item) { fx.celebrate(el, 200, () => el.closest('.pgs-ap')?.classList.add('sent')); runChannel(item, el, true); }
    }
  };
  dropRef.current = onDropTarget;

  return (
    <div ref={rootRef} className={`pgs-root${shown ? ' pgs-open' : ''}`} style={{ ['--x' as string]: `${origin.x}px`, ['--y' as string]: `${origin.y}px`, ['--r' as string]: `${origin.r}px` } as React.CSSProperties}>
      <style>{SHARE_CSS}</style>
      <svg width="0" height="0" style={{ position: 'absolute' }}><defs><linearGradient id="pgs-pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6a5cff" /><stop offset="1" stopColor="#ff5fa2" /></linearGradient></defs></svg>
      <div className="pgs-scrim" onClick={onClose} />
      <div className="pgs-flash" ref={flashRef} />
      <div className="pgs-hint" ref={hintRef}>Drag to send</div>
      <div className="pgs-toast" ref={toastRef}><i><Check strokeWidth={3.2} /></i><span>Added to your story</span></div>
      <div className="pgs-rc" ref={rcRef} style={thumbnailUrl ? { backgroundImage: `linear-gradient(rgba(0,0,0,.15),rgba(0,0,0,.15)),url("${thumbnailUrl}")` } : undefined}>
        <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
      </div>

      <div className="pgs-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="pgs-grab" />
        <div className="pgs-hd">
          <h2>Share to</h2>
          <div className="flex items-center gap-2">
          <button
            type="button"
            className="pgs-x"
            onClick={() => setSearchOpen((v) => { if (v) setQuery(''); return !v; })}
            aria-label="Search"
          >
            <Search className="w-[18px] h-[18px]" strokeWidth={2.4} />
          </button>
          <button type="button" className="pgs-x" onClick={onClose} aria-label="Close">
            <X className="w-[18px] h-[18px]" strokeWidth={2.4} />
          </button>
          </div>
        </div>

        {/* Search — icon dabane par hi khulta hai */}
        {searchOpen && (
        <div className="px-4 pt-3 pb-1">
          <div className="relative flex items-center bg-muted/70 rounded-xl px-3 py-2 border border-border/50">
            <GlassSearch
              autoFocus
              placeholder="Search people..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {searching && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground mr-1.5 shrink-0" />
            )}
            {query && (
              <button
                onClick={() => setQuery('')}
                className="p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        )}

        <div className="pgs-grid">
          {loadingFriends ? (
            <div className="pgs-none">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" style={{ color: '#6a5cff' }} />
              Loading contacts…
            </div>
          ) : displayedFriends.length === 0 ? (
            <div className="pgs-none">
              {query.trim()
                ? `No accounts found for "${query.trim()}". You can still share via social apps below.`
                : 'No recent chats found. Search people above to send in DM, or share via apps below.'}
            </div>
          ) : (
            displayedFriends.map((f, ix) => {
              const isSent = sentMap[f.user_id];
              return (
                <button
                  type="button"
                  key={f.user_id}
                  className={`pgs-u${isSent ? ' sent' : ''}`}
                  style={{ ['--i' as string]: ix } as React.CSSProperties}
                  onClick={(e) => sendFriend(f, e.currentTarget.querySelector('.pgs-ava'))}
                  disabled={isSent}
                >
                  <span className="pgs-ava" data-uid={f.user_id} data-h={hueOf(f.username)} style={{ ['--h' as string]: hueOf(f.username) } as React.CSSProperties}>
                    {f.avatar_url ? (
                      <img src={f.avatar_url} alt={f.username} />
                    ) : (
                      f.username?.[0]?.toUpperCase() || 'U'
                    )}
                    <span className="pgs-ck"><Check strokeWidth={3.2} /></span>
                  </span>
                  <b>{f.full_name || f.username}</b>
                  <small>{isSent ? 'Sent' : `@${f.username}`}</small>
                </button>
              );
            })
          )}
        </div>

        <div className="pgs-apps">
          <div className="pgs-lab">SHARE TO APPS</div>
          <div className="pgs-ar">
            {contentId && (
              <button
                type="button"
                className={`pgs-ap${storyAdded ? ' done' : ''}`}
                disabled={storyBusy || storyAdded}
                onClick={(e) => handleAddStory(e.currentTarget)}
              >
                <span className="pgs-ai st" data-story="1" data-h="320">
                  <span className="rg" />
                  {storyAdded ? <Check /> : <Plus />}
                </span>
                {storyAdded ? 'Story par lag gaya' : 'Add to your story'}
              </button>
            )}
            {socialChannels.map((item) => (
              <button
                type="button"
                key={item.name}
                className="pgs-ap"
                onClick={(e) => runChannel(item, e.currentTarget.querySelector('.pgs-ai'))}
              >
                <span className="pgs-ai" data-app={item.name} data-h="200" style={{ background: item.color }}>
                  {item.isStatus ? (
                    statusBusy ? (
                      <Loader2 className="animate-spin text-white" />
                    ) : (
                      <>
                        <span className="pgs-dash" />
                        <WhatsAppIcon className="w-5 h-5" />
                      </>
                    )
                  ) : item.isCopy ? (
                    copied ? <Check className="text-white" /> : <Copy className="text-white" />
                  ) : item.isMore ? (
                    <Share2 className="text-white" />
                  ) : item.Icon ? (
                    <item.Icon className="w-7 h-7" />
                  ) : null}
                  <span className="pgs-ck"><Check strokeWidth={3.2} /></span>
                </span>
                {item.isCopy && copied ? 'Copied!' : item.name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ================= HTML wale effects (DOM par, React state ko nahi chhoote) ================= */
type Pt = { x: number; y: number };
let AC: AudioContext | null = null;
const audio = () => {
  try {
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    AC = AC || new (W.AudioContext || W.webkitAudioContext!)();
    return AC;
  } catch { return null; }
};
const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* */ } };
const center = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r }; };
const bez = (a: number, b: number, c: number, u: number) => { const k = 1 - u; return k * k * a + 2 * k * u * b + u * u * c; };
const dbez = (a: number, b: number, c: number, u: number) => 2 * (1 - u) * (b - a) + 2 * u * (c - b);
const mk = (cls: string, css: string, host: HTMLElement = document.body) => { const d = document.createElement('i'); d.className = cls; d.style.cssText = css; host.append(d); return d; };

function pop(f1: number, f2: number) {
  const ac = audio(); if (!ac) return;
  try {
    ([[f1, 0], [f2, 0.08]] as const).forEach(([f, t]) => {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ac.destination);
      const T = ac.currentTime + t; g.gain.setValueAtTime(0.0001, T); g.gain.exponentialRampToValueAtTime(0.06, T + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, T + 0.16); o.start(T); o.stop(T + 0.18);
    });
  } catch { /* */ }
}
function whoosh() {
  const ac = audio(); if (!ac) return;
  try {
    const len = ac.sampleRate * 0.55, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
    const src = ac.createBufferSource(); src.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4; const T = ac.currentTime;
    f.frequency.setValueAtTime(350, T); f.frequency.exponentialRampToValueAtTime(3400, T + 0.45);
    const g = ac.createGain(); g.gain.value = 0.14; src.connect(f); f.connect(g); g.connect(ac.destination); src.start(T);
  } catch { /* */ }
}
function sparks(x: number, y: number, h: number, n: number) {
  for (let k = 0; k < n; k++) {
    const sz = 5 + Math.random() * 7;
    const d = mk('pgs-spark', `left:${x}px;top:${y}px;width:${sz}px;height:${sz}px;margin:${-sz / 2}px 0 0 ${-sz / 2}px;background:hsl(${(h + Math.random() * 140) % 360} 95% 62%)`);
    const a = Math.random() * 6.283, dist = 36 + Math.random() * 80;
    d.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * dist}px,${Math.sin(a) * dist}px) scale(0)`, opacity: 0 }], { duration: 600 + Math.random() * 450, easing: 'cubic-bezier(.15,.8,.3,1)' }).onfinish = () => d.remove();
  }
}
function ring(x: number, y: number) {
  for (let k = 0; k < 2; k++) {
    const d = mk('pgs-ring', `left:${x}px;top:${y}px;width:40px;height:40px;margin:-20px 0 0 -20px`);
    d.animate([{ transform: 'scale(.7)', opacity: 0.85 }, { transform: 'scale(3.4)', opacity: 0 }], { duration: 800, delay: k * 150, easing: 'ease-out', fill: 'backwards' }).onfinish = () => d.remove();
  }
}
function confetti(x: number, y: number, n: number) {
  const C = ['#6a5cff', '#ff5fa2', '#ffb020', '#27c97a', '#2b9dff'];
  for (let k = 0; k < n; k++) {
    const d = mk('pgs-cf', `left:${x}px;top:${y}px;background:${C[k % 5]}`);
    const a = Math.random() * 6.283, v = 70 + Math.random() * 120;
    d.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * v}px,${Math.sin(a) * v - 40}px) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${Math.cos(a) * v * 1.2}px,${Math.sin(a) * v + 120}px) rotate(${Math.random() * 900}deg)`, opacity: 0 }], { duration: 1100 + Math.random() * 700, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = () => d.remove();
  }
}
function thumbPop(el: Element) {
  const t = center(el), d = document.createElement('div'); d.className = 'pgs-tb';
  d.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'; d.style.left = t.x + 'px'; d.style.top = t.y + 'px'; document.body.append(d);
  d.animate([{ transform: 'translateY(0) scale(0) rotate(-20deg)', opacity: 0 }, { transform: 'translateY(-44px) scale(1.15) rotate(8deg)', opacity: 1, offset: 0.35 }, { transform: 'translateY(-52px) scale(1) rotate(0)', opacity: 1, offset: 0.75 }, { transform: 'translateY(-78px) scale(.7)', opacity: 0 }],
    { duration: 1300, easing: 'ease-out' }).onfinish = () => d.remove();
}

function makeFx(get: () => { rc: HTMLElement | null; hint: HTMLElement | null; toast: HTMLElement | null; flash: HTMLElement | null; root: HTMLElement | null }) {
  const fx = {
    celebrate(el: HTMLElement | null, h: number, landed?: () => void) {
      if (!el) return;
      const t = center(el);
      sparks(t.x, t.y, h, 18); confetti(t.x, t.y, 26); ring(t.x, t.y); pop(660, 990); buzz([10, 36, 20]); thumbPop(el);
      el.animate([{ transform: 'scale(1)' }, { transform: 'scale(.78)', offset: 0.2 }, { transform: 'scale(1.28)', offset: 0.5 }, { transform: 'scale(.94)', offset: 0.75 }, { transform: 'scale(1)' }], { duration: 620, easing: 'ease-out' });
      landed?.();
    },
    landRing(ava: HTMLElement | null) {
      if (!ava) return;
      const g = document.createElement('i'); g.className = 'pgs-pgr'; ava.append(g);
      setTimeout(() => g.remove(), 700);
    },
    foldCard() {
      const rc = get().rc; if (!rc) return;
      rc.animate([{ transform: 'scale(1) rotate(0)', opacity: 1 }, { transform: 'scale(.3) rotate(-30deg)', opacity: 0 }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
      setTimeout(() => {
        rc.getAnimations().forEach((a) => a.cancel());
        rc.animate([{ transform: 'scale(.2) rotate(40deg)', opacity: 0 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 650, easing: 'cubic-bezier(.3,1.5,.5,1)' });
      }, 900);
    },
    // tap: card paper plane ban ke udta hai
    sendTo(target: HTMLElement | null, h: number, landed?: () => void) {
      const rc = get().rc; if (!rc || !target) return;
      buzz(16); whoosh();
      const from: Pt = center(rc), t = center(target);
      fx.foldCard();
      const f = document.createElement('div'); f.className = 'pgs-pf'; f.style.opacity = '0';
      f.innerHTML = '<svg viewBox="0 0 24 24"><path d="M22 2l-7 20-4-9-9-4z" fill="url(#pgs-pg)" stroke="#fff" stroke-width="1.2"/><path d="M22 2L11 13" stroke="#fff" stroke-width="1.4"/></svg>';
      document.body.append(f);
      const cx = (from.x + t.x) / 2 + (t.x > from.x ? -70 : 70), cy = Math.min(from.y, t.y) - 90;
      const D = 1000, S = performance.now() + 230; let lastT = 0;
      const tick = (now: number) => {
        if (now < S) { requestAnimationFrame(tick); return; }
        f.style.opacity = '1';
        const u = Math.min(1, (now - S) / D), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        const x = bez(from.x, cx, t.x, e), y = bez(from.y, cy, t.y, e);
        const ang = Math.atan2(dbez(from.y, cy, t.y, e), dbez(from.x, cx, t.x, e)) * 57.2958 + 45;
        const sc = 0.25 + 1.05 * Math.sin(Math.min(1, e * 1.25) * Math.PI * 0.5) - 0.45 * e * e;
        f.style.transform = `translate(${x - 22}px,${y - 22}px) rotate(${ang}deg) scale(${sc})`;
        if (now - lastT > 24) {
          lastT = now; const z = 6 + 6 * (1 - e);
          const d = mk('pgs-td', `left:${x - z / 2}px;top:${y - z / 2}px;width:${z}px;height:${z}px;background:hsl(${(h + e * 160) % 360} 90% 62%)`);
          setTimeout(() => d.remove(), 720);
        }
        if (u < 1) { requestAnimationFrame(tick); return; }
        f.remove(); fx.celebrate(target, h, landed);
      };
      requestAnimationFrame(tick);
    },
    addStoryFly(btn: HTMLElement | null) {
      const rc = get().rc; if (!rc || !btn) return;
      const icon = btn.querySelector('.pgs-ai'); if (!icon) return;
      buzz(18);
      const from = rc.getBoundingClientRect(), t = center(icon);
      const f = document.createElement('div'); f.className = 'pgs-rc pgs-rcf';
      f.style.cssText = `opacity:1;margin:0;left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;background-image:${rc.style.backgroundImage || ''}`;
      f.innerHTML = rc.innerHTML; document.body.append(f);
      const dx = t.x - (from.left + from.width / 2), dy = t.y - (from.top + from.height / 2);
      rc.animate([{ transform: 'scale(1)' }, { transform: 'scale(.9) translateY(8px)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 450, easing: 'cubic-bezier(.3,1.6,.5,1)' });
      whoosh();
      f.animate([
        { transform: 'translate(0,0) scale(1) rotate(0)', borderRadius: '18px', opacity: 1 },
        { transform: `translate(${dx * 0.4}px,${dy * 0.5 - 30}px) scale(.62) rotate(-12deg)`, borderRadius: '30px', opacity: 1, offset: 0.5 },
        { transform: `translate(${dx}px,${dy}px) scale(${50 / from.width}) rotate(0)`, borderRadius: '60px', opacity: 1 },
      ], { duration: 800, easing: 'cubic-bezier(.5,0,.25,1)', fill: 'forwards' }).onfinish = () => f.remove();
    },
    storyBurst(btn: HTMLElement | null) {
      const icon = btn?.querySelector('.pgs-ai'); if (!icon) return;
      const t = center(icon);
      for (let k = 0; k < 3; k++) setTimeout(() => sparks(t.x + (k - 1) * 22, t.y - k * 8, [320, 30, 200][k], 26), k * 130);
      ring(t.x, t.y); confetti(t.x, t.y, 40);
      const C = ['#6a5cff', '#ff5fa2', '#ffb020', '#27c97a', '#2b9dff', '#fff'];
      for (let k = 0; k < 54; k++) {
        const x = Math.random() * innerWidth;
        const d = mk('pgs-cf', `left:${x}px;top:-20px;background:${C[k % 6]}`);
        d.animate([{ transform: 'translate(0,0) rotate(0)' }, { transform: `translate(${(Math.random() - 0.5) * 120}px,${innerHeight + 40}px) rotate(${Math.random() * 1080}deg)` }],
          { duration: 1800 + Math.random() * 1400, delay: Math.random() * 500, easing: 'cubic-bezier(.3,.2,.6,1)', fill: 'backwards' }).onfinish = () => d.remove();
      }
      get().flash?.animate([{ opacity: 0.6 }, { opacity: 0 }], { duration: 500 });
      [523, 659, 784, 1047].forEach((fr, i) => setTimeout(() => pop(fr, fr * 1.5), i * 90));
      buzz([20, 40, 20, 40, 70]);
      const ts = get().toast; if (ts) { ts.classList.add('show'); setTimeout(() => ts.classList.remove('show'), 2600); }
    },
    // open: reel card ban jata hai, users share button se nikalte hain
    open(bc: Pt) {
      const { rc, root } = get(); if (!rc || !root) return;
      ring(bc.x, bc.y); buzz(14);
      const fr = rc.getBoundingClientRect();
      const dx = bc.x - (fr.left + fr.width / 2), dy = bc.y - (fr.top + fr.height / 2);
      rc.style.opacity = '1';
      rc.animate([
        { transform: `translate(${dx}px,${dy}px) scale(.15) rotate(-40deg)`, opacity: 0 },
        { transform: 'translate(0,-24px) scale(1.12) rotate(6deg)', opacity: 1, offset: 0.65 },
        { transform: 'translate(0,0) scale(1) rotate(0)', opacity: 1 },
      ], { duration: 750, easing: 'cubic-bezier(.3,.9,.3,1)', fill: 'backwards' });
      sparks(bc.x, bc.y, 280, 12);
      setTimeout(() => {
        const items = [...root.querySelectorAll('.pgs-grid .pgs-u .pgs-ava, .pgs-ap .pgs-ai')] as HTMLElement[];
        items.forEach((el, i) => {
          const c = center(el);
          el.animate([
            { transform: `translate(${bc.x - c.x}px,${bc.y - c.y}px) scale(.2)`, opacity: 0 },
            { transform: 'translate(0,0) scale(1.12)', opacity: 1, offset: 0.7 },
            { transform: 'translate(0,0) scale(1)', opacity: 1 },
          ], { duration: 700, delay: Math.min(i * 55, 500), easing: 'cubic-bezier(.3,.9,.3,1)', fill: 'backwards' });
        });
      }, 230);
    },
    nudge() {
      const { rc, hint, root } = get(); if (!rc || !root) return;
      hint?.classList.add('on');
      const first = root.querySelector('.pgs-grid .pgs-u:not(.sent) .pgs-ava') as HTMLElement | null; if (!first) return;
      const c = center(first), r = rc.getBoundingClientRect(), h0 = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      const dx = (c.x - h0.x) * 0.5, dy = (c.y - h0.y) * 0.5;
      rc.animate([{ transform: 'none' }, { transform: `translate(${dx}px,${dy}px) scale(1.12) rotate(7deg)`, offset: 0.5 }, { transform: 'none' }], { duration: 1300, easing: 'ease-in-out' });
      first.classList.add('mag'); setTimeout(() => first.classList.remove('mag'), 700);
    },
    // drag & drop: card pakdo, dost ki DP magnet ki tarah kheenchti hai
    bindDrag(onDrop: (el: HTMLElement) => void) {
      const { rc, root, hint } = get(); if (!rc || !root) return () => {};
      let busy = false, lastTd = 0;
      let drag: null | { id: number; hx: number; hy: number; sx: number; sy: number; vx: number; lx: number; tgt: null | { el: HTMLElement; x: number; y: number }; list: { el: HTMLElement; x: number; y: number }[] } = null;
      const home = () => { const sv = rc.style.transform; rc.style.transform = ''; const r = rc.getBoundingClientRect(); rc.style.transform = sv; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
      const targets = () => {
        const out: { el: HTMLElement; x: number; y: number }[] = [];
        root.querySelectorAll('.pgs-grid .pgs-u:not(.sent) .pgs-ava, .pgs-ap:not(.done) .pgs-ai').forEach((n) => {
          const el = n as HTMLElement; const box = (el.closest('.pgs-grid, .pgs-ar') as HTMLElement).getBoundingClientRect(), c = center(el);
          if (c.x > box.left + 6 && c.x < box.right - 6 && c.y > box.top + 6 && c.y < box.bottom - 6) out.push({ el, x: c.x, y: c.y });
        });
        return out;
      };
      const down = (e: PointerEvent) => {
        if (!root.classList.contains('pgs-open') || busy) return;
        rc.setPointerCapture(e.pointerId); rc.getAnimations().forEach((a) => a.cancel());
        const h0 = home(); drag = { id: e.pointerId, hx: h0.x, hy: h0.y, sx: e.clientX, sy: e.clientY, vx: 0, lx: e.clientX, tgt: null, list: targets() };
        rc.classList.add('drag'); hint?.classList.remove('on'); buzz(8);
        rc.style.transform = 'scale(1.18)';
      };
      const move = (e: PointerEvent) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy, px = drag.hx + dx, py = drag.hy + dy;
        let best: typeof drag.tgt = null, bd = 56;
        drag.list.forEach((t) => { const d = Math.hypot(t.x - px, t.y - py); if (d < bd) { bd = d; best = t; } });
        if (best !== drag.tgt) { drag.tgt?.el.classList.remove('mag'); if (best) { (best as { el: HTMLElement }).el.classList.add('mag'); buzz(9); } drag.tgt = best; }
        let ox = dx, oy = dy;
        if (best) { const b = best as { x: number; y: number }; const m = 0.4; ox = dx * (1 - m) + (b.x - drag.hx) * m; oy = dy * (1 - m) + (b.y - drag.hy) * m; }
        drag.vx = drag.vx * 0.7 + (e.clientX - drag.lx) * 0.3; drag.lx = e.clientX;
        const rot = Math.max(-26, Math.min(26, drag.vx * 1.7));
        rc.style.transform = `translate(${ox}px,${oy}px) scale(${best ? 0.95 : 1.18}) rotate(${rot}deg)`;
        const now = performance.now();
        if (now - lastTd > 30) {
          lastTd = now; const z = 7;
          const d = mk('pgs-td', `left:${px - z / 2}px;top:${py - z / 2}px;width:${z}px;height:${z}px;background:hsl(${(280 + dx * 0.4) % 360} 90% 65%)`); setTimeout(() => d.remove(), 720);
        }
      };
      const end = (e: PointerEvent) => {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag; drag = null; rc.classList.remove('drag'); d.tgt?.el.classList.remove('mag');
        const cur = rc.style.transform;
        if (!d.tgt) {
          busy = true;
          rc.animate([{ transform: cur }, { transform: 'translate(0,0) scale(1) rotate(0)' }], { duration: 650, easing: 'cubic-bezier(.3,1.7,.5,1)' }).onfinish = () => { rc.style.transform = ''; busy = false; };
          return;
        }
        busy = true; whoosh(); buzz(16);
        const el = d.tgt.el, t = center(el), tx = t.x - d.hx, ty = t.y - d.hy, h = Number(el.dataset.h || 280);
        const tr = setInterval(() => { const r = rc.getBoundingClientRect(); sparks(r.left + r.width / 2, r.top + r.height / 2, h, 2); }, 40);
        rc.animate([{ transform: cur, opacity: 1 }, { transform: `translate(${tx}px,${ty}px) scale(.18) rotate(300deg)`, opacity: 0.9 }], { duration: 520, easing: 'cubic-bezier(.55,0,.9,.4)', fill: 'forwards' }).onfinish = () => {
          clearInterval(tr);
          rc.getAnimations().forEach((a) => a.cancel()); rc.style.transform = '';
          rc.animate([{ transform: 'scale(.2) rotate(40deg)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 700, delay: 200, easing: 'cubic-bezier(.3,1.5,.5,1)', fill: 'backwards' }).onfinish = () => { busy = false; };
          onDrop(el);
        };
      };
      rc.addEventListener('pointerdown', down); rc.addEventListener('pointermove', move);
      rc.addEventListener('pointerup', end); rc.addEventListener('pointercancel', end);
      return () => { rc.removeEventListener('pointerdown', down); rc.removeEventListener('pointermove', move); rc.removeEventListener('pointerup', end); rc.removeEventListener('pointercancel', end); };
    },
  };
  return fx;
}

// Share button kahan dabaya — wahi se circle khulta hai (HTML jaisa)
let lastTap: Pt | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { lastTap = { x: e.clientX, y: e.clientY }; }, true);
}

const SHARE_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap');
.pgs-root{position:fixed;inset:0;z-index:120;font-family:"Plus Jakarta Sans",system-ui,sans-serif;color:#14172b;--text:#14172b;--muted:#7b8099;--line:#e8eaf5;--tint:#f4f5fb;--g1:#6a5cff;--g2:#ff5fa2}
.dark .pgs-root{color:#f2f4ff;--text:#f2f4ff;--muted:#9aa0bd;--line:#262a3d;--tint:#1d2030}
.dark .pgs-sheet{background:#0f111a;box-shadow:0 -24px 60px -24px rgba(0,0,0,.8)}
.dark .pgs-grab{background:#34384d}
.dark .pgs-ava{box-shadow:0 0 0 2.5px #0f111a,0 0 0 4.5px hsl(var(--h) 60% 42%)}
.dark .pgs-ck{box-shadow:0 0 0 2.5px #0f111a}
.dark .pgs-ai.st{background:linear-gradient(135deg,#231f45,#3a1f33)!important;border-color:#6a5cff}
.dark .pgs-ap.done .pgs-ai.st{background:#0f111a!important}
.dark .pgs-hint{background:rgba(29,32,48,.95)}
.pgs-root button{font-family:inherit;color:inherit;border:0;background:transparent;cursor:pointer;-webkit-tap-highlight-color:transparent}
.pgs-scrim{position:absolute;inset:0;clip-path:circle(0px at var(--x,85%) var(--y,60%));background:linear-gradient(160deg,rgba(80,60,230,.62),rgba(255,95,162,.5));backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:clip-path .75s cubic-bezier(.55,0,.25,1)}
.pgs-open .pgs-scrim{clip-path:circle(var(--r,150vmax) at var(--x,85%) var(--y,60%))}
.pgs-sheet{position:absolute;left:0;right:0;bottom:0;z-index:30;max-width:560px;margin:0 auto;height:min(70vh,600px);display:flex;flex-direction:column;background:#fff;border-radius:30px 30px 0 0;box-shadow:0 -24px 60px -24px rgba(60,50,160,.5);transform:translateY(106%);transition:transform .6s cubic-bezier(.2,.9,.25,1.03)}
.pgs-open .pgs-sheet{transform:none}
.pgs-grab{width:44px;height:5px;border-radius:3px;background:#dcdff0;margin:9px auto 0;flex:none}
.pgs-hd{flex:none;display:flex;align-items:center;justify-content:space-between;padding:12px 20px 12px;border-bottom:1px solid var(--line)}
.pgs-hd h2{font-size:18px;font-weight:800;letter-spacing:-.01em;color:var(--text)}
.pgs-x{width:36px;height:36px;border-radius:50%;background:var(--tint)!important;display:grid;place-items:center}
.pgs-grid{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:12px 12px 8px;display:grid;grid-template-columns:repeat(4,1fr);gap:14px 4px;align-content:start;scrollbar-width:none}
.pgs-grid::-webkit-scrollbar{display:none}
.pgs-none{grid-column:1/-1;text-align:center;color:var(--muted);font-weight:600;font-size:14px;padding:26px 0}
.pgs-u{display:flex;flex-direction:column;align-items:center;gap:6px;padding:4px 2px;text-align:center;min-width:0;animation:pgsflt 3.4s ease-in-out infinite;animation-delay:calc(var(--i,0) * -.7s)}
@keyframes pgsflt{50%{transform:translateY(-4px)}}
.pgs-ava{position:relative;width:62px;height:62px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:23px;color:#fff;background:linear-gradient(140deg,hsl(var(--h) 85% 62%),hsl(calc(var(--h) + 40) 80% 50%));box-shadow:0 0 0 2.5px #fff,0 0 0 4.5px hsl(var(--h) 85% 84%);transition:transform .2s}
.pgs-ava img{position:absolute;inset:0;width:100%;height:100%;max-width:none;border-radius:50%;object-fit:cover;display:block}
.pgs-u:active .pgs-ava{transform:scale(.92)}
.pgs-ck{position:absolute;right:-4px;bottom:-4px;width:24px;height:24px;border-radius:50%;background:#27c97a;color:#fff;display:grid;place-items:center;box-shadow:0 0 0 2.5px #fff;transform:scale(0)}
.pgs-ck svg{width:13px;height:13px;stroke:#fff!important;fill:none!important}
.pgs-u.sent .pgs-ck,.pgs-ap.sent .pgs-ck{transform:none;animation:pgspp .6s cubic-bezier(.34,1.9,.5,1)}
@keyframes pgspp{from{transform:scale(0)}}
.pgs-u b{font-size:12.5px;font-weight:800;line-height:1.2;overflow-wrap:anywhere;max-width:100%;color:var(--text)}
.pgs-u small{font-size:11px;font-weight:600;color:var(--muted);line-height:1.2;overflow-wrap:anywhere;max-width:100%}
.pgs-u.sent small{color:#17a864}
.pgs-apps{flex:none;border-top:1px solid var(--line);padding:10px 0 max(10px,env(safe-area-inset-bottom))}
.pgs-lab{font-size:12px;font-weight:800;letter-spacing:.09em;color:var(--muted);padding:0 20px 8px}
.pgs-ar{display:flex;gap:6px;overflow-x:auto;padding:0 14px;scrollbar-width:none}.pgs-ar::-webkit-scrollbar{display:none}
.pgs-ap{flex:none;width:76px;display:flex;flex-direction:column;align-items:center;gap:6px;padding:2px 0;font-size:11.5px;font-weight:700;text-align:center;line-height:1.2;color:var(--text)!important}
.pgs-ai{position:relative;width:50px;height:50px;border-radius:16px;display:grid;place-items:center;color:#fff;box-shadow:0 10px 16px -10px rgba(0,0,0,.5);transition:transform .2s}
.pgs-ap:active .pgs-ai{transform:scale(.9)}
.pgs-ai>svg{width:28px;height:28px}
.pgs-ai .pgs-dash{width:auto;height:auto;background:none;animation:none;position:absolute;inset:4px;border-radius:14px;border:2px dashed rgba(255,255,255,.9)}
.pgs-ai .pgs-ck{right:-6px;bottom:-6px}
.pgs-ai.st{background:linear-gradient(135deg,#f0edff,#ffeaf4)!important;box-shadow:none;border-radius:50%;border:2px dashed #b4aaff;color:var(--g1)}
.pgs-ai.st>svg{stroke:currentColor;fill:none;stroke-width:2.6;width:24px;height:24px}
.pgs-ai.st .rg{position:absolute;inset:-5px;border-radius:50%;opacity:0;background:conic-gradient(#f9a03c,#e1306c,#8a3ab9,#2b9dff,#f9a03c);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 4px),#000 0);mask:radial-gradient(farthest-side,transparent calc(100% - 4px),#000 0)}
.pgs-ap.done .pgs-ai.st{border-color:transparent;background:#fff!important;color:#17a864;box-shadow:0 10px 18px -8px rgba(225,48,108,.6);animation:pgspp .7s cubic-bezier(.34,1.9,.5,1)}
.pgs-ap.done .pgs-ai.st .rg{opacity:1;animation:pgsrot 2.4s linear infinite}
@keyframes pgsrot{to{transform:rotate(360deg)}}
.pgs-pf{position:fixed;z-index:255;left:0;top:0;width:44px;height:44px;pointer-events:none;filter:drop-shadow(0 8px 10px rgba(106,92,255,.55))}
.pgs-pf svg{width:44px;height:44px}
.pgs-td{position:fixed;z-index:252;pointer-events:none;border-radius:50%;animation:pgstdf .7s ease-out forwards}
@keyframes pgstdf{to{transform:scale(0);opacity:0}}
@property --pgsp{syntax:"<angle>";initial-value:0deg;inherits:false}
.pgs-pgr{position:absolute;inset:-7px;border-radius:50%;pointer-events:none;background:conic-gradient(#ff5fa2 var(--pgsp),transparent 0);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 4px),#000 0);mask:radial-gradient(farthest-side,transparent calc(100% - 4px),#000 0);animation:pgsfillr .75s ease-out forwards}
@keyframes pgsfillr{from{--pgsp:0deg;opacity:1}85%{--pgsp:360deg;opacity:1}to{--pgsp:360deg;opacity:0}}
.pgs-cf{position:fixed;z-index:258;pointer-events:none;width:8px;height:14px;border-radius:2px}
.pgs-flash{position:fixed;inset:0;z-index:35;background:#fff;opacity:0;pointer-events:none}
.pgs-toast{position:fixed;top:max(18px,env(safe-area-inset-top));left:50%;z-index:80;display:flex;align-items:center;gap:10px;padding:12px 18px 12px 14px;border-radius:18px;background:#14172b;color:#fff;font-weight:700;font-size:14px;box-shadow:0 18px 34px -14px rgba(20,23,43,.7);transform:translate(-50%,-110px);transition:transform .55s cubic-bezier(.34,1.5,.5,1);white-space:nowrap}
.pgs-toast.show{transform:translate(-50%,0)}
.pgs-toast i{width:26px;height:26px;border-radius:50%;background:#27c97a;display:grid;place-items:center}
.pgs-toast svg{width:15px;height:15px;stroke:#fff}
.pgs-rc{position:fixed;z-index:40;left:50%;top:max(40px,calc(env(safe-area-inset-top) + 24px));width:86px;height:152px;margin-left:-43px;border-radius:18px;pointer-events:none;opacity:0;background:linear-gradient(165deg,#6a5cff,#c24bd8 40%,#ff5fa2 70%,#ffb46b);background-size:cover;background-position:center;box-shadow:0 0 0 3px #fff,0 22px 40px -14px rgba(0,0,0,.6);display:grid;place-items:center;color:#fff}
.pgs-rcf{z-index:250}
.pgs-rc svg{width:30px;height:30px;fill:#fff;opacity:.95}
.pgs-spark{position:fixed;z-index:250;pointer-events:none;border-radius:50%}
.pgs-ring{position:fixed;z-index:249;pointer-events:none;border-radius:50%;border:3px solid #ff5fa2}
.pgs-open .pgs-rc{pointer-events:auto;touch-action:none;cursor:grab}
.pgs-rc::after{content:"";position:absolute;inset:-5px;border-radius:23px;border:2px solid rgba(255,255,255,.9);opacity:0;pointer-events:none}
.pgs-open .pgs-rc:not(.drag)::after{animation:pgsrp 1.9s ease-out infinite}
@keyframes pgsrp{from{transform:scale(1);opacity:.85}to{transform:scale(1.4,1.25);opacity:0}}
.pgs-rc.drag{cursor:grabbing;box-shadow:0 0 0 3px #fff,0 36px 50px -14px rgba(0,0,0,.65)}
.pgs-hint{position:fixed;z-index:41;left:50%;top:max(200px,calc(env(safe-area-inset-top) + 184px));transform:translate(-50%,6px);padding:6px 14px;border-radius:999px;background:rgba(255,255,255,.95);color:var(--text);font-weight:800;font-size:12.5px;letter-spacing:.01em;box-shadow:0 10px 20px -10px rgba(0,0,0,.5);opacity:0;pointer-events:none;transition:opacity .4s,transform .4s;white-space:nowrap}
.pgs-open .pgs-hint.on{opacity:1;transform:translate(-50%,0)}
.pgs-ava.mag{transform:scale(1.32)!important;box-shadow:0 0 0 3px #fff,0 0 0 6px hsl(var(--h) 90% 60%),0 0 28px hsl(var(--h) 90% 60%)}
.pgs-ai.mag{transform:scale(1.3)!important;box-shadow:0 0 0 3px #fff,0 0 0 6px #ff5fa2,0 0 28px #ff5fa2}
.pgs-tb{position:fixed;z-index:260;width:24px;height:42px;margin:-21px 0 0 -12px;border-radius:7px;pointer-events:none;display:grid;place-items:center;color:#fff;background:linear-gradient(165deg,#6a5cff,#c24bd8 40%,#ff5fa2 70%,#ffb46b);box-shadow:0 0 0 2px #fff,0 10px 16px -6px rgba(0,0,0,.5)}
.pgs-tb svg{width:11px;height:11px;fill:#fff}
`;

export default InstagramShareSheet;
