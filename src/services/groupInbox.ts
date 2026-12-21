// Messages list me group ka aakhri message, time aur unread count.
import { supabase } from '@/db/supabase';
import { decryptText } from '@/services/e2ee';
import { phonePreview } from '@/services/api';

export interface GroupPreview {
  content: string;
  senderId: string;
  senderName: string;
  createdAt: string;
  unread: number;
}

const seenKey = (userId: string, groupId: string) => `group_seen_${userId}_${groupId}`;

export function getGroupSeen(userId: string, groupId: string): string | null {
  try { return localStorage.getItem(seenKey(userId, groupId)); } catch { return null; }
}

/** Group khola = ab tak ke sab message padh liye */
export function markGroupSeen(userId: string | null | undefined, groupId: string | null | undefined) {
  if (!userId || !groupId) return;
  try { localStorage.setItem(seenKey(userId, groupId), new Date().toISOString()); } catch { /* ignore */ }
}

const nameCache = new Map<string, string>();
async function senderName(userId: string): Promise<string> {
  const hit = nameCache.get(userId);
  if (hit) return hit;
  const { data } = await supabase.from('profiles').select('full_name, username').eq('user_id', userId).maybeSingle();
  const row = data as { full_name?: string | null; username?: string | null } | null;
  const name = (row?.full_name || row?.username || 'Member').split(' ')[0];
  nameCache.set(userId, name);
  return name;
}

function previewText(raw: string): string {
  const text = (raw || '').trim();
  if (!text) return '📎 Attachment';
  if (text.startsWith('[UNSENT]:')) return 'Message unsent';
  if (text.includes('#e2ee=')) return phonePreview(text);
  return text.replace(/\s+/g, ' ');
}

export async function loadGroupPreview(userId: string, groupId: string): Promise<GroupPreview | null> {
  const { data } = await supabase
    .from('group_messages')
    .select('id, content, sender_id, created_at, deleted_at')
    .eq('group_id', groupId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  const row = data as { content?: string; sender_id?: string; created_at?: string; deleted_at?: string | null } | null;
  if (!row?.created_at) return null;

  let seen = getGroupSeen(userId, groupId);
  if (!seen) {
    // Pehli baar: purane message unread na ginein
    try { localStorage.setItem(seenKey(userId, groupId), row.created_at); } catch { /* ignore */ }
    seen = row.created_at;
  }
  let unread = 0;
  if (row.sender_id !== userId && new Date(row.created_at).getTime() > new Date(seen).getTime()) {
    const { count } = await supabase
      .from('group_messages')
      .select('id', { count: 'exact', head: true })
      .eq('group_id', groupId)
      .neq('sender_id', userId)
      .gt('created_at', seen);
    unread = count || 0;
  }

  const content = row.deleted_at ? 'Message deleted' : previewText(await decryptText(row.content, (row as { id?: string }).id));
  const name = row.sender_id === userId ? 'You' : await senderName(row.sender_id || '').catch(() => 'Member');
  return { content, senderId: row.sender_id || '', senderName: name, createdAt: row.created_at, unread };
}
