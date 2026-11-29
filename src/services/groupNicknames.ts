import { supabase } from '@/db/supabase';

// Group nicknames sab members ke liye ek jaisi hoti hain (Messenger jaisa),
// isliye ye database table group_nicknames me save hoti hain.
export async function fetchGroupNicknames(groupId: string): Promise<Record<string, string> | null> {
  const { data, error } = await supabase
    .from('group_nicknames')
    .select('user_id, nickname')
    .eq('group_id', groupId);
  if (error) {
    console.warn('group_nicknames load failed:', error.message);
    return null;
  }
  const map: Record<string, string> = {};
  for (const row of (data || []) as { user_id: string; nickname: string }[]) {
    if (row.nickname) map[row.user_id] = row.nickname;
  }
  return map;
}

export async function saveGroupNickname(groupId: string, userId: string, nickname: string): Promise<void> {
  const nick = nickname.trim().slice(0, 20);
  if (!nick) {
    const { error } = await supabase.from('group_nicknames').delete().eq('group_id', groupId).eq('user_id', userId);
    if (error) throw error;
    return;
  }
  const { error } = await supabase
    .from('group_nicknames')
    .upsert({ group_id: groupId, user_id: userId, nickname: nick, updated_at: new Date().toISOString() }, { onConflict: 'group_id,user_id' });
  if (error) throw error;
}
