import React, { useState, useEffect, useMemo } from 'react';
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
  useEffect(() => {
    if (!open) { setShown(false); return; }
    const t = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(t);
  }, [open]);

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

  // ---- Naya design: animation helpers (sirf dikhawat, logic same) ----
  const fxPlane = (el: HTMLElement | null) => {
    if (!el || typeof document === 'undefined') return;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
    const sx = window.innerWidth / 2, sy = window.innerHeight - 40;
    const pf = document.createElement('div');
    pf.className = 'pgs-pf';
    pf.innerHTML = '<svg viewBox="0 0 24 24"><defs><linearGradient id="pgsg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6a5cff"/><stop offset="1" stop-color="#ff5fa2"/></linearGradient></defs><path fill="url(#pgsg)" d="M2 11.5 21 3l-6.5 18-3.2-7.3L2 11.5Z"/></svg>';
    document.body.appendChild(pf);
    const cx = (sx + tx) / 2, cy = Math.min(sy, ty) - 140;
    const t0 = performance.now(), D = 620;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / D), u = 1 - k;
      const x = u * u * sx + 2 * u * k * cx + k * k * tx;
      const y = u * u * sy + 2 * u * k * cy + k * k * ty;
      pf.style.transform = `translate(${x - 22}px,${y - 22}px) rotate(${-20 + k * 40}deg) scale(${1 - k * 0.5})`;
      if (k < 1) requestAnimationFrame(step);
      else {
        pf.remove();
        const ring = document.createElement('span');
        ring.className = 'pgs-pgr';
        const host = el.querySelector('.pgs-ava, .pgs-ai') as HTMLElement | null;
        if (host) { host.appendChild(ring); setTimeout(() => ring.remove(), 800); }
        try { navigator.vibrate?.(15); } catch { /* ignore */ }
      }
    };
    requestAnimationFrame(step);
  };

  const fxConfetti = (el: HTMLElement | null) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cols = ['#6a5cff', '#ff5fa2', '#ffb46b', '#27c97a', '#37e0ff', '#ffe06b'];
    for (let i = 0; i < 26; i++) {
      const c = document.createElement('div');
      c.className = 'pgs-cf';
      c.style.background = cols[i % cols.length];
      c.style.left = `${r.left + r.width / 2}px`;
      c.style.top = `${r.top + r.height / 2}px`;
      document.body.appendChild(c);
      const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 120;
      c.animate(
        [
          { transform: 'translate(0,0) rotate(0)', opacity: 1 },
          { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d - 60}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
        ],
        { duration: 900 + Math.random() * 400, easing: 'cubic-bezier(.2,.8,.3,1)' },
      ).onfinish = () => c.remove();
    }
  };

  const hueOf = (s?: string | null) => {
    let h = 0;
    for (const ch of s || 'u') h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  };

  const handleAddStory = async (el: HTMLElement | null) => {
    if (storyBusy || storyAdded || !contentId) return;
    if (!user) { toast.error('Login zaroori hai'); return; }
    setStoryBusy(true);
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
      fxConfetti(el);
      toast.success('Story par lag gaya ✨ 24 ghante tak dikhega');
    } catch (err) {
      console.error('story share failed', err);
      toast.error('Story par nahi laga, dobara try karein');
    } finally {
      setStoryBusy(false);
    }
  };

  const sendFriend = (f: Profile, el: HTMLElement | null) => {
    if (!user || sentMap[f.user_id]) return;
    fxPlane(el);
    handleSendDM(f);
  };

  const runChannel = (item: { action: () => void }, el: HTMLElement | null) => {
    fxPlane(el);
    item.action();
  };

  return (
    <div className={`pgs-root${shown ? ' pgs-open' : ''}`}>
      <style>{SHARE_CSS}</style>
      <div className="pgs-scrim" onClick={onClose} />
      <div className="pgs-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="pgs-grab" />
        <div className="pgs-hd">
          <h2>Share to</h2>
          <button type="button" className="pgs-x" onClick={onClose} aria-label="Close">
            <X className="w-[18px] h-[18px]" strokeWidth={2.4} />
          </button>
        </div>

        {/* Search — purana wala hi */}
        <div className="px-4 pt-3 pb-1">
          <div className="relative flex items-center bg-muted/70 rounded-xl px-3 py-2 border border-border/50">
            <GlassSearch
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
            displayedFriends.map((f) => {
              const isSent = sentMap[f.user_id];
              return (
                <button
                  type="button"
                  key={f.user_id}
                  className={`pgs-u${isSent ? ' sent' : ''}`}
                  onClick={(e) => sendFriend(f, e.currentTarget)}
                  disabled={isSent}
                >
                  <span className="pgs-ava" style={{ ['--h' as string]: hueOf(f.username) } as React.CSSProperties}>
                    {f.avatar_url ? (
                      <img src={f.avatar_url} alt={f.username} />
                    ) : (
                      f.username?.[0]?.toUpperCase() || 'U'
                    )}
                    <span className="pgs-ck"><Check strokeWidth={3.2} /></span>
                  </span>
                  <b>{f.username}</b>
                  <small>{isSent ? 'Sent' : f.full_name || `@${f.username}`}</small>
                </button>
              );
            })
          )}
        </div>

        <div className="pgs-apps">
          <div className="pgs-lab">SHARE TO</div>
          <div className="pgs-ar">
            {contentId && (
              <button
                type="button"
                className={`pgs-ap${storyAdded ? ' done' : ''}`}
                disabled={storyBusy || storyAdded}
                onClick={(e) => handleAddStory(e.currentTarget)}
              >
                <span className="pgs-ai st">
                  <span className="rg" />
                  {storyBusy ? <Loader2 className="animate-spin" /> : storyAdded ? <Check /> : <Plus />}
                </span>
                {storyAdded ? 'Story par lag gaya' : 'Add to your story'}
              </button>
            )}
            {socialChannels.map((item) => (
              <button
                type="button"
                key={item.name}
                className="pgs-ap"
                onClick={(e) => runChannel(item, e.currentTarget)}
              >
                <span className="pgs-ai" style={{ background: item.color }}>
                  {item.isStatus ? (
                    statusBusy ? (
                      <Loader2 className="animate-spin text-white" />
                    ) : (
                      <>
                        <span className="dash" />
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

const SHARE_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap');
.pgs-root{position:fixed;inset:0;z-index:120;font-family:"Plus Jakarta Sans",system-ui,sans-serif;color:#14172b}
.pgs-root button{font-family:inherit;color:inherit;border:0;background:transparent;cursor:pointer;-webkit-tap-highlight-color:transparent}
.pgs-scrim{position:absolute;inset:0;clip-path:circle(0px at 85% 60%);background:linear-gradient(160deg,rgba(80,60,230,.62),rgba(255,95,162,.5));backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:clip-path .75s cubic-bezier(.55,0,.25,1)}
.pgs-open .pgs-scrim{clip-path:circle(150vmax at 85% 60%)}
.pgs-sheet{position:absolute;left:0;right:0;bottom:0;max-width:560px;margin:0 auto;height:min(72vh,620px);display:flex;flex-direction:column;background:#fff;border-radius:30px 30px 0 0;box-shadow:0 -24px 60px -24px rgba(60,50,160,.5);transform:translateY(106%);transition:transform .6s cubic-bezier(.2,.9,.25,1.03)}
.pgs-open .pgs-sheet{transform:none}
.pgs-grab{width:44px;height:5px;border-radius:3px;background:#dcdff0;margin:9px auto 0;flex:none}
.pgs-hd{flex:none;display:flex;align-items:center;justify-content:space-between;padding:12px 20px;border-bottom:1px solid #e8eaf5}
.pgs-hd h2{font-size:18px;font-weight:800;letter-spacing:-.01em}
.pgs-x{width:36px;height:36px;border-radius:50%;background:#f4f5fb!important;display:grid;place-items:center}
.pgs-grid{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:12px 12px 8px;display:grid;grid-template-columns:repeat(4,1fr);gap:14px 4px;align-content:start;scrollbar-width:none}
.pgs-grid::-webkit-scrollbar{display:none}
.pgs-none{grid-column:1/-1;text-align:center;color:#7b8099;font-weight:600;font-size:14px;padding:26px 8px}
.pgs-u{display:flex;flex-direction:column;align-items:center;gap:6px;padding:4px 2px;text-align:center;min-width:0}
.pgs-ava{position:relative;width:62px;height:62px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:23px;color:#fff;background:linear-gradient(140deg,hsl(var(--h) 85% 62%),hsl(calc(var(--h) + 40) 80% 50%));box-shadow:0 0 0 2.5px #fff,0 0 0 4.5px hsl(var(--h) 85% 84%);transition:transform .2s}
.pgs-ava img{width:100%;height:100%;border-radius:50%;object-fit:cover}
.pgs-u:active .pgs-ava{transform:scale(.92)}
.pgs-ck{position:absolute;right:-4px;bottom:-4px;width:24px;height:24px;border-radius:50%;background:#27c97a;color:#fff;display:grid;place-items:center;box-shadow:0 0 0 2.5px #fff;transform:scale(0)}
.pgs-ck svg{width:13px;height:13px}
.pgs-u.sent .pgs-ck{transform:none;animation:pgspp .6s cubic-bezier(.34,1.9,.5,1)}
.pgs-u b{font-size:12.5px;font-weight:800;line-height:1.2;overflow-wrap:anywhere;max-width:100%}
.pgs-u small{font-size:11px;font-weight:600;color:#7b8099;line-height:1.2;overflow-wrap:anywhere;max-width:100%}
.pgs-u.sent small{color:#17a864}
.pgs-apps{flex:none;border-top:1px solid #e8eaf5;padding:10px 0 max(10px,env(safe-area-inset-bottom))}
.pgs-lab{font-size:12px;font-weight:800;letter-spacing:.09em;color:#7b8099;padding:0 20px 8px}
.pgs-ar{display:flex;gap:6px;overflow-x:auto;padding:0 14px;scrollbar-width:none}.pgs-ar::-webkit-scrollbar{display:none}
.pgs-ap{flex:none;width:76px;display:flex;flex-direction:column;align-items:center;gap:6px;padding:6px 0 2px;font-size:11.5px;font-weight:700;text-align:center;line-height:1.2}
.pgs-ai{position:relative;width:50px;height:50px;border-radius:16px;display:grid;place-items:center;color:#fff;box-shadow:0 10px 16px -10px rgba(0,0,0,.5);transition:transform .2s}
.pgs-ap:active .pgs-ai{transform:scale(.9)}
.pgs-ai svg{width:26px;height:26px}
.pgs-ai .dash{position:absolute;inset:4px;border-radius:14px;border:2px dashed rgba(255,255,255,.9)}
.pgs-ai.st{background:linear-gradient(135deg,#f0edff,#ffeaf4)!important;box-shadow:none;border-radius:50%;border:2px dashed #b4aaff;color:#6a5cff}
.pgs-ai.st .rg{position:absolute;inset:-5px;border-radius:50%;opacity:0;background:conic-gradient(#f9a03c,#e1306c,#8a3ab9,#2b9dff,#f9a03c);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 4px),#000 0);mask:radial-gradient(farthest-side,transparent calc(100% - 4px),#000 0)}
.pgs-ap.done .pgs-ai.st{border-color:transparent;background:#fff!important;color:#17a864;animation:pgspp .7s cubic-bezier(.34,1.9,.5,1)}
.pgs-ap.done .pgs-ai.st .rg{opacity:1;animation:pgsrot 2.4s linear infinite}
.pgs-pf{position:fixed;z-index:200;left:0;top:0;width:44px;height:44px;pointer-events:none;filter:drop-shadow(0 8px 10px rgba(106,92,255,.55))}
.pgs-pf svg{width:44px;height:44px}
@property --pgsp{syntax:"<angle>";initial-value:0deg;inherits:false}
.pgs-pgr{position:absolute;inset:-7px;border-radius:50%;pointer-events:none;background:conic-gradient(#ff5fa2 var(--pgsp),transparent 0);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 4px),#000 0);mask:radial-gradient(farthest-side,transparent calc(100% - 4px),#000 0);animation:pgsfill .75s ease-out forwards}
.pgs-cf{position:fixed;z-index:200;pointer-events:none;width:8px;height:14px;border-radius:2px}
@keyframes pgsfill{from{--pgsp:0deg;opacity:1}85%{--pgsp:360deg;opacity:1}to{--pgsp:360deg;opacity:0}}
@keyframes pgspp{from{transform:scale(0)}}
@keyframes pgsrot{to{transform:rotate(360deg)}}
`;

export default InstagramShareSheet;
