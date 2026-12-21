import { supabase } from '@/db/supabase';
import { createNotification, sendPushTo } from '@/services/api';
import { decryptRows, encryptForGroup, ENCRYPTED_PREVIEW, isEncrypted, lockMediaFile, shareGroupKeys, withMediaKey } from '@/services/e2ee';
import { getGroupNumericUid, resolveGroupId } from '@/services/groupUid';
import type { Profile } from '@/types/types';
import type { Group, GroupMember, GroupMedia, GroupMessage, GroupMessageReaction, GroupPinnedMessage, GroupPermissions, GroupRole, GroupSummary, GroupCall, GroupCallParticipant } from '@/types/groups';

function phonePreview(text: string): string {
  return text.length > 80 ? text.slice(0, 77) + '...' : text;
}

interface GroupMemberRow extends Omit<GroupMember, 'profile'> { profile?: Profile | null }

function throwIfError(error: { message?: string } | null) {
  if (error) throw new Error(error.message || 'Group request failed');
}

export async function createGroup(name: string, description: string, avatarUrl = ''): Promise<string> {
  const { data, error } = await supabase.rpc('create_group', {
    p_name: name.trim(),
    p_description: description.trim() || null,
    p_avatar_url: avatarUrl.trim() || null,
  });
  throwIfError(error);
  if (!data) throw new Error('Group could not be created');
  return data as string;
}

export async function getMyGroups(userId: string): Promise<GroupSummary[]> {
  const { data, error } = await supabase
    .from('group_members')
    .select('group_id, role, groups(*)')
    .eq('user_id', userId)
    .order('joined_at', { ascending: false });
  throwIfError(error);
  const rows = (data || []) as Array<{ group_id: string; role: GroupRole; groups: Group | Group[] | null }>;
  const groupIds = rows.map(row => row.group_id);
  if (!groupIds.length) return [];
  const { data: counts, error: countError } = await supabase
    .from('group_members')
    .select('group_id')
    .in('group_id', groupIds);
  throwIfError(countError);
  const countMap = new Map<string, number>();
  for (const row of counts || []) countMap.set(row.group_id, (countMap.get(row.group_id) || 0) + 1);
  return rows.flatMap(row => {
    const group = Array.isArray(row.groups) ? row.groups[0] : row.groups;
    if (group) {
      const uid = getGroupNumericUid(group.id);
      try { localStorage.setItem('group_uid_lookup_' + uid, group.id); } catch { /* ignore */ }
    }
    return group ? [{ group, role: row.role, member_count: countMap.get(row.group_id) || 1 }] : [];
  });
}

export async function getGroup(groupId: string): Promise<Group | null> {
  const actualId = await resolveGroupId(groupId);
  const { data, error } = await supabase.from('groups').select('*').eq('id', actualId).maybeSingle();
  throwIfError(error);
  if (data) {
    getGroupNumericUid(data.id);
  }
  return data as Group | null;
}

export async function getGroupMembers(groupId: string): Promise<GroupMember[]> {
  const actualId = await resolveGroupId(groupId);
  const { data, error } = await supabase
    .from('group_members')
    .select('*')
    .eq('group_id', actualId)
    .order('role', { ascending: true })
    .order('joined_at', { ascending: true });
  throwIfError(error);
  const members = (data || []) as GroupMemberRow[];
  const ids = members.map(member => member.user_id);
  if (!ids.length) return [];
  const { data: profiles, error: profileError } = await supabase.from('profiles').select('*').in('user_id', ids);
  throwIfError(profileError);
  const profileMap = new Map((profiles || []).map(profile => [profile.user_id, profile as Profile]));
  return members.map(member => ({ ...member, profile: profileMap.get(member.user_id) }));
}

export async function getGroupMessages(groupId: string): Promise<GroupMessage[]> {
  const actualId = await resolveGroupId(groupId);
  const { data, error } = await supabase
    .from('group_messages')
    .select('*, group_message_reactions(*)')
    .eq('group_id', actualId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(300);
  throwIfError(error);
  // Group kholne par: jo members/devices baad me aaye unhe key share (background).
  if (actualId && data?.length) shareGroupKeys(actualId, data as unknown as Parameters<typeof shareGroupKeys>[1]);
  const rows = await decryptRows((data || []) as Array<GroupMessage & { group_message_reactions?: GroupMessageReaction[] }>);
  return rows.map(message => ({
    ...message,
    reactions: message.group_message_reactions || [],
  }));
}

export async function getGroupPermissions(groupId: string): Promise<GroupPermissions | null> {
  const actualId = await resolveGroupId(groupId);
  const { data, error } = await supabase.from('group_permissions').select('*').eq('group_id', actualId).maybeSingle();
  throwIfError(error);
  return data as GroupPermissions | null;
}

export async function updateGroupPermissions(groupId: string, updates: Partial<Omit<GroupPermissions, 'group_id' | 'updated_at'>>): Promise<void> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) return;
  const { error } = await supabase.from('group_permissions').upsert({
    group_id: actualId,
    ...updates,
    updated_at: new Date().toISOString()
  }, { onConflict: 'group_id' });
  throwIfError(error);
}

export async function getGroupMedia(groupId: string): Promise<GroupMedia[]> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) return [];
  const { data, error } = await supabase.from('group_media').select('*').eq('group_id', actualId).order('created_at', { ascending: false }).limit(100);
  throwIfError(error);
  return (data || []) as GroupMedia[];
}

export async function getGroupPinnedMessages(groupId: string): Promise<GroupPinnedMessage[]> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) return [];
  const { data: pins, error: pinError } = await supabase.from('group_message_pins').select('*').eq('group_id', actualId).order('pinned_at', { ascending: false });
  throwIfError(pinError);
  const rows = (pins || []) as Array<Omit<GroupPinnedMessage, 'message'>>;
  if (!rows.length) return [];
  const { data: messages, error: messageError } = await supabase.from('group_messages').select('*, group_message_reactions(*)').in('id', rows.map(pin => pin.message_id)).is('deleted_at', null);
  throwIfError(messageError);
  const messageMap = new Map((await decryptRows((messages || []) as GroupMessage[])).map(raw => { const message = raw as GroupMessage & { group_message_reactions?: GroupMessageReaction[] }; return [message.id, { ...message, reactions: message.group_message_reactions || [] } as GroupMessage]; }));
  return rows.flatMap(pin => { const message = messageMap.get(pin.message_id); return message ? [{ ...pin, message }] : []; });
}

export async function sendGroupMessage(groupId: string, content: string, replyToId?: string | null, mentionUserIds: string[] = []): Promise<GroupMessage> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) throw new Error('Invalid group');
  const { data: auth } = await supabase.auth.getUser();
  const sender = auth.user;
  if (!sender) throw new Error('Not authenticated');

  const cleanContent = content.trim();
  const lockedContent = await encryptForGroup(cleanContent, actualId);
  const locked = isEncrypted(lockedContent);
  const mentionedIds = [...new Set(mentionUserIds)].filter(id => id && id !== sender.id);

  let message: GroupMessage | null = null;

  // 1. Try secure RPC first
  try {
    const { data: rpcData, error: rpcError } = await supabase.rpc('send_group_message', {
      p_group_id: actualId,
      p_content: lockedContent,
      p_reply_to_id: replyToId || null,
      p_mention_user_ids: mentionedIds,
    });
    if (!rpcError && rpcData) {
      message = rpcData as GroupMessage;
    }
  } catch (rpcErr) {
    console.warn('send_group_message RPC not available, using direct insert', rpcErr);
  }

  // 2. Direct insert fallback with explicit sender_id
  if (!message) {
    const { data, error } = await supabase
      .from('group_messages')
      .insert({
        group_id: actualId,
        sender_id: sender.id,
        content: lockedContent,
        reply_to_id: replyToId || null,
      })
      .select('*')
      .single();
    throwIfError(error);
    message = data as GroupMessage;

    if (mentionedIds.length) {
      try {
        await supabase.from('group_message_mentions').upsert(
          mentionedIds.map(userId => ({ message_id: message!.id, group_id: actualId, user_id: userId })),
          { onConflict: 'message_id,user_id' },
        );
      } catch (mentionError) {
        console.warn('Group mention record failed', mentionError);
      }
    }
  }

  // 3. Trigger notifications for group members & mentioned users
  if (message) {
    void (async () => {
      try {
        const { data: grpMembers } = await supabase
          .from('group_members')
          .select('user_id')
          .eq('group_id', groupId);

        const otherMemberIds = (grpMembers || [])
          .map(m => m.user_id)
          .filter(uid => uid && uid !== sender.id);

        const { data: grp } = await supabase
          .from('groups')
          .select('name, avatar_url')
          .eq('id', groupId)
          .maybeSingle();

        const { data: senderProf } = await supabase
          .from('profiles')
          .select('username, full_name, avatar_url')
          .eq('user_id', sender.id)
          .maybeSingle();

        const groupTitle = grp?.name || 'Group';
        const groupAvatar = grp?.avatar_url || null;
        const senderName = senderProf?.username || senderProf?.full_name || (sender.user_metadata?.username as string | undefined) || 'Member';
        const senderAvatar = senderProf?.avatar_url || null;
        const snippet = locked ? ENCRYPTED_PREVIEW : phonePreview(cleanContent);

        for (const uid of otherMemberIds) {
          const isMention = mentionedIds.includes(uid);
          const notifTitle = isMention
            ? `🏷️ ${senderName} mentioned you in ${groupTitle}`
            : `${groupTitle} · ${senderName} 💬`;
          const notifBody = isMention
            ? `@${senderName}: ${locked ? ENCRYPTED_PREVIEW : cleanContent}`
            : snippet;

          void createNotification(
            uid,
            isMention ? 'group_mention' : 'group_message',
            sender.id,
            groupId,
            undefined,
            isMention ? `You were mentioned in ${groupTitle}` : `${senderName}: ${snippet}`,
          );

          void sendPushTo(
            uid,
            notifTitle,
            notifBody,
            `/group/${groupId}`,
            `group-msg-${message!.id}`,
            groupAvatar || senderAvatar || '/images/logo/logo-icon.svg',
            {
              type: isMention ? 'group_mention' : 'group_message',
              groupId,
              groupName: groupTitle,
              senderName,
              senderAvatar: senderAvatar || undefined,
            },
          );
        }
      } catch (err) {
        console.warn('Group notification broadcast error', err);
      }
    })();
  }

  return message ? { ...message, content: cleanContent } : message;
}

export async function editGroupMessage(messageId: string, content: string): Promise<void> {
  const { data: row } = await supabase.from('group_messages').select('group_id').eq('id', messageId).maybeSingle();
  const nextContent = row?.group_id ? await encryptForGroup(content.trim(), row.group_id) : content.trim();
  const { error } = await supabase.from('group_messages').update({ content: nextContent, edited_at: new Date().toISOString() }).eq('id', messageId);
  throwIfError(error);
}

export async function deleteGroupMessage(messageId: string): Promise<void> {
  const { error } = await supabase.from('group_messages').update({ deleted_at: new Date().toISOString(), content: 'Message deleted' }).eq('id', messageId);
  throwIfError(error);
}

export async function toggleGroupReaction(messageId: string, reaction: string, existing?: GroupMessageReaction): Promise<void> {
  if (existing?.reaction === reaction) {
    const { error } = await supabase.from('group_message_reactions').delete().eq('message_id', messageId).eq('user_id', existing.user_id);
    throwIfError(error);
    return;
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Not authenticated');
  const { error } = await supabase.from('group_message_reactions').upsert({ message_id: messageId, user_id: auth.user.id, reaction }, { onConflict: 'message_id,user_id' });
  throwIfError(error);
}

export async function pinGroupMessage(groupId: string, messageId: string): Promise<void> {
  const actualId = await resolveGroupId(groupId);
  const targetGroupId = (actualId && actualId.includes('-')) ? actualId : groupId;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Not authenticated');
  const { error } = await supabase.from('group_message_pins').upsert({ group_id: targetGroupId, message_id: messageId, pinned_by: auth.user.id });
  throwIfError(error);
}

export async function unpinGroupMessage(messageId: string): Promise<void> {
  const { error } = await supabase.from('group_message_pins').delete().eq('message_id', messageId);
  throwIfError(error);
}

export async function addGroupMember(groupId: string, userId: string): Promise<void> {
  const actualId = await resolveGroupId(groupId);
  const targetGroupId = (actualId && actualId.includes('-')) ? actualId : groupId;
  const { error } = await supabase.rpc('add_group_member', { p_group_id: targetGroupId, p_user_id: userId });
  throwIfError(error);
}

export async function removeGroupMember(groupId: string, userId: string): Promise<void> {
  const actualId = await resolveGroupId(groupId);
  const targetGroupId = (actualId && actualId.includes('-')) ? actualId : groupId;
  const { error } = await supabase.rpc('remove_group_member', { p_group_id: targetGroupId, p_user_id: userId });
  throwIfError(error);
}

export async function updateGroupMemberRole(groupId: string, userId: string, newRole: 'admin' | 'member'): Promise<void> {
  const actualId = await resolveGroupId(groupId);
  const targetGroupId = (actualId && actualId.includes('-')) ? actualId : groupId;
  try {
    const { error: rpcError } = await supabase.rpc('update_group_member_role', {
      p_group_id: targetGroupId,
      p_user_id: userId,
      p_role: newRole,
    });
    if (!rpcError) return;
  } catch {}
  const { error } = await supabase
    .from('group_members')
    .update({ role: newRole })
    .eq('group_id', targetGroupId)
    .eq('user_id', userId);
  throwIfError(error);
}

export async function leaveGroup(groupId: string): Promise<void> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) throw new Error('Invalid group');
  const { error } = await supabase.rpc('leave_group', { p_group_id: actualId });
  throwIfError(error);
}

export async function updateGroup(groupId: string, updates: Partial<Pick<Group, 'name' | 'description' | 'avatar_url'>>): Promise<void> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) throw new Error('Invalid group');
  const payload: Record<string, any> = {};
  if (updates.name !== undefined) payload.name = updates.name.trim();
  if (updates.description !== undefined) payload.description = updates.description ? updates.description.trim() : null;
  if (updates.avatar_url !== undefined) payload.avatar_url = updates.avatar_url;
  const { error } = await supabase.from('groups').update(payload).eq('id', actualId);
  throwIfError(error);
}

export async function uploadGroupAvatar(groupId: string, file: File): Promise<string> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) throw new Error('Invalid group');
  const auth = (await supabase.auth.getUser()).data.user;
  if (!auth) throw new Error('Not authenticated');
  if (!file.type.startsWith('image/')) throw new Error('Group photo must be an image');
  const extension = (file.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'jpg';
  const fileName = `${auth.id}-${Date.now()}.${extension}`;

  const candidateBuckets = ['avatars', 'posts', 'group-media'];
  let publicUrl = '';
  let lastError: any = null;

  for (const bucket of candidateBuckets) {
    try {
      const storagePath = `groups/${actualId}/${fileName}`;
      const { error: uploadError } = await supabase.storage.from(bucket).upload(storagePath, file, {
        contentType: file.type,
        upsert: true,
      });
      if (uploadError) {
        lastError = uploadError;
        continue;
      }
      const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
      if (data?.publicUrl) {
        publicUrl = data.publicUrl;
        break;
      }
    } catch (e) {
      lastError = e;
    }
  }

  if (!publicUrl) {
    throw lastError || new Error('Group photo upload failed');
  }

  const { error: updateError } = await supabase.from('groups').update({ avatar_url: publicUrl }).eq('id', actualId);
  throwIfError(updateError);
  return publicUrl;
}

export async function rotateGroupInvite(groupId: string): Promise<string> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) throw new Error('Invalid group');
  const { data, error } = await supabase.rpc('rotate_group_invite', { p_group_id: actualId });
  throwIfError(error);
  return data as string;
}

export async function searchGroupUsers(query: string, existingIds: string[] = []): Promise<Profile[]> {
  const cleanQ = query.trim().replace(/^@/, '').replace(/[%_,]/g, '');
  if (!cleanQ) return [];
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .or(`username.ilike.%${cleanQ}%,full_name.ilike.%${cleanQ}%`)
    .order('username')
    .limit(30);
  throwIfError(error);
  return ((data || []) as Profile[]).filter(profile => !existingIds.includes(profile.user_id));
}

export async function joinGroupByInvite(token: string): Promise<string> {
  const { data, error } = await supabase.rpc('join_group_by_invite', { p_token: token });
  throwIfError(error);
  if (!data) throw new Error('Invite link is invalid');
  return data as string;
}

export async function sendGroupFileMessage(groupId: string, originalFile: File, onProgress?: (percent: number) => void): Promise<GroupMessage> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) throw new Error('Invalid group');
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Not authenticated');
  // E2EE: file upload se pehle phone par hi lock; server/CDN ke paas sirf locked bytes.
  const { file, fragment } = await lockMediaFile(originalFile);
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const fileName = `${auth.user.id}-${Date.now()}-${safeName}`;
  const isImage = originalFile.type.startsWith('image/');
  const candidateBuckets = isImage ? ['posts', 'avatars', 'group-media'] : ['posts', 'group-media', 'stories'];
  let publicUrl = '';
  let storagePath = '';
  let lastError: any = null;

  // Photo/video: 1-100% progress ke saath (WhatsApp jaisa count)
  if (onProgress && (originalFile.type.startsWith('image/') || originalFile.type.startsWith('video/'))) {
    try {
      const { uploadToB2, makeB2Key } = await import('./b2Upload');
      publicUrl = await uploadToB2('chat', file, auth.user.id, onProgress, fileName);
      storagePath = makeB2Key('chat', auth.user.id, file, fileName);
    } catch (e) {
      lastError = e;
      publicUrl = '';
    }
  }

  if (!publicUrl) {
    try {
      const { uploadToB2, makeB2Key } = await import('./b2Upload');
      publicUrl = await uploadToB2('chat', file, auth.user.id, onProgress, fileName);
      storagePath = makeB2Key('chat', auth.user.id, file, fileName);
    } catch (e) {
      lastError = e;
      publicUrl = '';
    }
  }

  for (const bucket of publicUrl ? [] : candidateBuckets) {
    try {
      const path = `groups/${groupId}/${fileName}`;
      const { error: uploadError } = await supabase.storage.from(bucket).upload(path, file, {
        contentType: file.type || 'application/octet-stream',
        upsert: true,
      });
      if (uploadError) {
        lastError = uploadError;
        continue;
      }
      const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(path);
      if (urlData?.publicUrl) {
        publicUrl = urlData.publicUrl;
        storagePath = path;
        break;
      }
    } catch (e) {
      lastError = e;
    }
  }

  if (!publicUrl) {
    throw lastError || new Error('File upload failed');
  }

  const mediaType = originalFile.type.startsWith('image/') ? 'photo' : originalFile.type.startsWith('video/') ? 'video' : 'file';
  const plainContent = '📎 ' + originalFile.name + '\n' + withMediaKey(publicUrl, fragment);
  const lockedContent = await encryptForGroup(plainContent, actualId);
  const { data: message, error: messageError } = await supabase.from('group_messages').insert({ group_id: actualId, sender_id: auth.user.id, content: lockedContent }).select('*').single();
  throwIfError(messageError);
  try {
    // Naam bhi server ko nahi: sirf type (photo/video/file) gallery count ke liye.
    await supabase.from('group_media').insert({ group_id: actualId, message_id: message.id, uploader_id: auth.user.id, media_type: mediaType, storage_path: storagePath, public_url: publicUrl, file_name: mediaType, mime_type: null, file_size: file.size });
  } catch { /* optional */ }
  return { ...(message as GroupMessage), content: plainContent };
}

export async function getActiveGroupCall(groupId: string): Promise<GroupCall | null> {
  const actualId = await resolveGroupId(groupId);
  if (!actualId || !actualId.includes('-')) return null;
  const { data, error } = await supabase.from('group_calls').select('*').eq('group_id', actualId)
    .in('status', ['ringing', 'active'])
    .is('ended_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  const startedTime = new Date(data.created_at || data.started_at).getTime();
  if (Date.now() - startedTime > 2 * 60 * 60 * 1000) {
    return null;
  }
  return data as GroupCall;
}

export async function getActiveGroupCallsForUser(groupIds: string[]): Promise<Record<string, GroupCall>> {
  if (!groupIds.length) return {};
  const { data, error } = await supabase
    .from('group_calls')
    .select('*')
    .in('group_id', groupIds)
    .in('status', ['ringing', 'active'])
    .is('ended_at', null)
    .order('created_at', { ascending: false });
  if (error || !data) return {};
  const result: Record<string, GroupCall> = {};
  const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
  for (const call of data as GroupCall[]) {
    const started = new Date(call.created_at || call.started_at).getTime();
    if (started >= twoHoursAgo && !result[call.group_id]) {
      result[call.group_id] = call;
    }
  }
  return result;
}

export async function createGroupCall(groupId: string, kind: 'audio' | 'video'): Promise<string> {
  const actualId = await resolveGroupId(groupId);
  const targetGroupId = (actualId && actualId.includes('-')) ? actualId : groupId;
  const auth = (await supabase.auth.getUser()).data.user;
  if (!auth) throw new Error('Not authenticated');
  const { data, error } = await supabase
    .from('group_calls')
    .insert({ group_id: targetGroupId, started_by: auth.id, kind, status: 'ringing' })
    .select('id')
    .single();
  throwIfError(error);
  if (!data?.id) throw new Error('Call could not be started');
  return data.id as string;
}

export async function startOrJoinGroupCall(
  groupId: string,
  kind: 'audio' | 'video',
): Promise<{ id: string; isNew: boolean; kind: 'audio' | 'video' }> {
  const existing = await getActiveGroupCall(groupId);
  if (existing) {
    return { id: existing.id, isNew: false, kind: existing.kind };
  }
  const id = await createGroupCall(groupId, kind);
  return { id, isNew: true, kind };
}

export async function joinGroupCall(callId: string): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Not authenticated');
  const { error } = await supabase
    .from('group_call_participants')
    .upsert({ call_id: callId, user_id: auth.user.id, left_at: null });
  throwIfError(error);
  await supabase
    .from('group_calls')
    .update({ status: 'active' })
    .eq('id', callId)
    .eq('status', 'ringing');
}

export async function getGroupCallParticipants(callId: string): Promise<GroupCallParticipant[]> {
  const { data, error } = await supabase
    .from('group_call_participants')
    .select('call_id, user_id, joined_at')
    .eq('call_id', callId)
    .is('left_at', null)
    .order('joined_at', { ascending: true });
  if (error || !data?.length) return [];
  const ids = data.map(row => row.user_id as string);
  // profiles.id is its own uuid; the auth user id lives in profiles.user_id
  const { data: profiles } = await supabase.from('profiles').select('*').in('user_id', ids);
  const byId = new Map(((profiles || []) as Profile[]).map(p => [p.user_id, p]));
  return data.map(row => ({ ...(row as Omit<GroupCallParticipant, 'profile'>), profile: byId.get(row.user_id as string) || null }));
}

export async function leaveGroupCall(callId: string): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Not authenticated');
  const { error } = await supabase
    .from('group_call_participants')
    .update({ left_at: new Date().toISOString() })
    .eq('call_id', callId)
    .eq('user_id', auth.user.id);
  throwIfError(error);

  try {
    const { data: remaining } = await supabase
      .from('group_call_participants')
      .select('user_id')
      .eq('call_id', callId)
      .is('left_at', null);
    if (!remaining || remaining.length === 0) {
      await endGroupCall(callId);
    }
  } catch {
    /* ignore */
  }
}

export async function endGroupCall(callId: string): Promise<void> {
  const { error } = await supabase
    .from('group_calls')
    .update({ status: 'ended', ended_at: new Date().toISOString() })
    .eq('id', callId);
  throwIfError(error);
}
