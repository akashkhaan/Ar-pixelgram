import ChatWallpaperModal from '@/components/chat/ChatWallpaperModal';
import PhotoViewer from '@/components/common/PhotoViewer';
import { ChatMediaRenderer, isMediaMessage } from '@/components/chat/ChatMediaRenderer';
import { VoiceRecorder } from '@/components/chat/VoiceRecorder';
import { CallMessageCard, isCallEventMessage } from '@/components/chat/CallMessageCard';
import { InstagramSharedCard, parseSharedContent } from '@/components/chat/InstagramSharedCard';
import { PendingMediaBubble, createPendingMedia, rememberPosterForUrl, notifySendingProgress, type PendingMedia } from '@/components/chat/PendingMediaBubble';
import {
  ArrowLeft,
  Check,
  Image as ImageIcon,
  Info,
  Loader2,
  Mic,
  MoreVertical,
  Paperclip,
  Phone,
  Pin,
  Reply,
  Search,
  Send,
  Smile,
  Users,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChatBottomPin } from '@/hooks/useChatBottomPin';
import ChatComposerInput from '@/components/chat/ChatComposerInput';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  getGroupNumericUid,
  resolveGroupId,
  resolveGroupIdSync,
} from '@/services/groupUid';
import GroupCallPanel, { GroupCallPanelHandle } from '@/components/call/GroupCallPanel';
import { useGroupCall } from '@/contexts/GroupCallContext';
import MessengerGroupSettings, { MESSENGER_THEMES } from '@/components/chat/MessengerGroupSettings';
import MobileLayout from '@/components/layouts/MobileLayout';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/supabase';
import { joinGroupCallLive } from '@/lib/groupCallLive';
import { groupInviteShareUrl } from '@/lib/shareLinks';
import { fetchGroupNicknames, saveGroupNickname } from '@/services/groupNicknames';
import { cn } from '@/lib/utils';
import { useStatusBarOverlay } from '@/lib/statusBarOverlay';
import { markGroupSeen } from '@/services/groupInbox';
import { uploadChatMedia } from '@/services/api';
import { lockMediaFile, withMediaKey } from '@/services/e2ee';
import {
  addGroupMember,
  getActiveGroupCall,
  getGroupCallParticipants,
  getGroup,
  getGroupMedia,
  getGroupMembers,
  getGroupMessages,
  getGroupPermissions,
  getGroupPinnedMessages,
  leaveGroup,
  pinGroupMessage,
  removeGroupMember,
  searchGroupUsers,
  sendGroupFileMessage,
  sendGroupMessage,
  toggleGroupReaction,
  unpinGroupMessage,
  updateGroup,
  updateGroupPermissions,
  uploadGroupAvatar,
  updateGroupMemberRole,
  endGroupCall,
} from '@/services/groups';
import type {
  Group,
  GroupCall,
  GroupCallParticipant,
  GroupMedia,
  GroupMember,
  GroupMessage,
  GroupPermissions,
  GroupPinnedMessage,
} from '@/types/groups';
import type { Profile } from '@/types/types';
import GlassSearch from '@/components/common/GlassSearch';

const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '😡', '🙏'];

const Avatar: React.FC<{ profile?: Profile | null; size?: string }> = ({ profile, size = 'w-9 h-9' }) => (
  profile?.avatar_url ? (
    <img src={profile.avatar_url} alt="" className={size + ' rounded-full object-cover shrink-0'} />
  ) : (
    <div className={size + ' rounded-full bg-primary/15 flex items-center justify-center text-primary font-semibold shrink-0'}>
      {(profile?.username?.[0] || '?').toUpperCase()}
    </div>
  )
);

const renderMessageContent = (text: string, mine: boolean, myUsername?: string) => {
  const parts = text.split(/((?:^|\s)@[A-Za-z0-9_.-]+)/g);
  return parts.map((part, index) => {
    const trimmed = part.trim();
    if (trimmed.startsWith('@')) {
      const uname = trimmed.slice(1).toLowerCase();
      const isMe = myUsername && uname === myUsername.toLowerCase();
      return (
        <span
          key={index}
          className={
            'inline-flex items-center rounded px-1 py-0.5 font-semibold text-xs ' +
            (isMe
              ? mine
                ? 'bg-white/30 text-white font-bold ring-1 ring-white/50'
                : 'bg-primary/25 text-primary font-bold ring-1 ring-primary/40'
              : mine
              ? 'bg-white/20 text-white'
              : 'bg-blue-500/15 text-blue-600 dark:text-blue-400')
          }
        >
          {part}
        </span>
      );
    }
    return part;
  });
};

const GroupChatPage: React.FC = () => {
  const { groupId: rawGroupId } = useParams<{ groupId: string }>();

  // Synchronously resolve if cached in memory/localStorage or already a UUID
  const initialResolved = useMemo(() => {
    if (!rawGroupId) return "";
    if (rawGroupId.includes("-")) return rawGroupId;
    return resolveGroupIdSync(rawGroupId);
  }, [rawGroupId]);

  const [resolvedGroupId, setResolvedGroupId] = useState<string>(initialResolved);

  useEffect(() => {
    if (!rawGroupId) return;
    if (rawGroupId.includes("-")) {
      setResolvedGroupId(rawGroupId);
      return;
    }
    const sync = resolveGroupIdSync(rawGroupId);
    if (sync && sync.includes("-")) {
      setResolvedGroupId(sync);
      return;
    }
    void resolveGroupId(rawGroupId).then(id => {
      if (id && id.includes("-")) {
        setResolvedGroupId(id);
      } else {
        setLoading(false);
      }
    });
  }, [rawGroupId]);

  const groupId = (resolvedGroupId && resolvedGroupId.includes("-")) ? resolvedGroupId : (rawGroupId && rawGroupId.includes("-") ? rawGroupId : "");
  const { user, profile: myProfile } = useAuth();
  useStatusBarOverlay(true);
  const navigate = useNavigate();
  const location = useLocation();
  const [group, setGroup] = useState<Group | null>(() => {
    try {
      const id = initialResolved || rawGroupId;
      if (!id) return null;
      const raw = localStorage.getItem(`cached_group_${id}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [members, setMembers] = useState<GroupMember[]>(() => {
    try {
      const id = initialResolved || rawGroupId;
      if (!id) return [];
      const raw = localStorage.getItem(`cached_group_members_${id}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [messages, setMessages] = useState<GroupMessage[]>(() => {
    try {
      const id = initialResolved || rawGroupId;
      if (!id) return [];
      const raw = localStorage.getItem(`cached_group_messages_${id}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [mediaItems, setMediaItems] = useState<GroupMedia[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<GroupPinnedMessage[]>([]);
  const [permissions, setPermissions] = useState<GroupPermissions | null>(null);
  const [messageQuery, setMessageQuery] = useState('');
  const [showMessageSearch, setShowMessageSearch] = useState(false);
  const [content, setContent] = useState('');
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [selectedMsgTimeId, setSelectedMsgTimeId] = useState<string | null>(null);
  // Group chat photo tap par app ke andar full screen viewer khule (browser tab nahi)
  const [photoViewerSrc, setPhotoViewerSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);

  const handleSendGroupVoice = async (audioBlob: Blob, durationSecs: number) => {
    if (!groupId || !user) return;
    setUploading(true);
    try {
      toast.info('Sending voice message...');
      const voiceName = `group_voice_${Date.now()}.webm`;
      const locked = await lockMediaFile(audioBlob, voiceName);
      const url = withMediaKey(await uploadChatMedia(locked.file, user.id, voiceName), locked.fragment);
      const durationText = `${Math.floor(durationSecs / 60)}:${durationSecs % 60 < 10 ? '0' : ''}${durationSecs % 60}`;
      const content = `🎙️ Voice message (${durationText})\n${url}`;
      await sendGroupMessage(groupId, content);
      setIsRecordingVoice(false);
      await load();
      toast.success('Voice message sent');
    } catch (error) {
      console.error('Failed to send voice message:', error);
      toast.error('Voice message failed');
    } finally {
      setUploading(false);
    }
  };
  const [showInfo, setShowInfo] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState<Profile[]>([]);
  const [reactionMessage, setReactionMessage] = useState<string | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [activeGroupCall, setActiveGroupCall] = useState<GroupCall | null>(null);
  const [callParticipants, setCallParticipants] = useState<GroupCallParticipant[]>([]);
  /** User ids really connected to the active call (null until presence has synced). */
  const [liveCallUserIds, setLiveCallUserIds] = useState<Set<string> | null>(null);

  const groupNumericUid = useMemo(() => {
    return group?.id ? getGroupNumericUid(group.id) : (rawGroupId ? getGroupNumericUid(rawGroupId) : '');
  }, [group?.id, rawGroupId]);

  // Keep the numeric group UID in the browser URL without rendering it in the chat UI.
  useEffect(() => {
    if (groupNumericUid && typeof window !== 'undefined') {
      const fbPath = `/messages/t/${groupNumericUid}`;
      if (window.location.pathname !== fbPath && !window.location.pathname.startsWith('/group/join')) {
        navigate(fbPath, { replace: true });
      }
    }
  }, [groupNumericUid, navigate]);

  // Messenger customization states
  const [groupTheme, setGroupTheme] = useState<string>(() => {
    return (groupId && localStorage.getItem(`group_theme_${groupId}`)) || 'default';
  });
  const [groupEmoji, setGroupEmoji] = useState<string>(() => {
    return (groupId && localStorage.getItem(`group_emoji_${groupId}`)) || '👍';
  });
  const [nicknames, setNicknames] = useState<Record<string, string>>(() => {
    try {
      return groupId ? JSON.parse(localStorage.getItem(`group_nicknames_${groupId}`) || '{}') : {};
    } catch {
      return {};
    }
  });
  const sharedGroupId = group?.id;
  useEffect(() => {
    if (!sharedGroupId) return;
    let alive = true;
    const refresh = async () => {
      const map = await fetchGroupNicknames(sharedGroupId);
      if (!alive || !map) return;
      setNicknames(map);
      if (groupId) localStorage.setItem(`group_nicknames_${groupId}`, JSON.stringify(map));
    };
    void refresh();
    const channel = supabase
      .channel(`group-nicknames-${sharedGroupId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_nicknames', filter: `group_id=eq.${sharedGroupId}` }, () => {
        void refresh();
      })
      .subscribe();
    return () => {
      alive = false;
      void supabase.removeChannel(channel);
    };
  }, [sharedGroupId, groupId]);
  const [groupWallpaper, setGroupWallpaper] = useState<string | null>(() => {
    return (groupId && localStorage.getItem(`group_wallpaper_${groupId}`)) || null;
  });
  const [showGroupWallpaperModal, setShowGroupWallpaperModal] = useState(false);

  const handleSelectGroupWallpaper = (url: string | null) => {
    setGroupWallpaper(url);
    if (groupId) {
      if (url) localStorage.setItem(`group_wallpaper_${groupId}`, url);
      else localStorage.removeItem(`group_wallpaper_${groupId}`);
    }
  };

  const bottomRef = useRef<HTMLDivElement>(null);
  const groupMsgsRef = useRef<HTMLDivElement>(null);
  const callPanelRef = useRef<GroupCallPanelHandle>(null);
  const groupCall = useGroupCall();

  const goBack = () => {
    // Ek hi back me pichhli screen (Messages list) par, wahi jagah jahan se aaye the
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === 'number' && idx > 0) navigate(-1);
    else navigate('/messages', { replace: true });
  };
  const handleBack = () => { goBack(); };

  // Group khula hai to naye message bhi padhe hue maane jaayein (Messages list me unread na dikhe)
  useEffect(() => {
    if (!group?.id || !user?.id) return;
    markGroupSeen(user.id, group.id);
    const gid = group.id; const uid = user.id;
    return () => markGroupSeen(uid, gid);
  }, [group?.id, user?.id, messages.length]);

  const currentMember = useMemo(() => {
    const found = members.find(member => member.user_id === user?.id);
    if (found) return found;
    if (group && user && (group.owner_id === user.id || group.id)) {
      return {
        group_id: group.id,
        user_id: user.id,
        role: (group.owner_id === user.id ? "owner" : "member") as GroupRole,
        can_send_messages: true,
        can_send_media: true,
        can_call: true,
        can_invite: true,
        joined_at: group.created_at,
        profile: myProfile,
      };
    }
    return undefined;
  }, [members, user, group, myProfile]);
  const canManage = currentMember?.role === 'owner' || currentMember?.role === 'admin';
  const profileMap = useMemo(() => new Map(members.map(member => [member.user_id, member.profile])), [members]);
  const activeTheme = useMemo(() => MESSENGER_THEMES.find(t => t.id === groupTheme) || MESSENGER_THEMES[0], [groupTheme]);

  const visibleMessages = useMemo(() => {
    const cleanList = messages.filter(m => !m.content?.startsWith('[GROUP_PENDING_APPROVAL]:'));
    const query = messageQuery.trim().toLowerCase();
    if (!query) return cleanList;
    return cleanList.filter(
      message =>
        message.content.toLowerCase().includes(query) ||
        (profileMap.get(message.sender_id)?.username || '').toLowerCase().includes(query)
    );
  }, [messageQuery, messages, profileMap]);

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return members
      .filter(member => member.user_id !== user?.id)
      .filter(
        member =>
          !q ||
          (member.profile?.username || '').toLowerCase().includes(q) ||
          (member.profile?.full_name || '').toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [mentionQuery, members, user?.id]);

  const load = useCallback(async () => {
    if (!groupId || !groupId.includes('-')) return;
    try {
      const [nextGroup, nextMembers, nextMessages] = await Promise.all([
        getGroup(groupId),
        getGroupMembers(groupId),
        getGroupMessages(groupId),
      ]);
      setGroup(nextGroup);
      setMembers(nextMembers);
      setMessages(nextMessages);
      try {
        if (nextGroup) {
          localStorage.setItem(`cached_group_${groupId}`, JSON.stringify(nextGroup));
          if (rawGroupId) localStorage.setItem(`cached_group_${rawGroupId}`, JSON.stringify(nextGroup));
        }
        if (nextMembers) {
          localStorage.setItem(`cached_group_members_${groupId}`, JSON.stringify(nextMembers));
          if (rawGroupId) localStorage.setItem(`cached_group_members_${rawGroupId}`, JSON.stringify(nextMembers));
        }
        if (nextMessages) {
          localStorage.setItem(`cached_group_messages_${groupId}`, JSON.stringify(nextMessages.slice(-50)));
          if (rawGroupId) localStorage.setItem(`cached_group_messages_${rawGroupId}`, JSON.stringify(nextMessages.slice(-50)));
        }
      } catch {}
      try {
        const [nextMedia, nextPinned] = await Promise.all([
          getGroupMedia(groupId),
          getGroupPinnedMessages(groupId),
        ]);
        setMediaItems(nextMedia);
        setPinnedMessages(nextPinned);
      } catch {
        setMediaItems([]);
        setPinnedMessages([]);
      }
      try {
        setPermissions(await getGroupPermissions(groupId));
      } catch {
        setPermissions(null);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load group');
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    if (groupId) {
      void load();
    }
  }, [groupId, load]);

  // Realtime call tracking
  useEffect(() => {
    if (!groupId || !groupId.includes('-')) return;
    void getActiveGroupCall(groupId).then(setActiveGroupCall).catch(() => {});
    const channel = supabase
      .channel('group-call-' + groupId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_calls', filter: 'group_id=eq.' + groupId }, () => {
        void getActiveGroupCall(groupId).then(setActiveGroupCall).catch(() => {});
      })
      .subscribe();
    return () => { void channel.unsubscribe(); };
  }, [groupId]);

  // Who is currently in the group call (shown before joining, like Messenger)
  const activeGroupCallId = activeGroupCall?.id;
  useEffect(() => {
    if (!activeGroupCallId) {
      setCallParticipants([]);
      return;
    }
    const refresh = () => {
      void getGroupCallParticipants(activeGroupCallId).then(setCallParticipants).catch(() => {});
    };
    refresh();
    const channel = supabase
      .channel('group-call-people-' + activeGroupCallId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_call_participants', filter: 'call_id=eq.' + activeGroupCallId }, refresh)
      .subscribe();
    return () => { void channel.unsubscribe(); };
  }, [activeGroupCallId]);

  // A call is only "running" while someone is actually connected to it. If nobody
  // is there (everyone hung up or closed the app), close the leftover DB row.
  useEffect(() => {
    setLiveCallUserIds(null);
    if (!activeGroupCallId) return;
    const callIdForCheck = activeGroupCallId;
    let staleTimer: number | undefined;
    const live = joinGroupCallLive(callIdForCheck, {
      onSync: ids => {
        if (ids.size > 0) {
          window.clearTimeout(staleTimer);
          setLiveCallUserIds(ids);
        } else {
          setLiveCallUserIds(prev => (prev && prev.size > 0 ? ids : prev));
        }
      },
      onReady: () => {
        window.clearTimeout(staleTimer);
        staleTimer = window.setTimeout(() => {
          if (live.readLive().size > 0) return;
          setLiveCallUserIds(new Set());
          void endGroupCall(callIdForCheck).catch(() => {});
        }, 6000);
      },
    });
    return () => { window.clearTimeout(staleTimer); live.release(); };
  }, [activeGroupCallId]);

  const callIsLive = !!activeGroupCall && !!liveCallUserIds && liveCallUserIds.size > 0;
  const liveParticipants = liveCallUserIds
    ? callParticipants.filter(p => liveCallUserIds.has(p.user_id))
    : [];

  // Realtime message updates
  useEffect(() => {
    if (!groupId || !groupId.includes('-')) return;
    const channel = supabase
      .channel('group-chat-' + groupId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_messages', filter: 'group_id=eq.' + groupId }, () => {
        void getGroupMessages(groupId).then(setMessages).catch(() => {});
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: 'group_id=eq.' + groupId }, () => {
        void getGroupMembers(groupId).then(setMembers).catch(() => {});
      })
      .subscribe();
    return () => { void channel.unsubscribe(); };
  }, [groupId]);

  // Auto-scroll on new messages. Group khulte hi pehli baar seedha neeche
  // (bina animation, paint se pehle) — upar dikha ke phir neeche kudna nahi.
  const initialScrollDoneRef = useRef(false);
  const pinnedRef = useChatBottomPin(groupMsgsRef, messages.length > 0, groupId, [messages.length]);
  useEffect(() => {
    if (!initialScrollDoneRef.current) {
      if (pinnedRef.current) initialScrollDoneRef.current = true;
      return;
    }
    const el = groupMsgsRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages.length, loading]);

  // Auto-join call if navigated with autoJoin=1
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('autoJoin') === '1' && group) {
      const callKind = (params.get('kind') as 'audio' | 'video') || 'audio';
      navigate(location.pathname, { replace: true, state: location.state });
      void groupCall.startCall(group.id, group.name, group.avatar_url, members, callKind);
    }
  }, [location.search, group, location.pathname, location.state, navigate, groupCall, members]);

  const handleStartCall = useCallback(async (kind: 'audio' | 'video') => {
    setShowInfo(false);
    toast.loading(`Starting group ${kind} call...`, { id: 'starting-call-toast', duration: 3000 });
    if (activeGroupCall && !callIsLive) {
      // Leftover row of a call nobody is in: close it so a fresh call starts
      await endGroupCall(activeGroupCall.id).catch(() => {});
      setActiveGroupCall(null);
    }
    try {
      if (callPanelRef.current) {
        await callPanelRef.current.startCall(kind);
        toast.dismiss('starting-call-toast');
      } else if (group) {
        await groupCall.startCall(group.id, group.name, group.avatar_url, members, kind);
        toast.dismiss('starting-call-toast');
      } else {
        toast.error('Group data load ho raha hai, please wait...', { id: 'starting-call-toast' });
      }
    } catch (err: any) {
      console.error('Call start failed:', err);
      // Fallback direct startCall attempt if callPanelRef failed
      if (group) {
        try {
          await groupCall.startCall(group.id, group.name, group.avatar_url, members, kind);
          toast.dismiss('starting-call-toast');
          return;
        } catch (fallbackErr: any) {
          console.error('Direct call start fallback failed:', fallbackErr);
        }
      }
      toast.error(err?.message || 'Call start nahi hui', { id: 'starting-call-toast' });
    }
  }, [group, groupCall, members, activeGroupCall, callIsLive]);

  // Member search for adding
  useEffect(() => {
    const query = memberQuery.trim();
    if (!query) { setMemberResults([]); return; }
    const timer = setTimeout(() => {
      const existingIds = members.map(m => m.user_id);
      searchGroupUsers(query, existingIds)
        .then(results => {
          setMemberResults(results);
        })
        .catch(() => setMemberResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [memberQuery, members]);

  const handleContentChange = (value: string) => {
    setContent(value);
    const atIndex = value.lastIndexOf('@');
    if (atIndex === -1) { setMentionQuery(null); return; }
    const prevChar = atIndex > 0 ? value[atIndex - 1] : ' ';
    if (/\s/.test(prevChar)) {
      const textAfter = value.slice(atIndex + 1);
      if (!/\s/.test(textAfter)) { setMentionQuery(textAfter); return; }
    }
    setMentionQuery(null);
  };

  const insertMention = (profile: Profile) => {
    const atIndex = content.lastIndexOf('@');
    if (atIndex === -1) return;
    setContent(content.slice(0, atIndex) + '@' + profile.username + ' ');
    setMentionQuery(null);
  };

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanContent = content.trim();
    if ((!cleanContent && !uploading) || !groupId || sending) return;
    setSending(true);
    try {
      await sendGroupMessage(groupId, cleanContent, replyTo?.id);
      setContent('');
      setReplyTo(null);
      setMentionQuery(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not send message');
    } finally {
      setSending(false);
    }
  };

  const handleQuickSendEmoji = async (emojiToSend: string) => {
    if (!groupId || sending) return;
    setSending(true);
    try {
      await sendGroupMessage(groupId, emojiToSend);
      await load();
    } catch {
      toast.error('Could not send reaction');
    } finally {
      setSending(false);
    }
  };

  // Select karte hi group me turant dikhe, upar 1-100% count chale (WhatsApp jaisa)
  const [pendingMedia, setPendingMedia] = useState<PendingMedia[]>([]);

  const runPendingUpload = async (item: PendingMedia) => {
    if (!groupId) return;
    const setProgress = (p: number) => {
      const pct = Math.max(1, Math.min(100, Math.round(p)));
      setPendingMedia(prev => prev.map(m => (m.id === item.id ? { ...m, progress: Math.max(m.progress, pct), status: 'uploading' } : m)));
      notifySendingProgress(item, pct, 'uploading');
    };
    setProgress(1);
    try {
      const sent = await sendGroupFileMessage(groupId, item.file, setProgress);
      rememberPosterForUrl(item, String(sent?.content || '').split('\n').pop()?.trim());
      setProgress(100);
      await load();
      setPendingMedia(prev => prev.filter(m => m.id !== item.id));
      notifySendingProgress(item, 100, 'complete');
      setTimeout(() => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); }, 4000);
    } catch (error) {
      console.error('Group file upload failed:', error);
      setPendingMedia(prev => prev.map(m => (m.id === item.id ? { ...m, status: 'failed' } : m)));
      notifySendingProgress(item, item.progress, 'error');
    }
  };

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !groupId) return;
    const item = createPendingMedia(file);
    setPendingMedia(prev => [...prev, item]);
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }));
    void runPendingUpload(item);
  };

  const handleReaction = async (message: GroupMessage, reaction: string) => {
    const mine = message.reactions?.find(item => item.user_id === user?.id);
    try {
      await toggleGroupReaction(message.id, reaction, mine);
      setReactionMessage(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Reaction update failed');
    }
  };

  const handleAdd = async (profile: Profile) => {
    if (!groupId) return;
    try {
      await addGroupMember(groupId, profile.user_id);
      const adderName = user?.username || (user as any)?.user_metadata?.username || currentMember?.profile?.username || "Admin";
      const targetName = profile.username || profile.full_name || "Member";
      const adderId = user?.id || "";
      const targetId = profile.user_id;

      try {
        const key = `group_added_by_${groupId}`;
        const existing = JSON.parse(localStorage.getItem(key) || "{}");
        existing[targetId] = adderName;
        localStorage.setItem(key, JSON.stringify(existing));
      } catch {}

      try {
        await sendGroupMessage(groupId, `[GROUP_MEMBER_ADDED]:${adderName}:${targetName}:${adderId}:${targetId}`);
      } catch {}

      setMemberQuery('');
      await load();
      toast.success(profile.username + ' added');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not add member');
    }
  };

  const handlePermissionChange = async (key: keyof GroupPermissions, value: 'everyone' | 'admins') => {
    if (!groupId) return;
    const next = {
      ...(permissions || {
        group_id: groupId,
        edit_info: 'all',
        send_messages: 'all',
        add_members: 'everyone',
        updated_at: new Date().toISOString(),
      }),
      [key]: value,
    };
    setPermissions(next as GroupPermissions);
    try {
      await updateGroupPermissions(groupId, { [key]: value });
      toast.success('Permissions updated');
    } catch (error) {
      console.error('Failed to update permissions:', error);
    }
  };

  const copyInvite = async () => {
    if (!group) return;
    const link = groupInviteShareUrl(group.invite_token);
    try {
      await navigator.clipboard.writeText(link);
      toast.success('Invite link copied');
    } catch {
      toast.error('Could not copy invite link');
    }
  };

  const currentGroup: Group = group || {
    id: groupId || rawGroupId || "",
    name: "Group Chat",
    description: "",
    avatar_url: null,
    invite_token: "",
    owner_id: "",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  if (!loading && !group && (!groupId || !rawGroupId)) {
    return (
      <MobileLayout hideHeader hideNav>
        <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 p-6 text-center">
          <Users className="h-12 w-12 text-muted-foreground" />
          <p className="font-medium">Group unavailable</p>
          <Button onClick={() => navigate('/chat')}>Back to messages</Button>
        </div>
      </MobileLayout>
    );
  }

  return (
    <MobileLayout hideHeader hideNav noScroll>
      <style>{`
        /* ── Light theme (default) ── */
        .group-chat-wrap {
          --ov1: rgba(17,12,40,.04);
          --ov2: rgba(17,12,40,.06);
          --ov3: rgba(17,12,40,.10);
          --bg: #f8f7fb;
          --s1: #ffffff;
          --s2: #e4e0f2;
          --ink: #16121f;
          --mute: #6f6a80;
          --line: rgba(17,12,40,.09);
          --pink: #e11d48;
          --vio: #7c5cff;
          --green: #12a67d;
          --grad: linear-gradient(135deg,#FF3D7F,#7C5CFF);
          background: var(--bg);
          color: var(--ink);
          font-family: "Bricolage Grotesque", system-ui, -apple-system, "Segoe UI", sans-serif;
          height: 100%;
          display: flex;
          flex-direction: column;
          position: relative;
        }
        /* ── Dark theme ── */
        .dark .group-chat-wrap {
          --ov1: rgba(255,255,255,.06);
          --ov2: rgba(255,255,255,.07);
          --ov3: rgba(255,255,255,.12);
          --bg: #0E0820;
          --s1: #1A1233;
          --s2: #2A2050;
          --ink: #F7F3FF;
          --mute: #A99FD2;
          --line: rgba(255,255,255,.09);
          --pink: #FF3D7F;
          --vio: #7C5CFF;
          --green: #22D3A0;
        }
        .group-chat-wrap .chh {
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: calc(var(--pg-status-bar, 0px) + 12px) 14px 12px;
          height: calc(64px + var(--pg-status-bar, 0px));
          background: transparent !important;
          border: none !important;
          box-shadow: none !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          z-index: 30;
          pointer-events: auto;
        }
        .group-chat-wrap .back {
          width: 40px;
          height: 40px;
          border-radius: 14px;
          background: var(--ov2);
          display: grid;
          place-items: center;
          flex: none;
          color: var(--ink);
          border: 0;
          cursor: pointer;
          transition: transform .15s, background .15s;
        }
        .group-chat-wrap .back:active {
          transform: scale(.92);
          background: var(--ov3);
        }
        .group-chat-wrap .t {
          flex: 1;
          min-width: 0;
          text-align: left;
        }
        .group-chat-wrap .t b {
          display: block;
          font-size: 16px;
          font-weight: 800;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--ink);
        }
        .group-chat-wrap .t small {
          color: var(--mute);
          font-size: 12px;
        }
        .group-chat-wrap .head-action-btn {
          width: 38px;
          height: 38px;
          border-radius: 50%;
          background: var(--ov1);
          border: 1px solid var(--line);
          display: grid;
          place-items: center;
          color: var(--ink);
          cursor: pointer;
          transition: background .15s, color .15s, transform .15s;
          flex-shrink: 0;
        }
        .group-chat-wrap .head-action-btn:hover {
          background: rgba(255,61,127,.2);
          color: #fff;
          border-color: rgba(255,61,127,.4);
        }
        .group-chat-wrap .head-action-btn:active {
          transform: scale(.9);
        }
        .group-chat-wrap #group-msgs {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
          padding: 68px 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          background-image: radial-gradient(var(--ov1) 1.2px, transparent 1.4px);
          background-size: 20px 20px;
        }
        .group-chat-wrap .tm {
          align-self: center;
          font-size: 11.5px;
          font-weight: 600;
          color: var(--mute);
          margin: 6px 0 8px;
          padding: 4px 14px;
          border-radius: 99px;
          background: var(--ov2);
        }
        .group-chat-wrap .send-bar {
          display: flex;
          align-items: flex-end;
          gap: 8px;
          padding: 10px 12px;
          background: rgba(255,255,255,.92);
          border-top: 1px solid var(--line);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          flex-shrink: 0;
          z-index: 20;
        }
        .group-chat-wrap .send-bar input {
          flex: 1;
          min-width: 0;
          height: 44px;
          background: var(--ov2);
          border: 1px solid var(--line);
          border-radius: 99px;
          padding: 0 16px;
          font-size: 14.5px;
          outline: 0;
          color: var(--ink);
        }
        .group-chat-wrap .send-bar input:focus {
          border-color: var(--pink);
        }
        .group-chat-wrap .send-btn {
          width: 44px;
          height: 44px;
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
        .group-chat-wrap .send-btn:active {
          transform: scale(.9);
        }
        .group-chat-wrap .chat-composer-input {
          display: block;
          width: 100%;
          min-height: 44px;
          resize: none;
          border-radius: 22px;
          background: var(--ov2);
          border: 1px solid var(--line);
          color: var(--ink);
          -webkit-text-fill-color: var(--ink);
          caret-color: var(--pink);
          padding: 11px 16px;
          font-size: 14.5px;
          line-height: 20px;
          outline: 0;
          white-space: pre-wrap;
          word-break: break-word;
        }
        .group-chat-wrap .chat-composer-input::placeholder {
          color: var(--mute);
          -webkit-text-fill-color: var(--mute);
        }
        .group-chat-wrap .chat-composer-input:focus {
          border-color: var(--pink);
        }
        .group-chat-wrap .tool-btn {
          width: 40px;
          height: 40px;
          border-radius: 50%;
          background: var(--ov1);
          display: grid;
          place-items: center;
          color: var(--mute);
          border: 0;
          cursor: pointer;
          transition: transform .15s, color .15s, background .15s;
          flex-shrink: 0;
        }
        .group-chat-wrap .tool-btn:hover {
          color: var(--pink);
          background: rgba(255,61,127,.15);
        }
        .group-chat-wrap .tool-btn:active {
          transform: scale(.9);
        }

        /* ===== New Pixelgram design (HTML) — sirf look, kaam same ===== */
        .dark .group-chat-wrap { --bg:#0b0a12; --s1:#1e1c2e; --s2:#1b1929; --mute:#8f8da6; --line:#2a2640; --grad:linear-gradient(110deg,#f0449a,#8b4cf0); }
        .group-chat-wrap { font-family:"Plus Jakarta Sans",system-ui,-apple-system,sans-serif; }
        .dark .group-chat-wrap:not([style*="background-image"]) { background:radial-gradient(80% 30% at 50% 0,rgba(110,60,200,.2),transparent),#0b0a12; }
        .dark .group-chat-wrap .chh { background:rgba(18,16,30,.85) !important; backdrop-filter:blur(14px) !important; -webkit-backdrop-filter:blur(14px) !important; box-shadow:0 6px 20px rgba(0,0,0,.3) !important; }
        .group-chat-wrap .back, .group-chat-wrap .head-action-btn, .group-chat-wrap .tool-btn { width:40px; height:40px; border-radius:50%; border:0; }
        .dark .group-chat-wrap .back, .dark .group-chat-wrap .head-action-btn, .dark .group-chat-wrap .tool-btn { background:#1b1929; color:#c2bfdc; }
        .group-chat-wrap .back:active, .group-chat-wrap .head-action-btn:active, .group-chat-wrap .tool-btn:active { transform:scale(.86); }
        .group-chat-wrap .t b { font-weight:700; letter-spacing:-.2px; }
        .dark .group-chat-wrap .t small.on { color:#7be0a4; }
        .dark .group-chat-wrap #group-msgs { background-image:none; }
        .group-chat-wrap .tm { font-size:11px; padding:2px 10px; border-radius:1rem; }
        .dark .group-chat-wrap .tm { background:#15131f; color:#8f8da6; }
        .dark .group-chat-wrap .send-bar { background:rgba(14,12,24,.9); border-top:0; }
        .group-chat-wrap .send-bar input, .group-chat-wrap .chat-composer-input { border-width:1.5px; border-radius:24px; }
        .dark .group-chat-wrap .send-bar input, .dark .group-chat-wrap .chat-composer-input { background:#161425; border-color:#2a2640; }
        .group-chat-wrap .send-bar input:focus, .group-chat-wrap .chat-composer-input:focus { border-color:#e0457a; box-shadow:0 0 0 3px rgba(224,69,122,.15); }
        .group-chat-wrap .send-btn { background:linear-gradient(110deg,#f0449a,#8b4cf0); box-shadow:0 6px 16px rgba(224,69,122,.4); }
        .group-chat-wrap .send-btn:active { transform:scale(.85); }
      `}</style>
      <div
        className="group-chat-wrap"
        style={
          groupWallpaper
            ? {
                backgroundImage: `url(${groupWallpaper})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
              }
            : undefined
        }
      >
        {/* CHAT HEADER */}
        <header className="chh">
          <button
            type="button"
            onClick={handleBack}
            className="back"
            aria-label="Back"
            title="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Center: Tap to open Messenger Group Details */}
          <button
            type="button"
            onClick={() => setShowInfo(true)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer border-0 bg-transparent hover:opacity-90 transition-opacity"
          >
            <Avatar profile={currentGroup.avatar_url ? ({ avatar_url: currentGroup.avatar_url, username: currentGroup.name } as Profile) : null} size="w-10 h-10 ring-2 ring-[#FF3D7F]/30" />
            <div className="t">
              <b>{currentGroup.name}</b>
              <small>
                {members.length} {members.length === 1 ? 'member' : 'members'}
              </small>
            </div>
          </button>

          {activeGroupCall && callIsLive && !(groupCall.active && groupCall.groupId === currentGroup.id) ? (
            /* Call running in this group: replace call buttons with Join */
            <div className="flex shrink-0 items-center gap-1.5">
            {liveParticipants.length > 0 && (
              <div className="flex -space-x-2" title={liveParticipants.map(p => p.profile?.username || p.profile?.full_name || 'Member').join(', ')}>
                {liveParticipants.slice(0, 3).map(p => (
                  <Avatar key={p.user_id} profile={p.profile} size="w-6 h-6 ring-2 ring-background" />
                ))}
                {liveParticipants.length > 3 && (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-700 text-[10px] font-semibold text-white ring-2 ring-background">
                    +{liveParticipants.length - 3}
                  </span>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => void handleStartCall(activeGroupCall.kind)}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-emerald-500/30 transition-colors hover:bg-emerald-700"
              aria-label={activeGroupCall.kind === 'video' ? 'Join video call' : 'Join call'}
            >
              {activeGroupCall.kind === 'video' ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
              {activeGroupCall.kind === 'video' ? 'Join video call' : 'Join call'}
            </button>
            </div>
          ) : (
            <>
            {/* Call button 📞 */}
            <button
              type="button"
              onClick={() => {
                if (groupCall.active && groupCall.groupId === currentGroup.id) {
                  groupCall.setMinimized(false);
                } else {
                  void handleStartCall('audio');
                }
              }}
              className={`head-action-btn transition-all ${
                (groupCall.active && groupCall.groupId === currentGroup.id) || (callIsLive && activeGroupCall?.kind === 'audio')
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500 animate-pulse'
                  : ''
              }`}
              aria-label="Audio call"
              title={groupCall.active && groupCall.groupId === currentGroup.id ? "Return to call" : "Start audio call"}
            >
              <Phone className="w-4.5 h-4.5" />
            </button>

            {/* Video button 📹 */}
            <button
              type="button"
              onClick={() => {
                if (groupCall.active && groupCall.groupId === currentGroup.id) {
                  groupCall.setMinimized(false);
                } else {
                  void handleStartCall('video');
                }
              }}
              className={`head-action-btn transition-all ${
                (groupCall.active && groupCall.groupId === currentGroup.id && groupCall.kind === 'video') || (callIsLive && activeGroupCall?.kind === 'video')
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500 animate-pulse'
                  : ''
              }`}
              aria-label="Video call"
              title={groupCall.active && groupCall.groupId === currentGroup.id ? "Return to call" : "Start video call"}
            >
              <Video className="w-4.5 h-4.5" />
            </button>
            </>
          )}
        </header>

        {/* IN-CONVERSATION SEARCH BAR */}
        {showMessageSearch && (
          <div className="flex items-center gap-2 border-b border-border bg-card/85 backdrop-blur-md px-3 py-2 animate-in slide-in-from-top-2 duration-150 shrink-0">
            <GlassSearch
              autoFocus
              value={messageQuery}
              onChange={e => setMessageQuery(e.target.value)}
              placeholder="Search in conversation..."
            />
            <button
              type="button"
              onClick={() => { setShowMessageSearch(false); setMessageQuery(''); }}
              className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground"
              aria-label="Close search"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* GROUP CALL CONTROLLER */}
        <GroupCallPanel
          ref={callPanelRef}
          groupId={currentGroup.id}
          groupName={currentGroup.name}
          groupAvatarUrl={currentGroup.avatar_url}
          members={members}
        />

        {/* ACTIVE CALL BANNER */}
        {(groupCall.active && groupCall.groupId === currentGroup.id) ? (
          <div
            onClick={() => groupCall.setMinimized(false)}
            className="z-10 flex shrink-0 items-center justify-between gap-3 border-b border-emerald-500/30 bg-emerald-950/70 px-3.5 py-2 backdrop-blur text-emerald-200 animate-in fade-in slide-in-from-top-2 duration-200 cursor-pointer hover:bg-emerald-950/85 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="relative flex h-3 w-3 items-center justify-center shrink-0">
                <span className="absolute h-3 w-3 rounded-full bg-emerald-400 animate-ping opacity-75" />
                <span className="relative h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-100 truncate">
                  Group {groupCall.kind === 'video' ? 'video' : 'audio'} call active
                </p>
                <p className="text-[11px] text-emerald-300/80 truncate">
                  In progress ({Math.floor(groupCall.elapsedSeconds / 60)}:{(groupCall.elapsedSeconds % 60).toString().padStart(2, '0')}) · Tap to return
                </p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => groupCall.setMinimized(false)}
              className="h-7.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs px-3.5 shadow-sm shadow-emerald-500/30 shrink-0"
            >
              Return to Call
            </Button>
          </div>
        ) : null}

        {/* MESSAGES LIST */}
        <div
          id="group-msgs"
          ref={groupMsgsRef}
          className="bg-transparent"
        >
          <div className="tm">
            Messages in this group are visible only to its members.
          </div>

          {visibleMessages.map((message, messageIndex) => {
            if (message.content && message.content.startsWith("[GROUP_MEMBER_ADDED]:")) {
              const parts = message.content.split(":");
              const adderName = parts[1] || "Someone";
              const targetName = parts[2] || "a member";
              return (
                <div key={message.id} className="w-full flex justify-center my-3 px-4 select-none">
                  <div className="text-[12px] font-medium text-muted-foreground/90 bg-muted/70 dark:bg-zinc-800/60 border border-border px-4 py-1.5 rounded-full backdrop-blur-md flex items-center gap-2 shadow-xs">
                    <UserPlus className="w-3.5 h-3.5 text-[#FF3D7F] shrink-0" />
                    <span>
                      <strong className="text-foreground font-semibold">@{adderName}</strong> added <strong className="text-[#FF3D7F] font-semibold">@{targetName}</strong>
                    </span>
                  </div>
                </div>
              );
            }

            if (message.content && message.content.startsWith("[GROUP_SYSTEM]:")) {
              const text = message.content.replace("[GROUP_SYSTEM]:", "").trim();
              return (
                <div key={message.id} className="w-full flex justify-center my-3 px-4 select-none">
                  <div className="text-[12px] font-medium text-muted-foreground/90 bg-muted/70 dark:bg-zinc-800/60 border border-border px-4 py-1.5 rounded-full backdrop-blur-md flex items-center gap-2 shadow-xs">
                    <UserPlus className="w-3.5 h-3.5 text-[#FF3D7F] shrink-0" />
                    <span>{text}</span>
                  </div>
                </div>
              );
            }

            const mine = message.sender_id === user?.id;
            const sender = profileMap.get(message.sender_id);
            const replied = message.reply_to_id ? messages.find(item => item.id === message.reply_to_id) : null;
            const displayName = nicknames[message.sender_id] || sender?.username || 'Member';
            const isSingleEmoji = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic})$/u.test(message.content.trim());

            return isCallEventMessage(message.content) ? (
                <div key={message.id} className="w-full flex justify-center">
                  <CallMessageCard
                    content={message.content}
                    timestamp={message.created_at}
                    isMe={mine}
                    isGroup={true}
                    onCallBack={(k) => { void handleStartCall(k); }}
                  />
                </div>
              ) : (
                <div key={message.id} className={'group flex items-end gap-2 ' + (mine ? 'justify-end' : 'justify-start')}>
                  {!mine && <Avatar profile={sender} size="w-7 h-7" />}
                  <div className={cn("relative flex flex-col max-w-[78%] sm:max-w-[70%]", mine ? "items-end" : "items-start")}>
                    {!mine && <p className="mb-1 px-2 text-[11px] font-semibold text-[#FF3D7F]">{displayName}</p>}

                    {isSingleEmoji ? (
                    <div id={'group-message-' + message.id} className="text-4xl py-1 px-2 select-none">
                      {message.content.trim()}
                    </div>
                  ) : (
                    <>
                      {(() => {
                        const shareInfo = parseSharedContent(message.content);
                        if (shareInfo) {
                          return (
                            <div
                              id={"group-message-" + message.id}
                              className="w-fit max-w-full text-sm"
                            >
                              <InstagramSharedCard shareInfo={shareInfo} isMe={mine} />
                            </div>
                          );
                        }
                        if (isMediaMessage(message.content)) {
                          return (
                            <div id={"group-message-" + message.id} className="py-0.5">
                              <ChatMediaRenderer
                                content={message.content}
                                isMe={mine}
                                activeBubbleClass={activeTheme.bubble}
                                onOpenMedia={(url, type) => {
                                  if (type === 'photo') {
                                    setPhotoViewerSrc(url);
                                  } else {
                                    window.open(url, '_blank');
                                  }
                                }}
                              />
                            </div>
                          );
                        }
                        return (
                          <div
                            id={"group-message-" + message.id}
                            onClick={() => setSelectedMsgTimeId(prev => prev === message.id ? null : message.id)}
                            className={cn(
                              "w-fit max-w-full px-4 py-2 rounded-[20px] text-[15px] leading-snug shadow-2xs transition-all cursor-pointer select-text",
                              mine
                                ? cn("rounded-br-[4px] text-white", activeTheme.bubble)
                                : "bg-muted text-foreground rounded-bl-[4px] border border-border shadow-2xs"
                            )}
                          >
                            {replied && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  document.getElementById("group-message-" + replied.id)?.scrollIntoView({ behavior: "smooth", block: "center" });
                                }}
                                className={cn(
                                  "mb-1.5 block w-full rounded border-l-2 px-2 py-1 text-left text-xs",
                                  mine
                                    ? "border-primary-foreground/60 bg-primary-foreground/10 text-white"
                                    : "border-primary bg-background/50 text-foreground"
                                )}
                              >
                                <span className="block font-medium">Reply</span>
                                <span className="block truncate opacity-75">{replied.content}</span>
                              </button>
                            )}
                            <div className="whitespace-pre-wrap break-words [word-break:break-word] select-text">
                              {renderMessageContent(message.content, mine, myProfile?.username)}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Show exact timestamp on tap */}
                      {selectedMsgTimeId === message.id && (
                        <div className="text-[10px] text-muted-foreground/80 px-1 pt-0.5 select-none animate-in fade-in duration-150">
                          {new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          {message.edited_at && " (edited)"}
                        </div>
                      )}

                      {/* Group message status for latest sent message */}
                      {mine && messageIndex === visibleMessages.length - 1 && selectedMsgTimeId !== message.id && (
                        <div className="text-[11px] text-muted-foreground/80 font-medium pr-1 pt-0.5 select-none">
                          Sent
                        </div>
                      )}
                    </>
                  )}

                  {(message.reactions?.length || 0) > 0 && (
                    <div className="-mt-2 ml-2 flex w-fit gap-1 rounded-full border border-border bg-card px-1.5 py-0.5 text-xs shadow-sm">
                      {message.reactions?.map(reaction => (
                        <span key={reaction.user_id}>{reaction.reaction}</span>
                      ))}
                    </div>
                  )}

                  {reactionMessage === message.id && (
                    <div className="absolute bottom-full right-0 z-10 mb-1 flex gap-1 rounded-full border border-border bg-card p-1 shadow-xl animate-in zoom-in-95">
                      {REACTIONS.map(reaction => (
                        <button
                          type="button"
                          key={reaction}
                          onClick={() => void handleReaction(message, reaction)}
                          className="rounded-full p-1.5 text-base hover:bg-muted active:scale-125 transition-transform"
                        >
                          {reaction}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="mt-0.5 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => setReplyTo(message)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted"
                      aria-label="Reply"
                    >
                      <Reply className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReactionMessage(reactionMessage === message.id ? null : message.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted"
                      aria-label="React"
                    >
                      <Smile className="h-3.5 w-3.5" />
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => void (message.id ? pinGroupMessage(group.id, message.id).then(load).catch(error => toast.error(error.message)) : null)}
                        className="rounded p-1 text-muted-foreground hover:bg-muted"
                        aria-label="Pin"
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {pendingMedia.map(item => (
            <PendingMediaBubble key={item.id} item={item} onRetry={it => void runPendingUpload(it)} />
          ))}
          <div ref={bottomRef} />
        </div>

        {/* MENTIONS SUGGESTION POPUP */}
        {mentionSuggestions.length > 0 && (
          <div className="z-20 border-t border-border bg-card p-2 shadow-lg">
            <div className="flex gap-2 overflow-x-auto">
              {mentionSuggestions.map(member => (
                <button
                  type="button"
                  key={member.user_id}
                  onClick={() => member.profile && insertMention(member.profile)}
                  className="flex items-center gap-2 rounded-full border border-border px-3 py-1 hover:bg-muted shrink-0 text-xs font-medium"
                >
                  <Avatar profile={member.profile} size="w-5 h-5" />
                  <span>@{member.profile?.username}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* REPLY PREVIEW BAR */}
        {replyTo && (
          <div className="z-20 flex items-center justify-between border-t border-border bg-muted/60 px-3 py-2 text-xs">
            <div className="min-w-0 flex-1 truncate pr-2">
              <span className="font-semibold text-primary">
                Replying to @{profileMap.get(replyTo.sender_id)?.username || 'Member'}:{' '}
              </span>
              <span className="text-muted-foreground truncate">{replyTo.content}</span>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="rounded p-1 hover:bg-muted text-muted-foreground"
              aria-label="Cancel reply"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* BOTTOM MESSAGE INPUT BAR (Always-Visible Send Button & Quick Emoji) */}
        <form
          onSubmit={e => {
            e.preventDefault();
            if (content.trim() || uploading) {
              void handleSend(e);
            } else {
              void handleQuickSendEmoji(groupEmoji);
            }
          }}
          className="send-bar"
        >
          <label
            className="tool-btn"
            title="Attach file"
          >
            <Paperclip className="h-5 w-5" />
            <input type="file" className="hidden" onChange={handleFile} />
          </label>
          <div className="relative flex-1 min-w-0">
            <ChatComposerInput
              value={content}
              onChange={handleContentChange}
              placeholder="Type a message..."
              maxLength={2000}
            />
          </div>
          {/* Quick Emoji Button */}
          <button
            type="button"
            onClick={() => void handleQuickSendEmoji(groupEmoji)}
            className="tool-btn text-xl select-none"
            title={`Send ${groupEmoji}`}
          >
            {groupEmoji}
          </button>
          {/* Always Visible Send Button */}
          <button
            type="submit"
            className={`send-btn transition-transform ${
              content.trim() || uploading ? "opacity-100" : "opacity-75"
            }`}
            disabled={sending || uploading}
            title="Send message"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>

        {/* 5. MESSENGER GROUP SETTINGS MODAL / PAGE (Exact Replica of Video 00:09) */}
        <MessengerGroupSettings
          isOpen={showInfo}
          onClose={() => setShowInfo(false)}
          group={group || currentGroup}
          members={members}
          currentMember={currentMember}
          pinnedMessages={pinnedMessages}
          mediaItems={mediaItems}
          permissions={permissions}
          messages={messages}
          onStartCall={handleStartCall}
          onUpdateGroup={async updates => {
            if (!groupId) return;
            await updateGroup(groupId, updates);
            setGroup(curr => (curr ? { ...curr, ...updates } : curr));
          }}
          onAvatarUpload={async file => {
            if (!groupId) return;
            const url = await uploadGroupAvatar(groupId, file);
            setGroup(curr => (curr ? { ...curr, avatar_url: url } : curr));
            toast.success('Group photo updated');
          }}
          onAddMember={handleAdd}
          onRemoveMember={async userId => {
            if (!groupId) return;
            await removeGroupMember(groupId, userId);
            await load();
            toast.success('Member removed');
          }}
          onUpdateMemberRole={async (userId, newRole) => {
            if (!groupId) return;
            await updateGroupMemberRole(groupId, userId, newRole);
            await load();
          }}
          onPermissionChange={handlePermissionChange}
          onUnpinMessage={async messageId => {
            await unpinGroupMessage(messageId);
            await load();
            toast.success('Message unpinned');
          }}
          onLeaveGroup={async () => {
            if (!groupId) return;
            await leaveGroup(groupId);
            navigate('/chat');
          }}
          onCopyInvite={copyInvite}
          onJumpToMessage={id => {
            document.getElementById('group-message-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
          onStartSearch={() => {
            setShowMessageSearch(true);
          }}
          groupTheme={groupTheme}
          onThemeChange={key => {
            setGroupTheme(key);
            if (groupId) localStorage.setItem(`group_theme_${groupId}`, key);
            toast.success('Theme updated');
          }}
          groupEmoji={groupEmoji}
          onEmojiChange={emoji => {
            setGroupEmoji(emoji);
            if (groupId) localStorage.setItem(`group_emoji_${groupId}`, emoji);
            toast.success(`Quick reaction set to ${emoji}`);
          }}
          nicknames={nicknames}
          onNicknameChange={(userId, nick) => {
            setNicknames(prev => {
              const updated = { ...prev };
              if (nick) updated[userId] = nick;
              else delete updated[userId];
              if (groupId) localStorage.setItem(`group_nicknames_${groupId}`, JSON.stringify(updated));
              return updated;
            });
            const gid = group?.id;
            if (gid) {
              saveGroupNickname(gid, userId, nick).catch(err => {
                console.error('Nickname save failed:', err);
                toast.error('Nickname sabke liye save nahi hua');
              });
            }
          }}
          memberQuery={memberQuery}
          setMemberQuery={setMemberQuery}
          memberResults={memberResults}
          messages={messages}
          groupNumericUid={groupNumericUid}
          groupWallpaper={groupWallpaper}
          onWallpaperChange={handleSelectGroupWallpaper}
        />
      </div>
            <ChatWallpaperModal
          open={showGroupWallpaperModal}
          onOpenChange={setShowGroupWallpaperModal}
          currentWallpaper={groupWallpaper}
          onSelectWallpaper={handleSelectGroupWallpaper}
          title="Group Wallpaper (ग्रुप बैकग्राउंड फोटो)"
        />
        <PhotoViewer
          open={!!photoViewerSrc}
          src={photoViewerSrc || ''}
          alt="Chat photo"
          onClose={() => setPhotoViewerSrc(null)}
        />
      </MobileLayout>
  );
};

export default GroupChatPage;
