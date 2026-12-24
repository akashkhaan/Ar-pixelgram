import ChatWallpaperModal from '@/components/chat/ChatWallpaperModal';
import { decryptRow, lockMediaFile, withMediaKey } from '@/services/e2ee';
import PhotoViewer from '@/components/common/PhotoViewer';
import StoryRing from '@/components/common/StoryRing';
import { ChatMediaRenderer, isMediaMessage } from '@/components/chat/ChatMediaRenderer';
import { VoiceRecorder } from '@/components/chat/VoiceRecorder';
import { CallMessageCard, isCallEventMessage } from '@/components/chat/CallMessageCard';
import '@/components/chat/chat-design.css';
import { chatBurst, chatPalette } from '@/components/chat/chatEffects';
import { InstagramSharedCard, parseSharedContent } from '@/components/chat/InstagramSharedCard';
import { getDeletedForMe, isUnsentContent, markDeletedForMe, unsentAt } from '@/lib/messageDelete';
import { PendingMediaBubble, createPendingMedia, rememberPosterForUrl, notifySendingProgress, type PendingMedia } from '@/components/chat/PendingMediaBubble';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  Camera,
  Image as ImageIcon,
  Info,
  Mic,
  MoreVertical,
  Phone,
  Search,
  Send,
  UserRound,
  ShieldOff,
  Smile,
  Video,
  X,
} from 'lucide-react';
// चैट पेज — seen status, block/unblock, online status, avatar→profile click, Messenger settings & theme
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useChatBottomPin } from '@/hooks/useChatBottomPin';
import ChatComposerInput from '@/components/chat/ChatComposerInput';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import MessengerDirectSettings from '@/components/chat/MessengerDirectSettings';
import { MESSENGER_THEMES } from '@/components/chat/MessengerGroupSettings';
import MobileLayout from '@/components/layouts/MobileLayout';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { useCall } from '@/contexts/CallContext';
import { supabase } from '@/db/supabase';
import { isPresenceOnline } from '@/services/presence';
import { RESTRICTED_DISPLAY_NAME, isAccountRestricted } from '@/lib/accountStatus';
import { cn } from '@/lib/utils';
import { useStatusBarOverlay } from '@/lib/statusBarOverlay';
import {
  blockUser,
  createNotification,
  getMessages,
  getOnlineStatus,
  getProfile,
  isBlocked,
  markConversationSeen,
  sendMessage,
  setOnlineStatus,
  unblockUser,
  uploadChatMedia,
  uploadChatMediaWithProgress,
  unsendMessage,
  uploadImage,
} from '@/services/api';
import type { Message, Profile } from '@/types/types';
import GlassSearch from '@/components/common/GlassSearch';

const EMOJI_LIST = ['😀', '😂', '❤️', '👍', '🎉', '😍', '🔥', '✨', '😎', '🙏', '💯', '🤔', '😭', '😘', '💪'];

// Khuli hui chat ke messages sirf memory me (phone storage me nahi, E2EE):
// dobara kholne par turant dikhen, khaali screen na aaye.
const chatMemCache = new Map<string, Message[]>();

const ChatPage: React.FC = () => {
  const { receiverId } = useParams<{ receiverId: string }>();
  const { user } = useAuth();
  useStatusBarOverlay(true);
  const navigate = useNavigate();
  const goBack = () => {
    // Ek hi back me pichhli screen (Messages list) par, wahi jagah jahan se aaye the
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === 'number' && idx > 0) navigate(-1);
    else navigate('/messages', { replace: true });
  };
  const { startCall } = useCall();
  const [messages, setMessages] = useState<Message[]>(() => (receiverId && chatMemCache.get(receiverId)) || []);
  // Server se messages aa gaye? Tab tak "Wave to start chatting" mat dikhao.
  const [messagesLoaded, setMessagesLoaded] = useState<boolean>(() => !!(receiverId && chatMemCache.has(receiverId)));
  const [otherProfile, setOtherProfile] = useState<Profile | null>(null);
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blockedByOther, setBlockedByOther] = useState(false);
  const [onlineStatusState, setOnlineStatusState] = useState<{ is_online: boolean; last_seen_at?: string; last_seen?: string | null } | null>(null);
  const [presenceNow, setPresenceNow] = useState(() => Date.now());
  const [otherTyping, setOtherTyping] = useState(false);

  // Messenger Settings & Theme States
  const [showDetails, setShowDetails] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [chatTheme, setChatTheme] = useState<string>(() => {
    return (receiverId && localStorage.getItem(`direct_theme_${receiverId}`)) || 'default';
  });
  const [chatEmoji, setChatEmoji] = useState<string>(() => {
    return (receiverId && localStorage.getItem(`direct_emoji_${receiverId}`)) || '👍';
  });
  const [nickname, setNickname] = useState<string>(() => {
    return (receiverId && localStorage.getItem(`direct_nickname_${receiverId}`)) || '';
  });

  // Suspended/locked account ya maine block kiya ho to Instagram jaisa
  // "Pixelgram User" dikhta hai (username/photo/status chhup jaate hain)
  const restrictedAccount = isAccountRestricted(otherProfile);
  // Jisne mujhe block kiya hai, uska account mere phone me "Pixelgram User" dikhta hai.
  // Maine jisko block kiya, uska naam mere phone me normal dikhta hai (Instagram jaisa).
  const hideIdentity = restrictedAccount || blockedByOther;
  const displayName = hideIdentity ? RESTRICTED_DISPLAY_NAME : nickname || otherProfile?.username;

  // Restricted account ko message nahi bhej sakte — Instagram "Message not sent"
  const blockedForMessaging = blocked || blockedByOther || restrictedAccount;
  const notifyNotSent = () => toast.error('Message not sent · इस account को message नहीं भेजा जा सकता');
  const [wallpaper, setWallpaper] = useState<string | null>(() => {
    return (receiverId && localStorage.getItem(`chat_wallpaper_${receiverId}`)) || null;
  });
  const [showWallpaperModal, setShowWallpaperModal] = useState(false);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [selectedMsgTimeId, setSelectedMsgTimeId] = useState<string | null>(null);
  // Chat photo tap par app ke andar full screen viewer khule (browser tab nahi)
  const [photoViewerSrc, setPhotoViewerSrc] = useState<string | null>(null);

  const renderMessageText = (text: string, isMe: boolean) => {
    const urlPattern = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi;
    const parts = text.split(urlPattern);
    return parts.map((part, i) => {
      if (/^https?:\/\/[^\s]+$/i.test(part) || /^www\.[^\s]+$/i.test(part)) {
        const href = part.startsWith('http') ? part : `https://${part}`;
        return (
          <a
            key={`link-${i}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'underline underline-offset-2 break-all font-semibold transition-opacity hover:opacity-85',
              isMe ? 'text-white underline-white' : 'text-sky-500 dark:text-sky-400'
            )}
          >
            {part}
          </a>
        );
      }
      return <span key={`txt-${i}`}>{part}</span>;
    });
  };

  // Messenger jaisa delete: message dabake rakho → Delete for you / Delete for everyone
  const [deletedForMe, setDeletedForMe] = useState<Record<string, string>>(() => (user ? getDeletedForMe(user.id) : {}));
  useEffect(() => { if (user) setDeletedForMe(getDeletedForMe(user.id)); }, [user?.id]);
  const [actionMsg, setActionMsg] = useState<Message | null>(null);
  const msgPressTimer = useRef<number | null>(null);
  const msgPressStart = useRef<{ x: number; y: number } | null>(null);
  const msgLongPressed = useRef(false);

  const cancelMsgPress = () => {
    if (msgPressTimer.current) { window.clearTimeout(msgPressTimer.current); msgPressTimer.current = null; }
    msgPressStart.current = null;
  };
  const msgPressHandlers = (msg: Message) => {
    if (!msg.id || msg.id.startsWith('temp_')) return {};
    return {
      onPointerDown: (e: React.PointerEvent) => {
        msgLongPressed.current = false;
        msgPressStart.current = { x: e.clientX, y: e.clientY };
        if (msgPressTimer.current) window.clearTimeout(msgPressTimer.current);
        msgPressTimer.current = window.setTimeout(() => {
          msgLongPressed.current = true;
          try { navigator.vibrate?.(25); } catch {}
          setActionMsg(msg);
        }, 420);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = msgPressStart.current;
        if (s && (Math.abs(e.clientX - s.x) > 10 || Math.abs(e.clientY - s.y) > 10)) cancelMsgPress();
      },
      onPointerUp: cancelMsgPress,
      onPointerCancel: cancelMsgPress,
      onPointerLeave: cancelMsgPress,
      onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); },
      onClickCapture: (e: React.MouseEvent) => {
        if (msgLongPressed.current) { e.preventDefault(); e.stopPropagation(); msgLongPressed.current = false; }
      },
    };
  };

  const handleDeleteForMe = (msg: Message) => {
    if (!user) return;
    setActionMsg(null);
    setDeletedForMe(markDeletedForMe(user.id, msg.id));
  };

  const handleDeleteForEveryone = async (msg: Message) => {
    setActionMsg(null);
    const before = msg.content;
    const optimistic = `[UNSENT]:${new Date().toISOString()}`;
    setMessages(prev => (prev || []).map(m => (m && m.id === msg.id ? { ...m, content: optimistic } : m)));
    try {
      const content = await unsendMessage(msg.id);
      setMessages(prev => (prev || []).map(m => (m && m.id === msg.id ? { ...m, content } : m)));
    } catch (err) {
      console.error('Unsend failed:', err);
      setMessages(prev => (prev || []).map(m => (m && m.id === msg.id ? { ...m, content: before } : m)));
      toast.error('Message delete nahi ho paya, dobara try karein');
    }
  };

  // Gallery se select karte hi chat me turant dikhe, upar 1-100% count chale (WhatsApp jaisa)
  const [pendingMedia, setPendingMedia] = useState<PendingMedia[]>([]);

  const runPendingUpload = async (item: PendingMedia) => {
    if (!user || !receiverId) return;
    const setProgress = (p: number) => {
      const pct = Math.max(1, Math.min(100, Math.round(p)));
      setPendingMedia(prev => prev.map(m => (m.id === item.id ? { ...m, progress: Math.max(m.progress, pct), status: 'uploading' } : m)));
      notifySendingProgress(item, pct, 'uploading');
    };
    setProgress(1);
    try {
      // E2EE: photo/video phone par hi lock, phir upload; key sirf locked message me.
      const locked = await lockMediaFile(item.file);
      const url = withMediaKey(await uploadChatMediaWithProgress(locked.file, user.id, setProgress), locked.fragment);
      rememberPosterForUrl(item, url);
      const newMsg = await sendMessage(receiverId, url);
      if (newMsg && newMsg.id) {
        setMessages(prev => {
          const list = (prev || []).filter(Boolean);
          return list.some(m => m.id === newMsg.id) ? list : [...list, newMsg];
        });
      }
      setPendingMedia(prev => prev.filter(m => m.id !== item.id));
      notifySendingProgress(item, 100, 'complete');
      setTimeout(() => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); }, 4000);
    } catch (err) {
      console.error('Failed to upload media:', err);
      setPendingMedia(prev => prev.map(m => (m.id === item.id ? { ...m, status: 'failed' } : m)));
      notifySendingProgress(item, item.progress, 'error');
      if (String((err as Error)?.message ?? '').includes('message_not_sent')) notifyNotSent();
    }
  };

  const handlePickMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user || !receiverId) return;
    if (blockedForMessaging) { notifyNotSent(); return; }
    const item = createPendingMedia(file);
    setPendingMedia(prev => [...prev, item]);
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
    void runPendingUpload(item);
  };

  const handleSendVoice = async (audioBlob: Blob, durationSecs: number) => {
    if (!user || !receiverId) return;
    try {
      setSending(true);
      toast.info('Sending voice message...');
      const voiceName = `voice_${Date.now()}.webm`;
      const locked = await lockMediaFile(audioBlob, voiceName);
      const url = withMediaKey(await uploadChatMedia(locked.file, user.id, voiceName), locked.fragment);
      const durationText = `${Math.floor(durationSecs / 60)}:${durationSecs % 60 < 10 ? '0' : ''}${durationSecs % 60}`;
      const content = `🎙️ Voice message (${durationText})\n${url}`;
      await handleSendCustom(content);
      setIsRecordingVoice(false);
      toast.success('Voice message sent!');
    } catch (err) {
      console.error('Failed to send voice message:', err);
      toast.error('Voice message failed');
    } finally {
      setSending(false);
    }
  };

  const handleSendCustom = async (customContent: string) => {
    const text = customContent.trim();
    if (!text || !user || !receiverId || sending || blocked || blockedByOther) return;
    if (restrictedAccount) { notifyNotSent(); return; }
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg: Message = {
      id: tempId,
      sender_id: user.id,
      receiver_id: receiverId,
      content: text,
      is_seen: false,
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...(prev || []).filter(Boolean), optimisticMsg]);
    try {
      const newMsg = await sendMessage(receiverId, text);
      if (newMsg && newMsg.id) {
        setMessages(prev => (prev || []).filter(Boolean).map(m => (m.id === tempId ? newMsg : m)));
      }
    } catch (err) {
      console.error('Failed to send message:', err);
      setMessages(prev => (prev || []).filter(m => m && m.id !== tempId));
      if (String((err as Error)?.message ?? '').includes('message_not_sent')) notifyNotSent();
    }
  };

  const handleSelectWallpaper = (url: string | null) => {
    setWallpaper(url);
    if (receiverId) {
      if (url) {
        localStorage.setItem(`chat_wallpaper_${receiverId}`, url);
        toast.success("Chat background updated!");
      } else {
        localStorage.removeItem(`chat_wallpaper_${receiverId}`);
        toast.success("Chat background reset");
      }
    }
  };

  useEffect(() => {
    if (receiverId) {
      setWallpaper(localStorage.getItem(`chat_wallpaper_${receiverId}`) || null);
    }
  }, [receiverId]);

  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeTheme = useMemo(
    () => MESSENGER_THEMES.find(t => t.id === chatTheme) || MESSENGER_THEMES[0],
    [chatTheme]
  );

  useEffect(() => {
    if (!receiverId || !user) return;
    // Set self online (sirf tab jab app sach me screen par khula ho)
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      setOnlineStatus(user.id, true);
    }
    // Load
    getProfile(receiverId).then(setOtherProfile);
    loadMessages();
    isBlocked(user.id, receiverId).then(setBlocked);
    isBlocked(receiverId, user.id).then(setBlockedByOther);
    getOnlineStatus(receiverId).then(setOnlineStatusState);
    // AuthContext manages online presence globally
  }, [receiverId, user]);

  // Presence fresh rakho: har 20s clock tick + status dobara fetch, taaki
  // band app / kill hua phone "Active now" na dikhta rahe.
  useEffect(() => {
    if (!receiverId) return;
    const refresh = () => {
      setPresenceNow(Date.now());
      getOnlineStatus(receiverId).then(setOnlineStatusState).catch(() => {});
    };
    const iv = setInterval(refresh, 20000);
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); };
  }, [receiverId]);

  // Chat khulte hi seedha neeche (aakhri message) — pehle upar dikha ke phir
  // neeche kudna nahi. Paint se pehle hi bina animation scroll.
  const initialScrollDoneRef = useRef(false);
  const shownReceiverRef = useRef(receiverId);
  useEffect(() => {
    if (shownReceiverRef.current === receiverId) return;
    shownReceiverRef.current = receiverId;
    initialScrollDoneRef.current = false;
    const cached = receiverId ? chatMemCache.get(receiverId) : undefined;
    setMessages(cached || []);
    setMessagesLoaded(!!cached);
  }, [receiverId]);
  useEffect(() => {
    if (receiverId && messagesLoaded) chatMemCache.set(receiverId, messages);
  }, [receiverId, messages, messagesLoaded]);
  const pinnedRef = useChatBottomPin(scrollRef, messagesLoaded && messages.length > 0, receiverId, [messages.length]);
  useEffect(() => {
    if (!initialScrollDoneRef.current) {
      // Pehla scroll useChatBottomPin karta hai (bina animation)
      if (pinnedRef.current) initialScrollDoneRef.current = true;
      return;
    }
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, otherTyping]);

  const loadMessages = async () => {
    if (!user || !receiverId) return;
    const forId = receiverId;
    // Pehli baar: pehle aakhri 30 message (jaldi), phir purane bhi.
    if (!chatMemCache.has(forId)) {
      const recent = await getMessages(user.id, forId, 30).catch(() => null);
      if (recent && forId === receiverId && !chatMemCache.has(forId)) {
        setMessages(recent);
        setMessagesLoaded(true);
      }
    }
    const msgs = await getMessages(user.id, receiverId);
    if (forId !== receiverId) return;
    setMessages(msgs);
    setMessagesLoaded(true);
    await markConversationSeen(receiverId, user.id);
  };

  // Realtime subscription
  useEffect(() => {
    if (!user || !receiverId) return;
    const channel = supabase
      .channel(`chat-${user.id}-${receiverId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `receiver_id=eq.${user.id}` },
        payload => {
          const raw = payload.new as Message;
          if (raw.sender_id === receiverId) {
            void decryptRow(raw).then(msg => setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, msg])));
            markConversationSeen(receiverId, user.id);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `sender_id=eq.${user.id}` },
        payload => {
          void decryptRow(payload.new as Message).then(updated => setMessages(prev => prev.map(m => (m.id === updated.id ? updated : m))));
        }
      )
      .on('broadcast', { event: 'typing' }, payload => {
        if (payload.payload?.sender_id === receiverId) {
          setOtherTyping(true);
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => setOtherTyping(false), 2000);
        }
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'online_status', filter: `user_id=eq.${receiverId}` },
        payload => {
          const row = payload.new as any;
          if (row) {
            setOnlineStatusState({
              is_online: row.is_online,
              last_seen_at: row.last_seen_at,
            });
          }
        }
      )
      .on('broadcast', { event: 'online_status' }, payload => {
        if (payload.payload?.user_id === receiverId) {
          setOnlineStatusState({
            is_online: payload.payload.is_online,
            last_seen: payload.payload.last_seen,
          });
        }
      })
      .subscribe();

    return () => {
      channel.unsubscribe();
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, [user, receiverId]);

  const handleTyping = () => {
    if (!user || !receiverId) return;
    supabase
      .channel(`chat-${user.id}-${receiverId}`)
      .send({ type: 'broadcast', event: 'typing', payload: { sender_id: user.id } });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = content.trim();
    if (!text || !user || !receiverId || sending || blocked || blockedByOther) return;
    if (restrictedAccount) { notifyNotSent(); return; }

    setSending(true);
    setContent('');
    setShowEmoji(false);

    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg: Message = {
      id: tempId,
      sender_id: user.id,
      receiver_id: receiverId,
      content: text,
      is_seen: false,
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...(prev || []).filter(Boolean), optimisticMsg]);

    try {
      const newMsg = await sendMessage(receiverId, text);
      if (newMsg && newMsg.id) {
        setMessages(prev => (prev || []).filter(Boolean).map(m => (m.id === tempId ? newMsg : m)));
      }
    } catch (err) {
      console.error('Failed to send message:', err);
      setMessages(prev => (prev || []).filter(m => m && m.id !== tempId));
      if (String((err as Error)?.message ?? '').includes('message_not_sent')) notifyNotSent();
      else toast.error('मैसेज नहीं भेजा जा सका');
    } finally {
      setSending(false);
    }
  };

  const handleSendQuickEmoji = async (emojiToSend: string) => {
    const text = emojiToSend.trim();
    if (!text || !user || !receiverId || sending || blocked || blockedByOther) return;
    if (restrictedAccount) { notifyNotSent(); return; }

    setSending(true);

    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg: Message = {
      id: tempId,
      sender_id: user.id,
      receiver_id: receiverId,
      content: text,
      is_seen: false,
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...(prev || []).filter(Boolean), optimisticMsg]);

    try {
      const newMsg = await sendMessage(receiverId, text);
      if (newMsg && newMsg.id) {
        setMessages(prev => (prev || []).filter(Boolean).map(m => (m.id === tempId ? newMsg : m)));
      }
    } catch (err) {
      console.error('Failed to send emoji:', err);
      setMessages(prev => (prev || []).filter(m => m && m.id !== tempId));
      if (String((err as Error)?.message ?? '').includes('message_not_sent')) notifyNotSent();
      else toast.error('Emoji nahi bheja ja saka');
    } finally {
      setSending(false);
    }
  };

  const handleBlock = async () => {
    if (!user || !receiverId) return;
    try {
      if (blocked) {
        await unblockUser(user.id, receiverId);
        setBlocked(false);
        toast.success(`${otherProfile?.username} को unblock किया`);
      } else {
        await blockUser(user.id, receiverId);
        setBlocked(true);
        toast.success(`${otherProfile?.username} को block किया`);
      }
    } catch {
      toast.error('कार्रवाई पूरी नहीं हो सकी');
    }
  };

  const formatTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const formatLastSeen = (dateStr: string | null) => {
    if (!dateStr) return 'Offline';
    const d = new Date(dateStr);
    const diff = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diff < 1) return 'अभी active';
    if (diff < 60) return `${diff} min पहले active`;
    const hours = Math.floor(diff / 60);
    if (hours < 24) return `${hours} hr पहले active`;
    return d.toLocaleDateString();
  };

  const otherOnline = isPresenceOnline(onlineStatusState, presenceNow);
  const statusText = otherOnline
    ? 'Active now'
    : formatLastSeen(onlineStatusState?.last_seen_at || onlineStatusState?.last_seen || null);

  const visibleMessages = useMemo(() => {
    const cleanList = (messages || []).filter((m): m is Message => Boolean(m && m.id && typeof m.content === 'string'));
    const query = searchQuery.trim().toLowerCase();
    if (!query) return cleanList;
    return cleanList.filter(m => m.content.toLowerCase().includes(query));
  }, [messages, searchQuery]);

  return (
    <MobileLayout hideHeader hideNav noScroll>
      <style>{`
        .chat-wrap {
          --bg: hsl(var(--background));
          --s1: hsl(var(--card));
          --s2: hsl(var(--muted));
          --ink: hsl(var(--foreground));
          --mute: hsl(var(--muted-foreground));
          --line: hsl(var(--border) / .65);
          --pink: #FF3D7F;
          --vio: #7C5CFF;
          --green: #22D3A0;
          --grad: linear-gradient(135deg,#FF3D7F,#7C5CFF);
          background: var(--bg);
          color: var(--ink);
          font-family: "Bricolage Grotesque", system-ui, -apple-system, "Segoe UI", sans-serif;
          height: 100%;
          display: flex;
          flex-direction: column;
          position: relative;
        }
        .chat-wrap .chh {
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 12px 14px;
          height: 64px;
          background: transparent !important;
          border: none !important;
          box-shadow: none !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          z-index: 30;
          pointer-events: auto;
        }
        .chat-wrap .back {
          width: 40px;
          height: 40px;
          border-radius: 14px;
          background: var(--s2);
          display: grid;
          place-items: center;
          flex: none;
          color: var(--ink);
          border: 0;
          cursor: pointer;
          transition: transform .15s, background .15s;
        }
        .chat-wrap .back:active {
          transform: scale(.92);
          background: var(--s2);
        }
        .chat-wrap .t {
          flex: 1;
          min-width: 0;
          text-align: left;
        }
        .chat-wrap .t b {
          display: block;
          font-size: 16.5px;
          font-weight: 800;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--ink);
        }
        .chat-wrap .t small {
          color: var(--mute);
          font-size: 12.5px;
        }
        .chat-wrap .t small.on {
          color: var(--green);
          font-weight: 600;
        }
        .chat-wrap .head-action-btn {
          width: 38px;
          height: 38px;
          border-radius: 50%;
          background: var(--s2);
          border: 1px solid var(--line);
          display: grid;
          place-items: center;
          color: var(--ink);
          cursor: pointer;
          transition: background .15s, color .15s, transform .15s;
          flex-shrink: 0;
        }
        .chat-wrap .head-action-btn:hover {
          background: rgba(255,61,127,.2);
          color: #fff;
          border-color: rgba(255,61,127,.4);
        }
        .chat-wrap .head-action-btn:active {
          transform: scale(.9);
        }
        .chat-wrap #msgs {
          flex: 1;
          overflow-y: auto;
          padding: 68px 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 7px;
          background-image: radial-gradient(hsl(var(--border) / .35) 1.2px, transparent 1.4px);
          background-size: 20px 20px;
        }
        .chat-wrap .b {
          max-width: 78%;
          padding: 11px 15px;
          font-size: 15px;
          border-radius: 22px;
          overflow-wrap: anywhere;
          line-height: 1.4;
        }
        .chat-wrap .b.them {
          background: var(--s1);
          border: 1px solid var(--line);
          border-bottom-left-radius: 6px;
          color: var(--ink);
        }
        .chat-wrap .b.me {
          align-self: flex-end;
          background: var(--grad);
          border-bottom-right-radius: 6px;
          box-shadow: 0 8px 20px rgba(124,92,255,.35);
          color: #fff;
        }
        .chat-wrap .tm {
          align-self: center;
          font-size: 11.5px;
          font-weight: 600;
          color: var(--mute);
          margin: 6px 0 8px;
          padding: 4px 14px;
          border-radius: 99px;
          background: var(--s2);
        }
        .chat-wrap .seen {
          align-self: flex-end;
          font-size: 11.5px;
          color: var(--mute);
          margin-right: 6px;
          margin-top: 2px;
        }
        .chat-wrap .send-bar {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 10px 12px;
          background: hsl(var(--background) / .92);
          border-top: 1px solid var(--line);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          flex-shrink: 0;
        }
        .chat-wrap .send-bar input {
          flex: 1;
          min-width: 0;
          height: 48px;
          background: var(--s1);
          border: 1px solid var(--line);
          border-radius: 99px;
          padding: 0 18px;
          font-size: 15px;
          outline: 0;
          color: var(--ink);
        }
        .chat-wrap .send-bar input:focus {
          border-color: var(--pink);
        }
        .chat-wrap .send-btn {
          width: 48px;
          height: 48px;
          border-radius: 50%;
          background: var(--grad);
          display: grid;
          place-items: center;
          flex: none;
          box-shadow: 0 8px 22px rgba(255,61,127,.45);
          transition: transform .15s;
          border: 0;
          cursor: pointer;
          color: #fff;
        }
        .chat-wrap .send-btn:active {
          transform: scale(.9);
        }
        .chat-wrap .chat-composer-input {
          display: block;
          width: 100%;
          min-height: 44px;
          resize: none;
          border-radius: 22px;
          background: hsl(var(--muted));
          border: 1px solid var(--line);
          color: hsl(var(--foreground));
          -webkit-text-fill-color: hsl(var(--foreground));
          caret-color: var(--pink);
          padding: 11px 44px 11px 16px;
          font-size: 15px;
          line-height: 20px;
          outline: 0;
          white-space: pre-wrap;
          word-break: break-word;
          transition: border-color .15s;
        }
        .chat-wrap .chat-composer-input::placeholder {
          color: hsl(var(--muted-foreground));
          -webkit-text-fill-color: hsl(var(--muted-foreground));
        }
        .chat-wrap .chat-composer-input:focus {
          border-color: var(--pink);
        }
        .chat-wrap .tool-btn {
          width: 38px;
          height: 38px;
          border-radius: 50%;
          background: var(--s2);
          display: grid;
          place-items: center;
          color: var(--mute);
          border: 0;
          cursor: pointer;
          transition: transform .15s, color .15s, background .15s;
          flex-shrink: 0;
        }
        .chat-wrap .tool-btn:hover {
          color: var(--pink);
          background: rgba(255,61,127,.15);
        }
        .chat-wrap .tool-btn:active {
          transform: scale(.9);
        }

        /* ===== New Pixelgram design (HTML) — sirf look, kaam same ===== */
        .dark .chat-wrap { --bg:#0b0a12; --s1:#1e1c2e; --s2:#1b1929; --mute:#8f8da6; --line:#2a2640; --grad:linear-gradient(110deg,#f0449a,#8b4cf0); }
        .chat-wrap { font-family:"Plus Jakarta Sans",system-ui,-apple-system,sans-serif; }
        .dark .chat-wrap:not([style*="background-image"]) { background:radial-gradient(80% 30% at 50% 0,rgba(110,60,200,.2),transparent),#0b0a12; }
        .dark .chat-wrap .chh { background:rgba(18,16,30,.85) !important; backdrop-filter:blur(14px) !important; -webkit-backdrop-filter:blur(14px) !important; box-shadow:0 6px 20px rgba(0,0,0,.3) !important; }
        .chat-wrap .back, .chat-wrap .head-action-btn, .chat-wrap .tool-btn { width:40px; height:40px; border-radius:50%; border:0; }
        .dark .chat-wrap .back, .dark .chat-wrap .head-action-btn, .dark .chat-wrap .tool-btn { background:#1b1929; color:#c2bfdc; }
        .chat-wrap .back:active, .chat-wrap .head-action-btn:active, .chat-wrap .tool-btn:active { transform:scale(.86); }
        .chat-wrap .t b { font-weight:700; letter-spacing:-.2px; }
        .dark .chat-wrap .t small.on { color:#7be0a4; }
        .dark .chat-wrap #msgs { background-image:none; }
        .chat-wrap .tm { font-size:11px; padding:2px 10px; border-radius:1rem; }
        .dark .chat-wrap .tm { background:#15131f; color:#8f8da6; }
        .dark .chat-wrap .send-bar { background:rgba(14,12,24,.9); border-top:0; }
        .chat-wrap .send-bar input, .chat-wrap .chat-composer-input { border-width:1.5px; border-radius:24px; }
        .dark .chat-wrap .send-bar input, .dark .chat-wrap .chat-composer-input { background:#161425; border-color:#2a2640; }
        .chat-wrap .send-bar input:focus, .chat-wrap .chat-composer-input:focus { border-color:#e0457a; box-shadow:0 0 0 3px rgba(224,69,122,.15); }
        .chat-wrap .send-btn { background:linear-gradient(110deg,#f0449a,#8b4cf0); box-shadow:0 6px 16px rgba(224,69,122,.4); }
        .chat-wrap .send-btn:active { transform:scale(.85); }
      `}</style>
      <div
        className="chat-wrap pg-chat-system"
        style={
          wallpaper
            ? {
                backgroundImage: `url(${wallpaper})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
              }
            : undefined
        }
      >
        {/* TOP BAR (.chh) */}
        <div className="chh">
          <button
            onClick={goBack}
            className="back"
            aria-label="Back"
            title="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Avatar & Name — click opens details */}
          <button
            onClick={() => setShowDetails(true)}
            className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer border-0 bg-transparent"
          >
            <div className="relative shrink-0">
              {hideIdentity ? (
                <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground ring-2 ring-border">
                  <UserRound className="w-5 h-5" />
                </div>
              ) : (
              <StoryRing userId={otherProfile?.user_id}>
              {otherProfile?.avatar_url ? (
                <img
                  src={otherProfile.avatar_url}
                  alt=""
                  className="w-10 h-10 rounded-full object-cover ring-2 ring-[#FF3D7F]/30"
                />
              ) : (
                <div className={`w-10 h-10 flex items-center justify-center pg-glossy-avatar ${chatPalette(otherProfile?.user_id || displayName)}`}>
                  <span className="text-[#FF3D7F] font-bold text-sm">
                    {otherProfile?.username?.[0]?.toUpperCase()}
                  </span>
                </div>
              )}
              </StoryRing>
              )}
              {otherOnline && !hideIdentity && (
                <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#22D3A0] ring-2 ring-background shadow-[0_0_8px_#22D3A0]" />
              )}
            </div>

            <div className="t">
              <b>{displayName}</b>
              {hideIdentity ? null : otherTyping ? (
                <small className="on text-[#FF3D7F] animate-pulse">Typing…</small>
              ) : otherOnline ? (
                <small className="on">Active now</small>
              ) : (
                <small>{statusText}</small>
              )}
            </div>
          </button>

          {/* Audio Call button 📞 */}
          <button
            className="head-action-btn"
            onClick={() => { if (receiverId) startCall(receiverId, 'audio'); }}
            disabled={blocked || blockedByOther}
            title="Audio call"
            aria-label="Audio call"
          >
            <Phone className="w-4.5 h-4.5" />
          </button>

          {/* Video Call button 📹 */}
          <button
            className="head-action-btn"
            onClick={() => { if (receiverId) startCall(receiverId, 'video'); }}
            disabled={blocked || blockedByOther}
            title="Video call"
            aria-label="Video call"
          >
            <Video className="w-4.5 h-4.5" />
          </button>

          {/* 3-dots DropdownMenu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="head-action-btn"
                title="More options"
                aria-label="More options"
              >
                <MoreVertical className="w-5 h-5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 rounded-2xl p-1.5 shadow-2xl border border-border bg-popover/95 backdrop-blur-xl text-popover-foreground">
              <DropdownMenuItem
                onClick={() => setShowWallpaperModal(true)}
                className="cursor-pointer py-2.5 px-3 text-sm font-medium rounded-xl gap-2.5 hover:bg-muted"
              >
                <ImageIcon className="w-4 h-4 text-[#FF3D7F]" />
                <span>Wallpaper (इमेज / फोटो)</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setShowDetails(true)}
                className="cursor-pointer py-2.5 px-3 text-sm font-medium rounded-xl gap-2.5 hover:bg-muted"
              >
                <Info className="w-4 h-4 text-muted-foreground" />
                <span>Conversation details</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setShowSearch(true)}
                className="cursor-pointer py-2.5 px-3 text-sm font-medium rounded-xl gap-2.5 hover:bg-muted"
              >
                <Search className="w-4 h-4 text-muted-foreground" />
                <span>Search messages</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={handleBlock}
                className={`cursor-pointer py-2.5 px-3 text-sm font-medium rounded-xl gap-2.5 ${
                  blocked ? 'text-[#22D3A0]' : 'text-[#FF3D7F]'
                }`}
              >
                {blocked ? <ShieldOff className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
                <span>{blocked ? 'Unblock user' : 'Block user'}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* IN-CONVERSATION SEARCH BAR */}
        {showSearch && (
          <div className="flex items-center gap-2 border-b border-border/60 bg-muted/40 backdrop-blur-md px-3 py-2 animate-in slide-in-from-top-2 duration-150 shrink-0">
            <GlassSearch
              autoFocus
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search in conversation..."
            />
            <button
              type="button"
              onClick={() => { setShowSearch(false); setSearchQuery(''); }}
              className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground"
              aria-label="Close search"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Blocked banner */}

        {/* Messages Canvas */}
        <div
          ref={scrollRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 pb-3 pt-[68px] space-y-2.5 relative bg-transparent"
        >

          {/* Messenger Hero Profile Section (from Screenshot 2) */}
          {/* Messages aane se pehle profile wala hissa nahi — warna chat khaali dikhti thi */}
          {!searchQuery && messagesLoaded && (
            <div className="flex flex-col items-center justify-center pt-8 pb-5 text-center select-none animate-in fade-in duration-300">
              <div className="relative mb-3">
                {otherProfile?.avatar_url ? (
                  <img
                    src={otherProfile.avatar_url}
                    alt=""
                    className="w-24 h-24 rounded-full object-cover ring-2 ring-border/40 shadow-xl"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-full bg-gradient-to-tr from-violet-500/25 to-pink-500/25 flex items-center justify-center ring-2 ring-border/40 shadow-xl">
                    <span className="text-primary font-bold text-3xl">
                      {otherProfile?.username?.[0]?.toUpperCase()}
                    </span>
                  </div>
                )}
                {otherOnline && (
                  <span className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-emerald-500 ring-2 ring-background shadow-xs" />
                )}
              </div>

              <h2 className="text-xl font-bold text-foreground tracking-tight">
                {displayName}
              </h2>

              <p className="text-xs text-muted-foreground mt-0.5 font-medium">
                @{otherProfile?.username}
              </p>

              <p className="text-xs text-muted-foreground mt-1">
                You're connected on Pixelgram
              </p>
              {otherProfile?.bio && (
                <p className="text-xs text-muted-foreground/80 mt-0.5 max-w-xs truncate px-4">
                  {otherProfile.bio}
                </p>
              )}

              <Link
                to={`/profile/${otherProfile?.user_id || receiverId || ''}`}
                className="mt-3.5 inline-flex items-center justify-center px-5 py-1.5 rounded-full bg-muted hover:bg-muted/80 text-foreground border border-border/60 text-xs font-semibold shadow-xs transition-colors"
              >
                View Profile
              </Link>

              {/* End-to-End Encryption Notice (from Screenshot 2) */}
              <div className="mt-8 mb-2 max-w-xs px-2 text-center">
                <p className="text-[11px] text-muted-foreground/85 leading-relaxed">
                  🔒 Messages and calls are secured with end-to-end encryption. Only people in this chat can read, listen to or share them.{' '}
                  <button
                    type="button"
                    onClick={() => setShowDetails(true)}
                    className="text-[#0084FF] font-semibold hover:underline inline"
                  >
                    Learn more
                  </button>
                </p>
              </div>
            </div>
          )}
          {visibleMessages.length === 0 && (messagesLoaded || !!searchQuery) && (
            <div className="flex flex-col items-center justify-center h-full text-center px-4 py-8">
              {searchQuery ? (
                <p className="text-muted-foreground text-sm">No matching messages found</p>
              ) : (
                <div className="flex flex-col items-center max-w-xs animate-in fade-in duration-300">
                  <div className="relative mb-3">
                    {otherProfile?.avatar_url ? (
                      <img
                        src={otherProfile.avatar_url}
                        alt=""
                        className="w-20 h-20 rounded-full object-cover ring-2 ring-primary/30 shadow-md"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-violet-500/25 to-pink-500/25 flex items-center justify-center ring-2 ring-primary/30 shadow-md">
                        <span className="text-primary font-bold text-2xl">
                          {otherProfile?.username?.[0]?.toUpperCase()}
                        </span>
                      </div>
                    )}
                  </div>
                  <h3 className="font-bold text-base text-foreground mb-0.5">{displayName}</h3>
                  <p className="text-xs text-muted-foreground mb-4">
                    {otherProfile?.full_name ? `${otherProfile.full_name} · ` : ''}Pixelgram
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleSendQuickEmoji('👋')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-muted/70 hover:bg-muted font-medium text-xs text-foreground transition-all active:scale-95 shadow-2xs border border-border/40"
                  >
                    <span>Wave 👋 to start chatting</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {visibleMessages.map((msg, idx) => {
            if (!msg || !msg.content) return null;
            const isMe = msg.sender_id === user?.id;
            const prevMsg = visibleMessages[idx - 1];
            const showTime =
              !prevMsg ||
              (msg.created_at &&
                prevMsg?.created_at &&
                new Date(msg.created_at).getTime() - new Date(prevMsg.created_at).getTime() >
                  5 * 60 * 1000);
            const isSingleEmoji = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic})$/u.test(
              msg.content.trim()
            );
            const shareInfo = parseSharedContent(msg.content);
            const unsentTime = unsentAt(msg.content);
            const meDeletedAt = deletedForMe[msg.id];

            return (
              <React.Fragment key={msg.id}>
                {showTime && (
                  <div className="flex items-center justify-center my-3">
                    <span className="text-[11px] font-medium text-muted-foreground/80 px-2.5 py-0.5 rounded-full bg-muted/40">
                      {formatTime(msg.created_at)}
                    </span>
                  </div>
                )}
                {unsentTime || meDeletedAt ? (
                    <div className={cn('pg-message-row flex items-end w-full', isMe ? 'justify-end' : 'justify-start')}>
                      <div className={cn('flex flex-col max-w-[78%]', isMe ? 'items-end' : 'items-start')}>
                        <div className="w-fit rounded-[20px] border border-border/70 px-3.5 py-2 text-[13px] italic text-muted-foreground select-none">
                          {meDeletedAt && !unsentTime
                            ? 'You deleted a message'
                            : isMe
                              ? 'You unsent a message'
                              : `${displayName || 'User'} unsent a message`}
                        </div>
                        <div className="text-[10px] text-muted-foreground/80 px-1 pt-0.5 select-none">
                          {meDeletedAt && !unsentTime ? 'Deleted' : 'Unsent'} · {formatTime((meDeletedAt && !unsentTime ? meDeletedAt : unsentTime) || msg.created_at)}
                        </div>
                      </div>
                    </div>
                  ) : isCallEventMessage(msg.content) ? (
                    <CallMessageCard
                      content={msg.content}
                      timestamp={msg.created_at}
                      isMe={isMe}
                      onCallBack={(k) => { if (receiverId) startCall(receiverId, k); }}
                    />
                  ) : (
                    <div
                      {...msgPressHandlers(msg)}
                      className={cn('pg-message-row flex items-end gap-1.5 w-full select-none [-webkit-touch-callout:none]', isMe ? 'justify-end' : 'justify-start')}
                    >
                      {isSingleEmoji ? (
                        <div className="text-5xl py-1 px-2 select-none hover:scale-110 active:scale-125 transition-transform">
                          {msg.content.trim()}
                        </div>
                      ) : shareInfo ? (
                        <div className={cn('flex flex-col w-fit max-w-[85%] text-sm', isMe ? 'items-end' : 'items-start')}>
                          <InstagramSharedCard shareInfo={shareInfo} isMe={isMe} />
                          <div
                            className={cn(
                              'flex items-center gap-1 justify-end px-1 pt-1 pb-0.5 text-[10px] text-muted-foreground'
                            )}
                          >
                            <span>{formatTime(msg.created_at)}</span>
                            {isMe && (
                              <span className={cn('font-bold', msg.is_seen ? 'text-sky-400' : 'text-muted-foreground')}>
                                {msg.is_seen ? '✓✓' : '✓'}
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className={cn('flex flex-col max-w-[78%] sm:max-w-[70%]', isMe ? 'items-end' : 'items-start')}>
                          {isMediaMessage(msg.content) ? (
                            <ChatMediaRenderer
                              content={msg.content}
                              isMe={isMe}
                              activeBubbleClass={activeTheme.bubble}
                              onOpenMedia={(url, type) => {
                                if (type === 'photo') {
                                  setPhotoViewerSrc(url);
                                } else {
                                  window.open(url, '_blank');
                                }
                              }}
                            />
                          ) : (
                            <div
                              onClick={() => setSelectedMsgTimeId(prev => prev === msg.id ? null : msg.id)}
                              className={cn(
                                'pg-message-bubble w-fit max-w-full transition-all cursor-pointer select-text',
                                isMe ? cn('me', activeTheme.bubble) : ''
                              )}
                            >
                              <div className="whitespace-pre-wrap break-words [word-break:break-word] select-text">
                                {renderMessageText(msg.content, isMe)}
                              </div>
                            </div>
                          )}
                          {/* Show exact timestamp on tap */}
                          {selectedMsgTimeId === msg.id && (
                            <div className="text-[10px] text-muted-foreground/80 px-1 pt-0.5 select-none animate-in fade-in duration-150">
                              {formatTime(msg.created_at)}
                            </div>
                          )}
                          {/* Messenger Delivered indicator on latest sent message */}
                          {isMe && idx === visibleMessages.length - 1 && selectedMsgTimeId !== msg.id && (
                            <div className="text-[11px] text-muted-foreground/80 font-medium pr-1 pt-0.5 select-none">
                              {msg.is_seen ? 'Seen' : 'Delivered'}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
              </React.Fragment>
            );
          })}

          {otherTyping && (
            <div className="flex justify-start items-center gap-2">
              <div className="bg-muted/80 dark:bg-zinc-800/80 border border-border/40 px-4 py-2.5 rounded-[20px] rounded-bl-[4px] shadow-2xs">
                <div className="flex gap-1.5 items-center h-3.5">
                  <span className="w-2 h-2 rounded-full bg-muted-foreground/70 animate-bounce [animation-delay:0ms]" />
                  <span className="w-2 h-2 rounded-full bg-muted-foreground/70 animate-bounce [animation-delay:150ms]" />
                  <span className="w-2 h-2 rounded-full bg-muted-foreground/70 animate-bounce [animation-delay:300ms]" />
                </div>
              </div>
            </div>
          )}
          {pendingMedia.map(item => (
            <PendingMediaBubble key={item.id} item={item} onRetry={it => void runPendingUpload(it)} />
          ))}
          <div ref={bottomRef} />
        </div>

        {/* Stickers bottom sheet */}
        {showEmoji && (
          <>
            <button
              type="button"
              className="pg-sheet-scrim"
              aria-label="Close stickers"
              onClick={() => setShowEmoji(false)}
            />
            <div className="pg-chat-sheet">
              <div className="pg-sheet-grab" />
              <div className="pg-sheet-heading">
                <span>Stickers</span>
              </div>
              <div className="pg-sticker-grid">
                {EMOJI_LIST.map(emoji => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={e => {
                      chatBurst(e.currentTarget);
                      setShowEmoji(false);
                      void handleSendQuickEmoji(emoji);
                    }}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Bottom Input bar (Messenger Style with Rainbow Voice Recorder, Photos & Videos) */}
        {blocked || blockedByOther ? (
          <div
            className="sticky bottom-0 z-20 shrink-0 bg-background border-t border-border/50 px-4 pt-3 text-center"
            style={{ paddingBottom: 'max(env(safe-area-inset-bottom,0px),12px)' }}
          >
            {blocked ? (
              <>
                <p className="text-sm font-semibold text-foreground">You blocked this account</p>
                <p className="text-xs text-muted-foreground mt-0.5">You can't message or call them in this chat.</p>
                <button
                  type="button"
                  onClick={handleBlock}
                  className="mt-3 w-full rounded-xl bg-muted hover:bg-muted/80 active:scale-[0.98] transition-transform py-2.5 text-sm font-bold text-[#0095f6]"
                >
                  Unblock
                </button>
              </>
            ) : (
              <p className="text-sm font-medium text-muted-foreground py-2">You can't message this account</p>
            )}
          </div>
        ) : isRecordingVoice ? (
          <div
            className="sticky bottom-0 z-20 flex shrink-0 items-center px-3 py-2 bg-background/95 backdrop-blur-xl border-t border-border/50"
            style={{ paddingBottom: 'max(env(safe-area-inset-bottom,0px),8px)' }}
          >
            <VoiceRecorder
              onSendAudio={handleSendVoice}
              onCancel={() => setIsRecordingVoice(false)}
              isSending={sending}
            />
          </div>
        ) : (
          <form
            onSubmit={handleSend}
            className="pg-composer sticky bottom-0 z-20"
          >
            {/* Hidden file inputs for Camera and Gallery (Photos & Videos) */}
            <input
              type="file"
              ref={galleryInputRef}
              accept="image/*,video/*"
              className="hidden"
              onChange={handlePickMedia}
            />
            <input
              type="file"
              ref={cameraInputRef}
              accept="image/*,video/*"
              capture="environment"
              className="hidden"
              onChange={handlePickMedia}
            />

            {/* Left Action Buttons (hidden while typing, like Instagram) */}
            <div className={cn('pg-tools', content.trim() && 'typing')}>
              {/* Camera Button (📷) */}
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="tool-btn"
                title="Camera (Photo/Video)"
                disabled={blocked || blockedByOther}
              >
                <Camera className="w-5 h-5" />
              </button>

              {/* Gallery Button (🖼️) */}
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="tool-btn"
                title="Gallery (Photos & Videos)"
                disabled={blocked || blockedByOther}
              >
                <ImageIcon className="w-5 h-5" />
              </button>

              {/* Mic Button (🎙️) */}
              <button
                type="button"
                onClick={() => setIsRecordingVoice(true)}
                className="tool-btn"
                title="Record voice message"
                disabled={blocked || blockedByOther}
              >
                <Mic className="w-5 h-5" />
              </button>
            </div>

            {/* Pill Message Input */}
            <div className="pg-input-pill">
              <ChatComposerInput
                placeholder={blocked || blockedByOther ? 'Message unavailable' : 'Message…'}
                value={content}
                onChange={value => { setContent(value); handleTyping(); }}
                maxLength={500}
                disabled={blocked || blockedByOther}
              />
              <button
                type="button"
                onClick={() => setShowEmoji(!showEmoji)}
                className="pg-emoji-toggle flex items-center justify-center"
                title="Stickers"
              >
                <Smile className={cn('w-5 h-5 transition-transform', showEmoji ? 'text-[#FF3D7F] scale-110' : '')} />
              </button>
            </div>

            {/* Right Action Button (Send OR Quick Emoji with burst) */}
            <button
              type={content.trim() ? 'submit' : 'button'}
              onClick={
                content.trim()
                  ? undefined
                  : e => {
                      chatBurst(e.currentTarget);
                      void handleSendQuickEmoji(chatEmoji);
                    }
              }
              className={cn('pg-send', content.trim() && 'has')}
              disabled={sending || blocked || blockedByOther}
              title={content.trim() ? 'Send message' : `Send ${chatEmoji}`}
            >
              <span className="pg-thumb">{chatEmoji}</span>
              <span className="pg-arrow">
                <svg viewBox="0 0 24 24" className="w-5 h-5 fill-white">
                  <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                </svg>
              </span>
            </button>
          </form>
        )}

        {/* Messenger Direct Conversation Settings Sheet */}
        <MessengerDirectSettings
          isOpen={showDetails}
          onClose={() => setShowDetails(false)}
          profile={otherProfile}
          statusText={statusText}
          blocked={blocked}
          blockedByOther={blockedByOther}
          onToggleBlock={handleBlock}
          onStartCall={kind => {
            if (receiverId) startCall(receiverId, kind);
          }}
          onStartSearch={() => setShowSearch(true)}
          chatTheme={chatTheme}
          onThemeChange={theme => {
            setChatTheme(theme);
            if (receiverId) localStorage.setItem(`direct_theme_${receiverId}`, theme);
            toast.success('Theme updated');
          }}
          chatEmoji={chatEmoji}
          onEmojiChange={emoji => {
            setChatEmoji(emoji);
            if (receiverId) localStorage.setItem(`direct_emoji_${receiverId}`, emoji);
            toast.success(`Quick reaction set to ${emoji}`);
          }}
          nickname={nickname}
          onNicknameChange={nick => {
            setNickname(nick);
            if (receiverId) localStorage.setItem(`direct_nickname_${receiverId}`, nick);
            toast.success('Nickname updated');
          }}
          currentWallpaper={wallpaper}
          onWallpaperChange={handleSelectWallpaper}
        />
      </div>
            <ChatWallpaperModal
          open={showWallpaperModal}
          onOpenChange={setShowWallpaperModal}
          currentWallpaper={wallpaper}
          onSelectWallpaper={handleSelectWallpaper}
          title="Chat Wallpaper (बैकग्राउंड फोटो)"
        />
        {actionMsg && (
          <>
            <button
              type="button"
              aria-label="Close"
              className="fixed inset-0 z-[80] bg-black/40 animate-in fade-in duration-150"
              onClick={() => setActionMsg(null)}
            />
            <div
              className="fixed inset-x-0 bottom-0 z-[81] rounded-t-3xl bg-background border-t border-border/50 px-4 pt-3 shadow-2xl animate-in slide-in-from-bottom duration-200"
              style={{ paddingBottom: 'max(env(safe-area-inset-bottom,0px),14px)' }}
            >
              <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted-foreground/30" />
              {actionMsg.sender_id === user?.id && !isUnsentContent(actionMsg.content) && (
                <button
                  type="button"
                  onClick={() => void handleDeleteForEveryone(actionMsg)}
                  className="w-full rounded-2xl px-4 py-3.5 text-left text-[15px] font-semibold text-destructive hover:bg-muted active:scale-[0.99] transition"
                >
                  Delete for everyone
                  <span className="block text-xs font-normal text-muted-foreground">Dono taraf se hat jayega</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDeleteForMe(actionMsg)}
                className="w-full rounded-2xl px-4 py-3.5 text-left text-[15px] font-semibold text-destructive hover:bg-muted active:scale-[0.99] transition"
              >
                Delete for you
                <span className="block text-xs font-normal text-muted-foreground">Sirf aapke phone se hatega, unke paas dikhega</span>
              </button>
              <button
                type="button"
                onClick={() => setActionMsg(null)}
                className="mt-1 w-full rounded-2xl bg-muted px-4 py-3 text-[15px] font-semibold text-foreground active:scale-[0.99] transition"
              >
                Cancel
              </button>
            </div>
          </>
        )}
        <PhotoViewer
          open={!!photoViewerSrc}
          src={photoViewerSrc || ''}
          alt="Chat photo"
          onClose={() => setPhotoViewerSrc(null)}
        />
      </MobileLayout>
  );
};

export default ChatPage;
