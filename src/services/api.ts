import { publishReelsFirst } from '@/lib/reelsStartup.js';
import { markPostDeleted, markReelDeleted, filterDeletedPosts, filterDeletedReels } from '@/lib/hiddenContent';
import { decodeStoryText } from '@/lib/storyText';
import { decryptRows, encryptForUsers, ENCRYPTED_PREVIEW, shareDirectKeys } from '@/services/e2ee';
import { dropLegacyPosts, dropLegacyReels } from '@/lib/legacyCleanup';
import { dropRestrictedRows, isAccountRestricted } from '@/lib/accountStatus';
import { decodeStoryShare, encodeStoryShare, sharedStoryImage, type SharedStoryRef } from '@/lib/storyShare';
import { mergeSharedStoryMedia } from '@/lib/sharedStoryMedia.mjs';
import { supabase } from '@/db/supabase';
import { withTimeout } from '@/lib/withTimeout';
import type { Profile, Post, Story, Comment, Message, Notification, VerificationRequest, Report, BroadcastNotification, ActivityLog } from '@/types/types';
export type { Profile, Post, Story, Comment, Message, Notification, VerificationRequest, Report, BroadcastNotification, ActivityLog };

// ===================== PROFILES =====================
export async function getProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  // Network/RLS error ko "profile nahi mila" mat samjho — warna app account
  // delete hua dikhata hai. Error throw karo taaki UI retry dikha sake.
  if (error) throw error;
  return data;
}

export async function getProfileById(profileId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', profileId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateProfile(userId: string, updates: Partial<Profile>): Promise<void> {
  await supabase.from('profiles').update(updates).eq('user_id', userId);
}

export async function checkUsernameAvailable(username: string, currentUserId: string): Promise<boolean> {
  const { data } = await supabase
    .from('profiles')
    .select('user_id')
    .eq('username', username.toLowerCase().trim())
    .neq('user_id', currentUserId)
    .maybeSingle();
  return !data; // true = available
}

// Jinhone mujhe block kiya hai, woh mujhe kahin nahi dikhne chahiye (search, People,
// followers/following) — jab tak woh unblock na karein. Thodi der cache rakhte hain taaki fast rahe.
let blockerCache: { uid: string; ids: Set<string>; at: number } | null = null;
async function getMyBlockerSet(): Promise<Set<string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user?.id;
    if (!uid) return new Set();
    if (blockerCache && blockerCache.uid === uid && Date.now() - blockerCache.at < 15000) return blockerCache.ids;
    const ids = new Set(await getBlockedByUserIds(uid));
    blockerCache = { uid, ids, at: Date.now() };
    return ids;
  } catch {
    return new Set();
  }
}
async function hideBlockers(list: Profile[]): Promise<Profile[]> {
  const blockers = await getMyBlockerSet();
  if (blockers.size === 0) return list;
  return list.filter(p => p && !blockers.has(p.user_id));
}

export async function searchProfiles(query: string, limit = 10): Promise<Profile[]> {
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .or(`username.ilike.%${query}%,full_name.ilike.%${query}%`)
    .order('username')
    .limit(limit);
  return hideBlockers(Array.isArray(data) ? data : []);
}

export async function getAllProfiles(page = 0, pageSize = 20, includeBlockers = false): Promise<Profile[]> {
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize - 1);
  const list = Array.isArray(data) ? data : [];
  return includeBlockers ? list : hideBlockers(list);
}

// ===================== POSTS =====================
export function cleanDisplayCaption(caption?: string | null): string {
  if (!caption) return '';
  return caption
    .replace(/<!--pixelgram_music:[\s\S]*?(?:-->|$)/gi, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/gi, '')
    .replace(/\{"_m":1,[\s\S]*?\}/g, '')
    .replace(new RegExp('(?:[\r\n\s]*)(?:🎵|🎶|Audio:|Music:|Song:|Track:)[\s\S]*', 'gi'), '')
    .trim();
}

export function encodePostMusic(caption: string | null, music: ReelMusic): string {
  const meta = {
    _m: 1,
    id: music.track_id,
    title: music.title,
    artist: music.artist,
    artwork: music.artwork_url || null,
    previewUrl: music.preview_url,
    startMs: music.start_ms || 0,
    durationMs: music.duration_ms || 30000,
  };
  const tag = `<!--pixelgram_music:${JSON.stringify(meta)}-->`;
  return caption ? `${caption}\n\n${tag}` : tag;
}

export function decodePostMusic(post: Post): Post {
  const clean = cleanDisplayCaption(post.caption);
  const match = (post.caption || '').match(/<!--pixelgram_music:([\s\S]*?)-->/);
  if (match) {
    try {
      const meta = JSON.parse(match[1]);
      return {
        ...post,
        caption: clean || null,
        music_track_id: post.music_track_id || meta.id,
        music_title: post.music_title || meta.title,
        music_artist: post.music_artist || meta.artist,
        music_artwork_url: post.music_artwork_url || meta.artwork,
        music_preview_url: post.music_preview_url || meta.previewUrl,
        music_start_ms: post.music_start_ms ?? (meta.startMs || 0),
        music_duration_ms: post.music_duration_ms ?? meta.durationMs,
      };
    } catch {}
  }
  return {
    ...post,
    caption: clean || null,
  };
}

export async function createPost(
  imageUrl: string,
  caption: string | null,
  music?: ReelMusic | null,
): Promise<string | null> {
  const finalCaption = music ? encodePostMusic(caption, music) : caption;
  const row: Record<string, any> = { image_url: imageUrl, caption: finalCaption };
  if (music) {
    row.music_track_id = music.track_id;
    row.music_title = music.title;
    row.music_artist = music.artist;
    row.music_artwork_url = music.artwork_url || null;
    row.music_preview_url = music.preview_url;
    row.music_start_ms = music.start_ms || 0;
    row.music_duration_ms = music.duration_ms || null;
  }
  let { data, error } = await supabase
    .from('posts')
    .insert(row)
    .select('id, user_id')
    .maybeSingle();

  if (error && music) {
    console.warn('DB columns missing for music, saving resiliently via caption payload:', error);
    const captionWithMusic = encodePostMusic(caption, music);
    const retry = await supabase
      .from('posts')
      .insert({ image_url: imageUrl, caption: captionWithMusic })
      .select('id, user_id')
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  if (data?.user_id) void notifyFollowersOfNewContent(data.user_id, 'new_post', data.id, caption);
  return data?.id ?? null;
}

// posts.user_id ka foreign key auth.users par hai, profiles par nahi — isliye
// PostgREST ka embedded join (profiles!posts_user_id_fkey) fail ho jata tha aur
// poora feed khaali aata tha. Profiles ko alag query se attach karte hain.
async function attachProfiles<T extends { user_id: string }>(rows: T[]): Promise<(T & { profile?: Profile })[]> {
  if (rows.length === 0) return [];
  const userIds = Array.from(new Set(rows.map(r => r.user_id).filter(Boolean)));
  const { data: profiles } = await supabase.from('profiles').select('*').in('user_id', userIds);
  const map = Object.fromEntries((profiles || []).map((pr: Profile) => [pr.user_id, pr]));
  return rows.map(r => ({ ...r, profile: map[r.user_id] }));
}

// Attaches real like/comment counts + is_liked/is_saved to a batch of posts.
// posts.likes_count/comments_count were never populated anywhere before —
// PostCard always showed 0, since there's no denormalized count column;
// counts live in the separate likes/comments tables.
async function attachPostSocialMeta(rows: Post[], currentUserId?: string): Promise<Post[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(r => r.id);
  const [likesRes, commentsRes, likedRes, savedRes] = await Promise.all([
    supabase.from('likes').select('post_id').in('post_id', ids),
    supabase.from('comments').select('post_id').in('post_id', ids),
    currentUserId
      ? supabase.from('likes').select('post_id').in('post_id', ids).eq('user_id', currentUserId)
      : Promise.resolve({ data: [] as { post_id: string }[] }),
    currentUserId
      ? supabase.from('saved_posts').select('post_id').in('post_id', ids).eq('user_id', currentUserId)
      : Promise.resolve({ data: [] as { post_id: string }[] }),
  ]);
  const likeCounts = new Map<string, number>();
  (likesRes.data || []).forEach((r: { post_id: string }) => likeCounts.set(r.post_id, (likeCounts.get(r.post_id) || 0) + 1));
  const commentCounts = new Map<string, number>();
  (commentsRes.data || []).forEach((r: { post_id: string }) => commentCounts.set(r.post_id, (commentCounts.get(r.post_id) || 0) + 1));
  const likedSet = new Set((likedRes.data || []).map((r: { post_id: string }) => r.post_id));
  const savedSet = new Set((savedRes.data || []).map((r: { post_id: string }) => r.post_id));
  return rows.map(r => {
    const postWithMusic = decodePostMusic(r);
    return {
      ...postWithMusic,
      likes_count: likeCounts.get(r.id) || 0,
      comments_count: commentCounts.get(r.id) || 0,
      is_liked: likedSet.has(r.id),
      is_saved: savedSet.has(r.id),
    };
  });
}

export async function getPostById(postId: string, currentUserId?: string): Promise<Post | null> {
  const { data, error } = await supabase
    .from('posts')
    .select('*')
    .eq('id', postId)
    .maybeSingle();
  if (error || !data) return null;
  const [post] = await attachProfiles([decodePostMusic(data as Post)]);
  const [withMeta] = await attachPostSocialMeta([post], currentUserId);
  return withMeta;
}

export async function getHomeFeed(userId: string, page = 0, pageSize = 10): Promise<Post[]> {
  // Get followed user IDs
  const { data: followData } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', userId)
    .eq('status', 'accepted');
  const followedIds = (followData || []).map((f: { following_id: string }) => f.following_id);
  // Home feed = people you follow + your own posts (so a freshly-created
  // post always shows up immediately, even before you follow anyone).
  const feedIds = Array.from(new Set([...followedIds, userId]));

  const { data } = await supabase
    .from('posts')
    .select('*')
    .in('user_id', feedIds)
    .order('created_at', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize - 1);

  const rawList = Array.isArray(data) ? (data as Post[]) : [];
  // Suspended/locked/disabled accounts ka content feed me nahi dikhta
  const posts = dropRestrictedRows(
    await attachProfiles(filterDeletedPosts(dropLegacyPosts(rawList.map(decodePostMusic)))),
  );
  return attachPostSocialMeta(posts, userId);
}

export async function getUserPosts(userId: string, currentUserId?: string): Promise<Post[]> {
  const { data } = await supabase
    .from('posts')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);
  const rawList = Array.isArray(data) ? (data as Post[]) : [];
  const posts = await attachProfiles(filterDeletedPosts(dropLegacyPosts(rawList.map(decodePostMusic))));
  return attachPostSocialMeta(posts, currentUserId);
}

export async function deletePost(postId: string): Promise<void> {
  // Chahe server delete kaamyab ho ya nahi, phone par is post ko hamesha ke
  // liye chhupa do — delete ki hui post refresh par wapas nahi aani chahiye.
  markPostDeleted(postId);
  // Pehle error ignore hota tha, isliye RLS/network fail hone par UI "deleted"
  // dikhata tha aur refresh par post wapas aa jaati thi. Ab verify karte hain.
  const { error } = await supabase.from('posts').delete().eq('id', postId);
  if (error) throw error;
  // Agar server par row bach bhi jaaye (RLS/replica lag), local hide list ki
  // wajah se post dobara kabhi nahi dikhegi.
}

export async function getAllPosts(
  page = 0,
  pageSize = 20,
  currentUserId?: string,
  opts?: { includeRestricted?: boolean },
): Promise<Post[]> {
  const { data, error } = await supabase
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize - 1);
  if (error) throw error;
  const rawList = Array.isArray(data) ? (data as Post[]) : [];
  let posts = await attachProfiles(filterDeletedPosts(dropLegacyPosts(rawList.map(decodePostMusic))));
  // Admin moderation me suspended accounts ki posts bhi dikhni chahiye
  if (!opts?.includeRestricted) posts = dropRestrictedRows(posts);
  return attachPostSocialMeta(posts, currentUserId);
}

// ===================== LIKES =====================
export async function likePost(postId: string): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData.session?.user?.id;
  await supabase.from('likes').insert({ post_id: postId, ...(uid ? { user_id: uid } : {}) });
  if (uid) {
    try {
      const { data: post } = await supabase.from('posts').select('user_id').eq('id', postId).maybeSingle();
      if (post?.user_id && post.user_id !== uid) {
        await createNotification(post.user_id, 'like', uid, postId);
      }
    } catch { /* noop */ }
  }
}

export async function unlikePost(postId: string, userId: string): Promise<void> {
  await supabase.from('likes').delete().eq('post_id', postId).eq('user_id', userId);
}

export async function getLikesCount(postId: string): Promise<number> {
  const { count } = await supabase.from('likes').select('id', { count: 'exact', head: true }).eq('post_id', postId);
  return count || 0;
}

export async function isLiked(postId: string, userId: string): Promise<boolean> {
  const { data } = await supabase.from('likes').select('id').eq('post_id', postId).eq('user_id', userId).maybeSingle();
  return !!data;
}

// ===================== COMMENTS =====================
export async function addComment(postId: string, content: string): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData.session?.user?.id;
  if (!uid) throw new Error('Comment karne ke liye login karein');
  const { error } = await supabase.from('comments').insert({ post_id: postId, user_id: uid, content });
  if (error) throw error;
  try {
    const { data: post } = await supabase.from('posts').select('user_id').eq('id', postId).maybeSingle();
    if (post?.user_id && post.user_id !== uid) {
      await createNotification(post.user_id, 'comment', uid, postId, undefined, content.slice(0, 100));
    }
  } catch { /* noop */ }
}

export async function getComments(postId: string): Promise<Comment[]> {
  const { data } = await supabase
    .from('comments')
    .select('*')
    .eq('post_id', postId)
    .order('created_at', { ascending: true })
    .limit(50);
  return attachProfiles(Array.isArray(data) ? (data as Comment[]) : []) as Promise<Comment[]>;
}

export async function deleteComment(commentId: string): Promise<void> {
  const { error } = await supabase.from('comments').delete().eq('id', commentId);
  if (error) throw error;
}

// ===================== SAVED POSTS =====================
export async function savePost(postId: string): Promise<void> {
  await supabase.from('saved_posts').insert({ post_id: postId });
}

export async function unsavePost(postId: string, userId: string): Promise<void> {
  await supabase.from('saved_posts').delete().eq('post_id', postId).eq('user_id', userId);
}

export async function isSaved(postId: string, userId: string): Promise<boolean> {
  const { data } = await supabase.from('saved_posts').select('id').eq('post_id', postId).eq('user_id', userId).maybeSingle();
  return !!data;
}

// ===================== STORIES =====================
export function decodeStoryMusic(story: Story): Story {
  const clean = cleanDisplayCaption(story.caption);
  const text_overlays = decodeStoryText(story.caption);
  const shared = decodeStoryShare(story.caption);
  const match = (story.caption || '').match(/<!--pixelgram_music:([\s\S]*?)-->/);
  if (match) {
    try {
      const meta = JSON.parse(match[1]);
      return {
        ...story,
        caption: clean || null,
        text_overlays,
        shared,
        music_track_id: story.music_track_id || meta.id,
        music_title: story.music_title || meta.title,
        music_artist: story.music_artist || meta.artist,
        music_artwork_url: story.music_artwork_url || meta.artwork,
        music_preview_url: story.music_preview_url || meta.previewUrl,
        music_start_ms: story.music_start_ms ?? (meta.startMs || 0),
        music_duration_ms: story.music_duration_ms ?? meta.durationMs,
        mute_original: story.mute_original ?? meta.muteOriginal,
      };
    } catch {}
  }
  return {
    ...story,
    caption: clean || null,
    text_overlays,
    shared,
  };
}

/** Reel / post / video ko apni story par share karta hai (Instagram jaisa) */
export async function createSharedStory(ref: SharedStoryRef): Promise<string | null> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) throw new Error('Login zaroori hai');

  const row: Record<string, any> = {
    image_url: sharedStoryImage(ref),
    caption: encodeStoryShare(ref.snippet || null, ref),
    media_type: 'image',
  };
  // Gana ho to story par bhi music chale + naam dikhe (Instagram jaisa)
  if (ref.title && ref.previewUrl) {
    row.music_track_id = ref.trackId || null;
    row.music_title = ref.title;
    row.music_artist = ref.artist || null;
    row.music_artwork_url = ref.artworkUrl || null;
    row.music_preview_url = ref.previewUrl;
    row.music_start_ms = ref.startMs || 0;
    row.music_duration_ms = null;
    row.mute_original = false;
  }

  let { data, error } = await supabase.from('stories').insert(row).select('id').maybeSingle();
  if (error) {
    // Music columns purane schema me na ho to bina music ke insert
    const retry = await supabase
      .from('stories')
      .insert({ image_url: row.image_url, caption: row.caption, media_type: 'image' })
      .select('id')
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;

  if (data?.id) {
    void notifyFollowersOfNewContent(uid, 'new_story', data.id, ref.snippet || null);
  }
  return data?.id ?? null;
}

/**
 * Shared story kholte waqt original content se playable media aur creator profile
 * refresh karo. Purani stories me mediaUrl nahi tha, isliye sirf nayi shares par
 * depend nahi karte. Original delete/private ho to saved sticker dikhata rahe.
 */
export async function resolveSharedStory(ref: SharedStoryRef): Promise<SharedStoryRef> {
  try {
    let source = null;
    if (ref.kind === 'reel') {
      source = await getReelById(ref.id);
    } else if (ref.kind === 'video') {
      // Dynamic import avoids the api <-> videos module cycle.
      const { getVideoById } = await import('@/services/videos');
      source = await getVideoById(ref.id);
    } else {
      source = await getPostById(ref.id);
    }
    return mergeSharedStoryMedia(ref, source);
  } catch (error) {
    console.warn('Shared story media could not be refreshed', error);
    return ref;
  }
}

export async function createStory(
  imageUrl: string,
  caption: string | null,
  music?: ReelMusic | null,
): Promise<string | null> {
  const finalCaption = music ? encodePostMusic(caption, music) : caption;
  const row: Record<string, any> = { image_url: imageUrl, caption: finalCaption };
  if (music) {
    row.music_track_id = music.track_id;
    row.music_title = music.title;
    row.music_artist = music.artist;
    row.music_artwork_url = music.artwork_url || null;
    row.music_preview_url = music.preview_url;
    row.music_start_ms = music.start_ms || 0;
    row.music_duration_ms = music.duration_ms || null;
    row.mute_original = music.mute_original;
  }
  let { data, error } = await supabase
    .from("stories")
    .insert(row)
    .select("id, user_id")
    .maybeSingle();

  if (error && music) {
    const retry = await supabase
      .from("stories")
      .insert({ image_url: imageUrl, caption: finalCaption })
      .select("id, user_id")
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  if (data?.user_id) void notifyFollowersOfNewContent(data.user_id, "new_story", data.id, caption);
  return data?.id ?? null;
}
export async function getFeedStories(userId: string): Promise<Story[]> {
  const { data: followData } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', userId)
    .eq('status', 'accepted');
  const followedIds = (followData || []).map((f: { following_id: string }) => f.following_id);
  const ids = [userId, ...followedIds];

  const { data } = await supabase
    .from('stories')
    .select('*')
    .in('user_id', ids)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(50);
  if (!Array.isArray(data) || data.length === 0) return [];
  const profileIds = [...new Set(data.map((s: { user_id: string }) => s.user_id))];
  const { data: profileData } = await supabase.from('profiles').select('*').in('user_id', profileIds);
  const profileMap = Object.fromEntries((profileData || []).map((p: Profile) => [p.user_id, p]));
  // Suspended/locked account ki story feed me nahi dikhni chahiye
  return data
    .map(s => decodeStoryMusic({ ...s, profile: profileMap[s.user_id] || null }))
    .filter(s => !isAccountRestricted(s.profile));
}

export async function deleteStory(storyId: string): Promise<void> {
  const { error } = await supabase.from('stories').delete().eq('id', storyId);
  if (error) throw error;
}

export async function getAllStories(page = 0, pageSize = 20): Promise<Story[]> {
  const { data } = await supabase
    .from('stories')
    .select('*')
    .order('created_at', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize - 1);
  if (!Array.isArray(data) || data.length === 0) return [];
  const profileIds = [...new Set(data.map((s: { user_id: string }) => s.user_id))];
  const { data: profileData } = await supabase.from('profiles').select('*').in('user_id', profileIds);
  const profileMap = Object.fromEntries((profileData || []).map((p: Profile) => [p.user_id, p]));
  // Suspended/locked account ki story feed me nahi dikhni chahiye
  return data
    .map(s => decodeStoryMusic({ ...s, profile: profileMap[s.user_id] || null }))
    .filter(s => !isAccountRestricted(s.profile));
}

// ===================== FOLLOWS =====================
export async function followUser(followingId: string, isPrivate: boolean): Promise<void> {
  const status = isPrivate ? 'pending' : 'accepted';
  const { error } = await supabase.from('follows').insert({ following_id: followingId, status });
  if (error) throw error;
}

export async function unfollowUser(followingId: string, followerId: string): Promise<void> {
  const { error } = await supabase.from('follows').delete().eq('follower_id', followerId).eq('following_id', followingId);
  if (error) throw error;
}

export async function getFollowStatus(followerId: string, followingId: string): Promise<'accepted' | 'pending' | null> {
  const { data } = await supabase
    .from('follows')
    .select('status')
    .eq('follower_id', followerId)
    .eq('following_id', followingId)
    .maybeSingle();
  return data ? data.status : null;
}

export async function getFollowers(userId: string): Promise<Profile[]> {
  const { data } = await supabase
    .from('follows')
    .select('follower_id')
    .eq('following_id', userId)
    .eq('status', 'accepted')
    .limit(200);
  if (!Array.isArray(data) || data.length === 0) return [];
  const ids = data.map((f: any) => f.follower_id).filter(Boolean);
  const { data: profiles } = await supabase.from('profiles').select('*').in('user_id', ids);
  return hideBlockers(Array.isArray(profiles) ? (profiles as Profile[]) : []);
}

export async function getFollowing(userId: string): Promise<Profile[]> {
  const { data } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', userId)
    .eq('status', 'accepted')
    .limit(200);
  if (!Array.isArray(data) || data.length === 0) return [];
  const ids = data.map((f: any) => f.following_id).filter(Boolean);
  const { data: profiles } = await supabase.from('profiles').select('*').in('user_id', ids);
  return hideBlockers(Array.isArray(profiles) ? (profiles as Profile[]) : []);
}

export async function getPendingFollowRequests(userId: string): Promise<{ id: string; follower_id: string; profile: Profile }[]> {
  const { data } = await supabase
    .from('follows')
    .select('id, follower_id, profiles!follows_follower_id_fkey(*)')
    .eq('following_id', userId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(50);
  return Array.isArray(data) ? (data as any[]).map(f => ({ id: f.id as string, follower_id: f.follower_id as string, profile: f.profiles as Profile })) : [];
}

export async function acceptFollowRequest(requestId: string): Promise<void> {
  await supabase.from('follows').update({ status: 'accepted' }).eq('id', requestId);
}

export async function rejectFollowRequest(requestId: string): Promise<void> {
  await supabase.from('follows').delete().eq('id', requestId);
}

export async function getFollowersCount(userId: string): Promise<number> {
  const { count } = await supabase.from('follows').select('id', { count: 'exact', head: true }).eq('following_id', userId).eq('status', 'accepted');
  return count || 0;
}

export async function getFollowingCount(userId: string): Promise<number> {
  const { count } = await supabase.from('follows').select('id', { count: 'exact', head: true }).eq('follower_id', userId).eq('status', 'accepted');
  return count || 0;
}

// ===================== MESSAGES =====================
/** "Delete for everyone" — sirf apna bheja message, dono taraf "unsent" dikhe */
export async function unsendMessage(messageId: string): Promise<string> {
  const { makeUnsentContent } = await import('@/lib/messageDelete');
  const content = makeUnsentContent();
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) throw new Error('Not authenticated');
  const { data, error } = await supabase
    .from('messages')
    .update({ content })
    .eq('id', messageId)
    .eq('sender_id', uid)
    .select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('Message delete nahi ho paya');
  return content;
}

export async function sendMessage(
  arg1: string,
  arg2: string,
  arg3?: string
): Promise<Message> {
  // Support both sendMessage(receiverId, content) and sendMessage(senderId, receiverId, content)
  const receiverId = arg3 !== undefined ? arg2 : arg1;
  const content = (arg3 !== undefined ? arg3 : arg2) || '';

  const { data: auth } = await supabase.auth.getUser();
  const senderId = auth?.user?.id;

  const lockedContent = await encryptForUsers(content, [receiverId]);
  const payload: { receiver_id: string; content: string; sender_id?: string } = {
    receiver_id: receiverId,
    content: lockedContent,
  };
  if (senderId) {
    payload.sender_id = senderId;
  }

  const { data, error } = await supabase
    .from('messages')
    .insert(payload)
    .select('*')
    .single();

  if (error) {
    // DB guard: suspended/locked/disabled account ko message block
    const raw = `${error.message ?? ''} ${(error as { hint?: string }).hint ?? ''}`;
    if (raw.includes('e2ee_required')) throw new Error('🔒 Secure message abhi nahi ban paya. Dobara bhejein.');
    if (raw.includes('message_not_sent') || (error as { code?: string }).code === '42501') {
      throw new Error('message_not_sent');
    }
    throw error;
  }

  const msg: Message = (data ? { ...(data as Message), content } : {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    sender_id: senderId || '',
    receiver_id: receiverId,
    content,
    is_seen: false,
    created_at: new Date().toISOString(),
  }) as Message;

  // Receiver ko notification + phone push (app band ho tab bhi).
  try {
    if (senderId && senderId !== receiverId) {
      await createNotification(receiverId, 'message', senderId, undefined, undefined, ENCRYPTED_PREVIEW);
    }
  } catch (e) {
    console.warn('message notification failed', e);
  }

  return msg;
}

export async function getMessages(userAId: string, userBId: string, limit = 100): Promise<Message[]> {
  const { data } = await supabase
    .from('messages')
    .select('*')
    .or(`and(sender_id.eq.${userAId},receiver_id.eq.${userBId}),and(sender_id.eq.${userBId},receiver_id.eq.${userAId})`)
    .order('created_at', { ascending: false })
    .limit(limit);
  // Newest `limit` messages fetch karo, phir screen ke liye purane se naye order me rakho.
  const rows = Array.isArray(data) ? (data as Message[]).slice().reverse() : [];
  // Chat kholne par: naye devices (reinstall/naya phone) ko purane messages ki key share karo.
  if (limit > 1 && rows.length) shareDirectKeys(rows as unknown as Parameters<typeof shareDirectKeys>[0]);
  return decryptRows(rows);
}

export async function markMessagesAsSeen(senderId: string, receiverId: string): Promise<void> {
  await supabase.from('messages').update({ is_seen: true }).eq('sender_id', senderId).eq('receiver_id', receiverId).eq('is_seen', false);
}

export async function getMutualFollows(userId: string): Promise<Profile[]> {
  const { data: following } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', userId)
    .eq('status', 'accepted');
  const followingIds = (following || []).map((f: { following_id: string }) => f.following_id);
  if (followingIds.length === 0) return [];

  const { data: followers } = await supabase
    .from('follows')
    .select('follower_id, profiles!follows_follower_id_fkey(*)')
    .eq('following_id', userId)
    .eq('status', 'accepted')
    .in('follower_id', followingIds);
  return hideBlockers(Array.isArray(followers) ? (followers as any[]).map(f => f.profiles as Profile).filter(Boolean) : []);
}

export async function getMessagedProfiles(userId: string): Promise<Profile[]> {
  const { data: msgs } = await supabase
    .from('messages')
    .select('sender_id, receiver_id')
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
    .order('created_at', { ascending: false })
    .limit(500);

  const otherIds = Array.from(
    new Set(
      (msgs || [])
        .map((m: { sender_id: string; receiver_id: string }) =>
          m.sender_id === userId ? m.receiver_id : m.sender_id,
        )
        .filter((id: string) => id && id !== userId),
    ),
  );

  if (otherIds.length === 0) return [];

  const { data: profiles } = await supabase
    .from('profiles')
    .select('*')
    .in('user_id', otherIds);

  if (!profiles || !Array.isArray(profiles)) return [];
  const map = new Map<string, Profile>(profiles.map((p: Profile) => [p.user_id, p]));
  return otherIds.map((id) => map.get(id)).filter(Boolean) as Profile[];
}

export async function getUnreadCount(receiverId: string, senderId: string): Promise<number> {
  const { count } = await supabase
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('receiver_id', receiverId)
    .eq('sender_id', senderId)
    .eq('is_seen', false);
  return count || 0;
}

// ===================== NOTIFICATIONS =====================
export async function getNotifications(userId: string, page = 0): Promise<Notification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .range(page * 20, (page + 1) * 20 - 1);
  if (error) { console.error('getNotifications failed', error); return []; }
  const rows = Array.isArray(data) ? data : [];

  // Filter out direct message notifications — user requested chat notifications belong in the messages inbox only
  const filteredRows = rows.filter(n => n.type !== 'message' && n.type !== 'group_message');

  const actorIds = Array.from(new Set(filteredRows.map(n => n.actor_id).filter(Boolean))) as string[];
  const postIds = Array.from(new Set(filteredRows.map(n => n.post_id).filter(Boolean))) as string[];

  const videoIds = Array.from(new Set(filteredRows.filter(n => n.post_id && String(n.type || '').includes('video')).map(n => n.post_id))) as string[];

  const [profsRes, postsRes, reelsRes, storiesRes, videosRes] = await Promise.all([
    actorIds.length > 0
      ? supabase.from('profiles').select('*').in('user_id', actorIds)
      : Promise.resolve({ data: [] }),
    postIds.length > 0
      ? supabase.from('posts').select('id, image_url, caption').in('id', postIds)
      : Promise.resolve({ data: [] }),
    postIds.length > 0
      ? supabase.from('reels').select('id, video_url, thumbnail_url, caption').in('id', postIds)
      : Promise.resolve({ data: [] }),
    // For story notifications, post_id might be the story id or we can check stories
    postIds.length > 0
      ? supabase.from('stories').select('id, user_id, image_url, thumbnail_url, media_type').in('id', postIds)
      : Promise.resolve({ data: [] }),
    // Long videos (Videos tab) ka cover — notification ke side me photo
    videoIds.length > 0
      ? supabase.from('videos').select('id, video_url, thumbnail_url').in('id', videoIds)
      : Promise.resolve({ data: [] }),
  ]);
  const byVideoId = new Map((videosRes.data || []).map((v: any) => [v.id, v]));

  const byActorId = new Map((profsRes.data || []).map((pr: any) => [pr.user_id, pr]));
  const byPostId = new Map((postsRes.data || []).map((p: any) => [p.id, p]));
  const byReelId = new Map((reelsRes.data || []).map((r: any) => [r.id, r]));
  const byStoryId = new Map((storiesRes.data || []).map((s: any) => [s.id, s]));

  // Also, for story_like notifications where post_id might not be set or if post_id wasn't found,
  // fetch recent active story of the recipient (userId) so the thumbnail is always shown!
  let userRecentStory: any = null;
  const hasStoryNotifs = filteredRows.some(n => n.type === 'story_like' || n.type === 'story_reply');
  if (hasStoryNotifs) {
    try {
      const { data: stData } = await supabase
        .from('stories')
        .select('id, user_id, image_url, media_type')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      userRecentStory = stData;
    } catch {}
  }

  return filteredRows.map(n => {
    const actor = n.actor_id ? byActorId.get(n.actor_id) : undefined;
    let media_item: any = undefined;
    let postObj: any = undefined;

    const longVideo = n.post_id && String(n.type || '').includes('video') ? byVideoId.get(n.post_id) : undefined;
    if (longVideo) {
      media_item = {
        id: longVideo.id,
        thumbnail_url: longVideo.thumbnail_url || null,
        image_url: longVideo.thumbnail_url || null,
        video_url: longVideo.video_url || null,
        media_type: 'video',
        kind: 'video',
      };
    } else if (n.post_id) {
      if (n.type === 'reel_like' || n.type === 'reel_comment' || n.type === 'comment_reply' || n.type === 'new_reel') {
        const reel = byReelId.get(n.post_id);
        if (reel) {
          media_item = {
            id: reel.id,
            thumbnail_url: reel.thumbnail_url || null,
            video_url: reel.video_url || null,
            image_url: reel.thumbnail_url || null,
            media_type: 'video',
            caption: reel.caption,
            kind: 'reel',
          };
        }
      } else if (n.type === 'story_like' || n.type === 'story_reply' || n.type === 'new_story') {
        const story = byStoryId.get(n.post_id) || userRecentStory;
        if (story) {
          media_item = {
            id: story.id,
            image_url: story.image_url,
            thumbnail_url: story.thumbnail_url || story.image_url,
            media_type: story.media_type || 'image',
            kind: 'story',
          };
        }
      } else {
        // Default to post
        const p = byPostId.get(n.post_id);
        if (p) {
          postObj = p;
          media_item = {
            id: p.id,
            image_url: p.image_url,
            thumbnail_url: p.image_url,
            caption: p.caption,
            kind: 'post',
          };
        } else {
          // Check if it was a reel
          const r = byReelId.get(n.post_id);
          if (r) {
            media_item = {
              id: r.id,
              thumbnail_url: r.thumbnail_url,
              video_url: r.video_url,
              image_url: r.thumbnail_url,
              media_type: 'video',
              caption: r.caption,
              kind: 'reel',
            };
          }
        }
      }
    }

    if (!media_item && (n.type === 'story_like' || n.type === 'story_reply') && userRecentStory) {
      media_item = {
        id: userRecentStory.id,
        image_url: userRecentStory.image_url,
        thumbnail_url: userRecentStory.image_url,
        media_type: userRecentStory.media_type || 'image',
        kind: 'story',
      };
    }

    return {
      ...n,
      actor,
      post: postObj || n.post,
      media_item,
    } as Notification;
  });
}

export async function markNotificationsRead(userId: string): Promise<void> {
  await supabase.from('notifications').update({ is_read: true }).eq('user_id', userId).eq('is_read', false);
}

export async function createNotification(
  userId: string,
  type: Notification['type'],
  actorId?: string,
  postId?: string,
  commentId?: string,
  message?: string
): Promise<void> {
  const { error } = await supabase.from('notifications').insert({
    user_id: userId,
    actor_id: actorId || null,
    type,
    post_id: postId || null,
    comment_id: commentId || null,
    message: message || null,
  });
  // Video like/comment: DB me naya type abhi allow na ho tab bhi phone notification jaye
  if (error && type !== 'video_like' && type !== 'video_comment') throw error;

  const actor = actorId ? await getProfile(actorId) : null;
  const who = actor?.username || 'Someone';
  const titles: Partial<Record<Notification['type'], string>> = {
    like: `${who} liked your post`,
    reel_like: `${who} liked your reel`,
    story_like: `${who} liked your story`,
    comment: `${who} commented on your post`,
    reel_comment: `${who} commented on your reel`,
    comment_reply: `${who} replied to your comment`,
    follow: `${who} followed you`,
    follow_request: `${who} sent a follow request`,
    follow_accepted: `${who} accepted your follow request`,
    message: `New message from ${who}`,
    new_story: `${who} added a new story`,
    story_reply: `${who} replied to your story`,
    new_post: `${who} added a new post`,
    new_reel: `${who} added a new reel`,
    new_video: `${who} uploaded a new video`,
    group_mention: `${who} mentioned you in a group`,
    group_message: `New group message from ${who}`,
    group_call: `📞 Group call from ${who}`,
    comment_like: `${who} liked your comment`,
    reel_comment_like: `${who} liked your comment on a reel`,
    video_comment_like: `${who} liked your comment on a video`,
    mention: `${who} mentioned you in a comment`,
    reel_mention: `${who} mentioned you in a comment on a reel`,
    video_mention: `${who} mentioned you in a comment on a video`,
    video_like: `${who} liked your video`,
    video_comment: `${who} commented on your video`,
  };
  const title = titles[type];
  if (!title || message?.startsWith('📞') || message?.startsWith('📵')) return;
  // Group message/mention/call ka push groups.ts aur GroupCallContext khud bhejte hain — dobara nahi.
  if (type === 'group_message' || type === 'group_mention' || type === 'group_call') return;
  const isReelComment = type === 'reel_comment' || type === 'comment_reply';
  const isReelType = type.startsWith('reel_') || type === 'comment_reply';
  const reelUrl = postId
    ? `/reels?r=${postId}${isReelComment ? '&comments=1' : ''}`
    : '/reels';
  const pushBody = (message && message.trim())
    ? message
    : (type === 'reel_like' ? `${who} liked your reel.`
      : type === 'like' ? `${who} liked your post.`
      : type === 'story_like' ? `${who} liked your story.`
      : type === 'story_reply' ? `${who} replied to your story.`
      : type === 'reel_comment' ? `${who} commented on your reel.`
      : type === 'comment' ? `${who} commented on your post.`
      : type === 'comment_reply' ? `${who} replied to your comment.`
      : type === 'follow' ? `${who} started following you.`
      : type === 'follow_request' ? `${who} sent you a follow request.`
      : type === 'follow_accepted' ? `${who} accepted your follow request.`
      : type === 'new_reel' ? `${who} shared a new reel.`
      : type === 'new_post' ? `${who} shared a new post.`
      : type === 'new_story' ? `${who} added a new story.`
      : type === 'comment_like' ? `${who} liked your comment${message ? `: "${message}"` : '.'}`
      : type === 'reel_comment_like' ? `${who} liked your reel comment${message ? `: "${message}"` : '.'}`
      : type === 'video_comment_like' ? `${who} liked your video comment${message ? `: "${message}"` : '.'}`
      : type === 'mention' ? `${who} mentioned you in a comment${message ? `: "${message}"` : '.'}`
      : type === 'reel_mention' ? `${who} mentioned you in a reel comment${message ? `: "${message}"` : '.'}`
      : type === 'video_like' ? `${who} liked your video.`
      : type === 'video_comment' ? `${who} commented on your video${message ? `: "${message}"` : '.'}`
      : type === 'video_mention' ? `${who} mentioned you in a video comment${message ? `: "${message}"` : '.'}`
      : `${who} sent you a notification.`);

  supabase.functions.invoke('send-call-push', {
    body: {
      receiverId: userId,
      title,
      body: pushBody,
      tag: `${type}-${postId || commentId || actorId || Date.now()}`,
      data: {
        url: type === 'comment_like' || type === 'mention'
          ? (postId ? `/post/${postId}${commentId ? `?comment=${commentId}` : ''}` : '/notifications')
          : type === 'reel_comment_like' || type === 'reel_mention'
            ? (postId ? `/reels?r=${postId}&comments=1${commentId ? `&c=${commentId}` : ''}` : '/reels')
            : type === 'video_comment_like' || type === 'video_mention' || type === 'video_like' || type === 'video_comment'
              ? (postId ? `/videos/${postId}${commentId ? `?comment=${commentId}` : ''}` : '/videos')
              : type === 'message' && actorId
          ? `/chat/${actorId}`
          : (type === 'group_message' || type === 'group_mention' || type === 'group_call')
            ? (postId ? `/group/${postId}` : '/chat')
            : (type === 'new_story' || type === 'story_reply') && actorId
            ? `/stories?u=${actorId}`
            : type === 'new_video'
              ? (postId ? `/videos/${postId}` : '/videos')
              : type === 'new_post'
                ? (postId ? `/post/${postId}` : '/')
                : isReelType || type === 'new_reel' ? reelUrl : '/notifications',
        icon: actor?.avatar_url || '/images/logo/logo-icon.svg',
      },
    },
  }).catch(() => {});
}

/** Phone notification text: media links ki jagah "📷 Photo" jaisa saaf text. */
export function phonePreview(content: string): string {
  const raw = content || '';
  const urls = raw.match(/https?:\/\/\S+/g) || [];
  let text = raw.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  if (!text && urls.length) {
    const u = (urls[0] || '').toLowerCase().split(/[?#]/)[0] || '';
    if (/\.(jpe?g|png|gif|webp|heic|bmp)$/.test(u)) text = '📷 Photo';
    else if (/\.(mp4|mov|webm|mkv|3gp)$/.test(u)) text = '🎥 Video';
    else if (/\.(mp3|m4a|aac|ogg|oga|wav|opus)$/.test(u) || u.includes('voice') || u.includes('audio')) text = '🎤 Voice message';
    else if (u.includes('/reel')) text = '🎬 Reel';
    else if (u.includes('/post')) text = '🖼️ Post';
    else text = '📎 Attachment';
  }
  if (!text) text = 'New message';
  return text.length > 80 ? `${text.slice(0, 80)}...` : text;
}

/** Sirf push bhejne ke liye (DB row already ho ya na ho). */
export async function sendPushTo(
  receiverId: string,
  title: string,
  body: string,
  url: string,
  tag?: string,
  icon?: string | null,
  extra?: Record<string, string | undefined>,
): Promise<void> {
  try {
    await supabase.functions.invoke('send-call-push', {
      body: {
        receiverId,
        title,
        body,
        tag: tag || `${title}-${Date.now()}`,
        data: {
          url,
          icon: icon || '/images/logo/logo-icon.svg',
          ...(extra || {}),
        },
      },
    });
  } catch {
    // push fail hone se app flow na ruke
  }
}

/** Naya post/reel/video/story par followers ko notification + push. */
export async function notifyFollowersOfNewContent(
  authorId: string,
  kind: 'new_post' | 'new_reel' | 'new_video' | 'new_story',
  contentId?: string,
  caption?: string | null,
): Promise<void> {
  try {
    const { data: followers } = await supabase
      .from('follows')
      .select('follower_id')
      .eq('following_id', authorId)
      .eq('status', 'accepted');
    const ids = Array.from(
      new Set((followers || []).map((f: { follower_id: string }) => f.follower_id).filter(Boolean)),
    ).filter((id) => id !== authorId);
    if (ids.length === 0) return;

    const author = await getProfile(authorId);
    const who = author?.username || 'Someone';
    const titles: Record<typeof kind, string> = {
      new_post: `${who} added a new post`,
      new_reel: `${who} added a new reel`,
      new_video: `${who} uploaded a new video`,
      new_story: `${who} added a new story`,
    };
    const url =
      kind === 'new_video'
        ? contentId ? `/videos/${contentId}` : '/videos'
        : kind === 'new_reel'
          ? contentId ? `/reels?r=${contentId}` : '/reels'
          : kind === 'new_story'
            ? `/stories?u=${authorId}`
            : contentId ? `/post/${contentId}` : '/';

    // new_story ki DB row already trigger se banti hai — dohra na ho.
    if (kind !== 'new_story') {
      await supabase.from('notifications').insert(
        ids.map((id) => ({
          user_id: id,
          actor_id: authorId,
          type: kind,
          post_id: contentId || null,
          message: caption || null,
        })),
      );
    }
    await Promise.all(
      ids.map((id) =>
        sendPushTo(id, titles[kind], caption || '', url, `${kind}-${contentId || Date.now()}`, author?.avatar_url),
      ),
    );
  } catch {
    // content publish ho gaya hai — notification fail ho to ignore
  }
}

/** "2 min 15 sec" jaisa readable duration. */
export function formatCallDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m === 0) return `${rest} sec`;
  if (rest === 0) return `${m} min`;
  return `${m} min ${rest} sec`;
}

/** Call khatam hone par duration DB me save. */
export async function saveCallLog(input: {
  callerId: string;
  receiverId: string;
  callType: 'audio' | 'video';
  status: 'answered' | 'missed' | 'declined';
  durationSec: number;
  startedAt?: string | null;
}): Promise<void> {
  try {
    await supabase.from('call_logs').insert({
      caller_id: input.callerId,
      receiver_id: input.receiverId,
      call_type: input.callType,
      status: input.status,
      duration_sec: Math.max(0, Math.round(input.durationSec)),
      started_at: input.startedAt || new Date().toISOString(),
      ended_at: new Date().toISOString(),
    });
  } catch {
    // table missing ho to app na toote
  }
}

export async function getUnreadNotificationsCount(userId: string): Promise<number> {
  const { count } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_read', false);
  return count || 0;
}

// ===================== VERIFICATION =====================
export async function submitVerificationRequest(reason: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  // Rejected request ke baad dobara request karne par purani row hi pending ho jaati hai.
  const { error } = await supabase
    .from('verification_requests')
    .upsert(
      { user_id: user.id, reason, status: 'pending', reviewed_at: null },
      { onConflict: 'user_id' },
    );
  if (error) throw error;
}

export async function getMyVerificationRequest(userId: string): Promise<VerificationRequest | null> {
  const { data } = await supabase
    .from('verification_requests')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  return data;
}

export async function getAllVerificationRequests(status?: string): Promise<VerificationRequest[]> {
  let query = supabase
    .from('verification_requests')
    .select('id, user_id, reason, status, reviewed_at, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (status) query = query.eq('status', status);
  const { data } = await query;
  if (!Array.isArray(data) || data.length === 0) return [];

  const userIds = [...new Set(data.map((v: any) => v.user_id).filter(Boolean))];
  const { data: profileRows } = await supabase
    .from('profiles')
    .select('user_id, username, avatar_url, is_verified')
    .in('user_id', userIds);
  const profileMap: Record<string, any> = {};
  (profileRows || []).forEach((p: any) => { profileMap[p.user_id] = p; });

  return data.map((v: any) => ({ ...v, profile: profileMap[v.user_id] || null }));
}

export async function approveVerification(requestId: string, userId: string): Promise<void> {
  await supabase.from('verification_requests').update({ status: 'approved', reviewed_at: new Date().toISOString() }).eq('id', requestId);
  await supabase.from('profiles').update({ is_verified: true }).eq('user_id', userId);
  await createNotification(userId, 'verified', undefined, undefined, undefined, 'Congratulations! Your account has been verified. 🎉');
}

export async function rejectVerification(requestId: string, userId: string): Promise<void> {
  await supabase.from('verification_requests').update({ status: 'rejected', reviewed_at: new Date().toISOString() }).eq('id', requestId);
  await createNotification(userId, 'verified', undefined, undefined, undefined, 'Your verification request has been rejected.');
}

// ===================== BLOCK / UNBLOCK =====================
/** Maine kin-kin ko block kiya hai (blocks: blocker -> blocked) */
export async function getBlockedUserIds(blockerId: string): Promise<string[]> {
  try {
    const { data } = await supabase.from('blocks').select('blocked_id').eq('blocker_id', blockerId);
    return (data || []).map((r: { blocked_id: string }) => r.blocked_id).filter(Boolean);
  } catch {
    return [];
  }
}

/** Kin-kin ne mujhe block kiya hai — unke phone par main "Pixelgram User" dikhta hoon, aur mere phone par woh */
export async function getBlockedByUserIds(blockedId: string): Promise<string[]> {
  try {
    const { data } = await supabase.from('blocks').select('blocker_id').eq('blocked_id', blockedId);
    return (data || []).map((r: { blocker_id: string }) => r.blocker_id).filter(Boolean);
  } catch {
    return [];
  }
}

export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  blockerCache = null;
  await supabase.from('blocks').upsert({ blocker_id: blockerId, blocked_id: blockedId });
}

export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  blockerCache = null;
  await supabase.from('blocks').delete().eq('blocker_id', blockerId).eq('blocked_id', blockedId);
}

export async function isBlocked(blockerId: string, blockedId: string): Promise<boolean> {
  const { data } = await supabase.from('blocks').select('id').eq('blocker_id', blockerId).eq('blocked_id', blockedId).maybeSingle();
  return !!data;
}

// ===================== ONLINE STATUS =====================
export async function setOnlineStatus(userId: string, isOnline: boolean): Promise<void> {
  await supabase.from('online_status').upsert({ user_id: userId, is_online: isOnline, last_seen_at: new Date().toISOString() });
}

export async function getOnlineStatus(userId: string): Promise<{ is_online: boolean; last_seen_at: string } | null> {
  const { data } = await supabase.from('online_status').select('is_online, last_seen_at').eq('user_id', userId).maybeSingle();
  return data;
}

// ===================== STORY LIKES & VIEWS =====================
export async function toggleStoryLike(storyId: string, userId: string, isLiked: boolean): Promise<void> {
  if (isLiked) {
    await supabase.from('story_likes').delete().eq('story_id', storyId).eq('user_id', userId);
    await supabase.rpc('decrement_story_likes', { story_id: storyId });
  } else {
    await supabase.from('story_likes').upsert({ story_id: storyId, user_id: userId });
    await supabase.rpc('increment_story_likes', { story_id: storyId });
  }
}

export async function isStoryLiked(storyId: string, userId: string): Promise<boolean> {
  const { data } = await supabase.from('story_likes').select('id').eq('story_id', storyId).eq('user_id', userId).maybeSingle();
  return !!data;
}

export async function getStoryLikers(storyId: string): Promise<Profile[]> {
  const { data, error } = await supabase
    .from('story_likes')
    .select('profiles!story_likes_user_id_fkey(*)')
    .eq('story_id', storyId)
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data.map((r: any) => r.profiles).filter(Boolean);
}

export async function recordStoryView(storyId: string, viewerId: string): Promise<void> {
  // Sirf pehli baar dekhne par count badhe (dobara kholne se fake views na badhe); apni story ka view count nahi hota
  const { data: story } = await supabase.from('stories').select('user_id').eq('id', storyId).maybeSingle();
  if (story?.user_id === viewerId) return;
  const { data, error } = await supabase
    .from('story_views')
    .upsert({ story_id: storyId, viewer_id: viewerId }, { onConflict: 'story_id,viewer_id', ignoreDuplicates: true })
    .select('id');
  if (!error && data && data.length > 0) await supabase.rpc('increment_story_views', { story_id: storyId });
}

// ===================== MARK MESSAGES SEEN (enhanced) =====================
export async function markConversationSeen(senderId: string, receiverId: string): Promise<void> {
  await supabase.from('messages')
    .update({ is_seen: true, seen_at: new Date().toISOString() })
    .eq('sender_id', senderId)
    .eq('receiver_id', receiverId)
    .eq('is_seen', false);
}

// ===================== USER REPORTS (new table) =====================
export async function reportUserProfile(reporterId: string, reportedUserId: string, reason: string, description: string): Promise<void> {
  // report_type is NOT NULL — must include 'user' as default value
  const { error } = await supabase.from('reports').insert({
    reporter_id: reporterId,
    reported_user_id: reportedUserId,
    report_type: 'user',
    reason,
    description: description || null,
    status: 'pending',
  });
  if (error) throw error;
}

export async function getUserReports(status?: string): Promise<any[]> {
  let query = supabase
    .from('reports')
    .select('id, reason, description, status, admin_action, admin_note, created_at, reporter_id, reported_user_id')
    .order('created_at', { ascending: false })
    .limit(100);
  if (status && status !== 'all') query = query.eq('status', status);
  const { data } = await query;
  if (!Array.isArray(data) || data.length === 0) return [];

  // Fetch reporter + reported profiles separately to avoid FK name issues
  const allUserIds = [...new Set([
    ...data.map((r: any) => r.reporter_id).filter(Boolean),
    ...data.map((r: any) => r.reported_user_id).filter(Boolean),
  ])];
  const { data: profileRows } = await supabase
    .from('profiles')
    .select('user_id, username, avatar_url, account_status')
    .in('user_id', allUserIds);
  const profileMap: Record<string, any> = {};
  (profileRows || []).forEach((p: any) => { profileMap[p.user_id] = p; });

  return data.map((r: any) => ({
    ...r,
    reporter: r.reporter_id ? profileMap[r.reporter_id] || null : null,
    reported: r.reported_user_id ? { ...(profileMap[r.reported_user_id] || {}), user_id: r.reported_user_id } : null,
  }));
}

export async function updateUserReportStatus(
  reportId: string,
  status: string,
  action?: string,
  adminNote?: string
): Promise<void> {
  await supabase.from('reports').update({ status, admin_action: action || null, admin_note: adminNote || null }).eq('id', reportId);
}

// ===================== ACCOUNT STATUS =====================
export async function setAccountStatus(
  userId: string,
  status: 'active' | 'suspended' | 'locked' | 'permanently_disabled',
  reason?: string,
  reporterId?: string  // if set, notify the reporter too
): Promise<void> {
  await supabase.from('profiles').update({
    account_status: status,
    is_suspended: status !== 'active',
    status_reason: reason || null,
    status_updated_at: new Date().toISOString(),
  }).eq('user_id', userId);

  if (status !== 'active') {
    const msgMap: Record<string, string> = {
      suspended: 'आपका अकाउंट अस्थायी रूप से निलंबित किया गया है।',
      locked: 'आपका अकाउंट समीक्षा के लिए लॉक किया गया है।',
      permanently_disabled: 'आपका अकाउंट स्थायी रूप से बंद कर दिया गया है।',
    };
    await supabase.from('notifications').insert({
      user_id: userId,
      type: 'suspended',
      message: msgMap[status] || 'अकाउंट स्टेटस बदला गया।',
    });
  } else {
    await supabase.from('notifications').insert({
      user_id: userId,
      type: 'broadcast',
      message: 'आपका अकाउंट बहाल कर दिया गया है। ✅',
    });
  }

  // Notify reporter that action was taken (without revealing details)
  if (reporterId) {
    await supabase.from('notifications').insert({
      user_id: reporterId,
      type: 'broadcast',
      message: status === 'active'
        ? 'जिस account को आपने report किया था, उसे restore किया गया।'
        : 'आपकी report की समीक्षा की गई और उचित कार्रवाई की गई। धन्यवाद! 🙏',
    });
  }
}

// ===================== APPEALS =====================
export async function submitAppeal(userId: string, appealText: string, appealPhotoUrl?: string): Promise<void> {
  await supabase.from('appeals').upsert({ user_id: userId, appeal_text: appealText, appeal_photo_url: appealPhotoUrl || null, status: 'pending' }, { onConflict: 'user_id' });
}

export async function getAllAppeals(status?: string): Promise<any[]> {
  let query = supabase
    .from('appeals')
    .select('id, user_id, appeal_text, appeal_photo_url, status, admin_note, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (status && status !== 'all') query = query.eq('status', status);
  const { data } = await query;
  if (!Array.isArray(data) || data.length === 0) return [];

  const userIds = [...new Set(data.map((a: any) => a.user_id).filter(Boolean))];
  const { data: profileRows } = await supabase
    .from('profiles')
    .select('user_id, username, avatar_url, account_status')
    .in('user_id', userIds);
  const profileMap: Record<string, any> = {};
  (profileRows || []).forEach((p: any) => { profileMap[p.user_id] = p; });

  return data.map((a: any) => ({ ...a, profile: profileMap[a.user_id] || null }));
}

export async function reviewAppeal(appealId: string, approved: boolean, userId: string, adminNote?: string): Promise<void> {
  await supabase.from('appeals').update({ status: approved ? 'approved' : 'rejected', admin_note: adminNote || null }).eq('id', appealId);
  if (approved) {
    await setAccountStatus(userId, 'active', 'Appeal approved');
    await supabase.from('notifications').insert({
      user_id: userId, type: 'broadcast', message: 'आपकी अपील स्वीकार की गई। अकाउंट बहाल कर दिया गया है। ✅',
    });
  } else {
    await supabase.from('notifications').insert({
      user_id: userId, type: 'broadcast', message: 'आपकी अपील अस्वीकार कर दी गई।',
    });
  }
}

// ===================== PROBLEM REPORTS (settings) =====================
export async function submitProblemReport(userId: string, problemType: string, description: string): Promise<void> {
  await supabase.from('problem_reports').insert({ user_id: userId, problem_type: problemType, description });
}

export async function getProblemReports(status?: string): Promise<any[]> {
  let query = supabase
    .from('problem_reports')
    .select('id, user_id, problem_type, description, status, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (status && status !== 'all') query = query.eq('status', status);
  const { data } = await query;
  if (!Array.isArray(data) || data.length === 0) return [];

  const userIds = [...new Set(data.map((p: any) => p.user_id).filter(Boolean))];
  const { data: profileRows } = await supabase
    .from('profiles')
    .select('user_id, username, avatar_url')
    .in('user_id', userIds);
  const profileMap: Record<string, any> = {};
  (profileRows || []).forEach((p: any) => { profileMap[p.user_id] = p; });

  return data.map((p: any) => ({ ...p, profile: profileMap[p.user_id] || null }));
}

// ===================== REPORTS (old — kept for compatibility) =====================
export async function submitReport(reportType: Report['report_type'], targetId: string | null, reason: string): Promise<void> {
  await supabase.from('reports').insert({ report_type: reportType, target_id: targetId, reason });
}

export async function getAllReports(status?: string): Promise<Report[]> {
  let query = supabase
    .from('reports')
    .select('*, profiles!reports_reporter_id_fkey(*)')
    .order('created_at', { ascending: false })
    .limit(50);
  if (status) query = query.eq('status', status);
  const { data } = await query;
  return Array.isArray(data) ? data.map(r => ({ ...r, reporter: r.profiles })) : [];
}

export async function updateReportStatus(reportId: string, status: Report['status']): Promise<void> {
  await supabase.from('reports').update({ status }).eq('id', reportId);
}

// ===================== BROADCAST =====================
export async function createBroadcast(title: string, message: string): Promise<void> {
  // 1) broadcast_notifications table में save करो
  const { error: broadcastErr } = await supabase.from('broadcast_notifications').insert({ title, message });
  if (broadcastErr) throw broadcastErr;

  // 2) सभी users को notifications भेजो (100 per batch to avoid Supabase limits)
  const { data: profiles, error: profilesErr } = await supabase
    .from('profiles')
    .select('user_id')
    .limit(1000);
  if (profilesErr || !profiles) return;

  const CHUNK = 100;
  for (let i = 0; i < profiles.length; i += CHUNK) {
    const chunk = profiles.slice(i, i + CHUNK);
    const notifs = chunk.map((p: { user_id: string }) => ({
      user_id: p.user_id,
      type: 'broadcast' as const,
      message: `📢 ${title}: ${message}`,
    }));
    await supabase.from('notifications').insert(notifs);
  }
}

export async function getBroadcasts(): Promise<BroadcastNotification[]> {
  const { data } = await supabase
    .from('broadcast_notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(20);
  return Array.isArray(data) ? data : [];
}

// ===================== ACTIVITY LOGS =====================
export async function logActivity(action: string, targetType?: string, targetId?: string, details?: string): Promise<void> {
  await supabase.from('activity_logs').insert({ action, target_type: targetType || null, target_id: targetId || null, details: details || null });
}

export async function getActivityLogs(page = 0): Promise<ActivityLog[]> {
  const { data } = await supabase
    .from('activity_logs')
    .select('*, profiles!activity_logs_actor_id_fkey(*)')
    .order('created_at', { ascending: false })
    .range(page * 50, (page + 1) * 50 - 1);
  return Array.isArray(data) ? data.map(l => ({ ...l, actor: l.profiles })) : [];
}

// ===================== ADMIN STATS =====================
export async function getAdminStats() {
  const [users, posts, stories, reports, verifications] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('posts').select('id', { count: 'exact', head: true }),
    supabase.from('stories').select('id', { count: 'exact', head: true }),
    supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('is_verified', true),
  ]);
  return {
    total_users: users.count || 0,
    total_posts: posts.count || 0,
    total_stories: stories.count || 0,
    pending_reports: reports.count || 0,
    verified_users: verifications.count || 0,
  };
}

// ===================== ADMIN USER ACTIONS =====================
export async function suspendUser(userId: string): Promise<void> {
  await setAccountStatus(userId, 'suspended', 'Admin action');
}

export async function unsuspendUser(userId: string): Promise<void> {
  await setAccountStatus(userId, 'active', undefined);
}

export async function makeAdmin(userId: string): Promise<void> {
  await supabase.from('profiles').update({ is_admin: true }).eq('user_id', userId);
}

export async function removeAdmin(userId: string): Promise<void> {
  await supabase.from('profiles').update({ is_admin: false }).eq('user_id', userId);
}

// ===================== STORAGE UPLOAD =====================
export async function uploadImage(bucket: 'avatars' | 'posts' | 'stories', file: File, userId: string): Promise<string> {
  if (bucket !== 'avatars') {
    try { const { uploadToB2 } = await import('./b2Upload'); return await uploadToB2(bucket, file, userId); }
    catch (error) { console.warn('B2 upload failed, using Supabase storage:', error); }
  }
  const ext = file.name.split('.').pop() || 'jpg';
  const filename = `${userId}/${Date.now()}.${ext}`;
  const { data, error } = await supabase.storage.from(bucket).upload(filename, file, { contentType: file.type, upsert: true });
  if (error) throw error;
  const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(data.path);
  return urlData.publicUrl;
}

export async function uploadVideo(bucket: 'stories' | 'reels', file: File, userId: string): Promise<string> {
  try { const { uploadToB2 } = await import('./b2Upload'); return await uploadToB2(bucket, file, userId); }
  catch (error) { console.warn('B2 upload failed, using Supabase storage:', error); }
  const ext = file.name.split('.').pop() || 'mp4';
  const filename = `${userId}/video_${Date.now()}.${ext}`;
  const { data, error } = await supabase.storage.from(bucket).upload(filename, file, { contentType: file.type, upsert: true });
  if (error) throw error;
  const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(data.path);
  return urlData.publicUrl;
}

// ===================== REELS =====================
export interface ReelMusic {
  track_id: string;
  title: string;
  artist: string;
  artwork_url?: string;
  preview_url: string;
  start_ms: number;
  duration_ms?: number;
  mute_original: boolean;
}

export interface Reel {
  id: string;
  user_id: string;
  video_url: string;
  thumbnail_url?: string;
  caption?: string;
  likes_count: number;
  views_count: number;
  comments_count: number;
  created_at: string;
  profile?: Profile;
  is_liked?: boolean;
  music_track_id?: string | null;
  music_title?: string | null;
  music_artist?: string | null;
  music_artwork_url?: string | null;
  music_preview_url?: string | null;
  music_start_ms?: number | null;
  music_duration_ms?: number | null;
  mute_original?: boolean | null;
}

export function decodeReelMusic(reel: Reel): Reel {
  const clean = cleanDisplayCaption(reel.caption);
  const match = (reel.caption || '').match(/<!--pixelgram_music:([\s\S]*?)-->/);
  if (match) {
    try {
      const meta = JSON.parse(match[1]);
      return {
        ...reel,
        caption: clean,
        music_track_id: reel.music_track_id || meta.id,
        music_title: reel.music_title || meta.title,
        music_artist: reel.music_artist || meta.artist,
        music_artwork_url: reel.music_artwork_url || meta.artwork,
        music_preview_url: reel.music_preview_url || meta.previewUrl,
        music_start_ms: reel.music_start_ms ?? (meta.startMs || 0),
        music_duration_ms: reel.music_duration_ms ?? meta.durationMs,
        mute_original: reel.mute_original ?? meta.muteOriginal,
      };
    } catch {}
  }
  return {
    ...reel,
    caption: clean,
  };
}

export async function getReelsFeed(limit = 20, offset = 0, onRows?: (rows: Reel[]) => void): Promise<Reel[]> {
  const { data, error } = await supabase
    .from('reels')
    .select('*, profile:profiles(id, user_id, username, full_name, avatar_url, is_verified, is_private)')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw error;
  // Feed ko remote auth verification par depend mat rakho. getUser() network
  // failure/refresh ke waqt poori reels query ko fail kar deta tha, jabki reel
  // rows pehle hi aa chuki hoti thin. Local persisted session enough hai for
  // the optional is_liked lookup; RLS still protects the database query.
  const rows = dropRestrictedRows(
    filterDeletedReels(dropLegacyReels((data || []) as Reel[])).map(decodeReelMusic),
  );
  // Show video rows immediately; account likes finish independently.
  return publishReelsFirst(rows, onRows, async () => {
    // Optional like decoration must not discard an already-loaded feed.
    try {
      const { data: { session } } = await withTimeout(supabase.auth.getSession(), 1500);
      if (!session?.user || rows.length === 0) return rows;
      const { data: likes, error: likesError } = await withTimeout(Promise.resolve(
        supabase.from('reel_likes').select('reel_id').eq('user_id', session.user.id).in('reel_id', rows.map(r => r.id))
      ), 1500);
      if (likesError) return rows;
      const likedSet = new Set((likes || []).map((l: { reel_id: string }) => l.reel_id));
      return rows.map(r => ({ ...r, is_liked: likedSet.has(r.id) }));
    } catch {
      return rows;
    }
  });
}

export async function recordReelView(reelId: string): Promise<void> {
  try {
    await supabase.rpc('increment_reel_views', { reel_id_input: reelId });
  } catch {
    // RPC not deployed yet — fail silently, view count just won't tick up
  }
}

export async function getReelById(reelId: string): Promise<Reel | null> {
  const { data, error } = await supabase
    .from('reels')
    .select('*, profile:profiles(id, user_id, username, full_name, avatar_url, is_verified, is_private)')
    .eq('id', reelId)
    .maybeSingle();
  if (error || !data) return null;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) return data as Reel;
  const { data: like } = await supabase
    .from('reel_likes').select('id').eq('reel_id', reelId).eq('user_id', session.user.id).maybeSingle();
  return decodeReelMusic({ ...data, is_liked: !!like } as Reel);
}

export async function getUserReels(userId: string): Promise<Reel[]> {
  const { data, error } = await supabase
    .from('reels')
    .select('*, profile:profiles(id, user_id, username, full_name, avatar_url, is_verified, is_private)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return filterDeletedReels(dropLegacyReels((data || []) as Reel[])).map(decodeReelMusic);
}

export async function createReel(
  userId: string,
  videoUrl: string,
  caption: string,
  thumbnailUrl?: string,
  music?: ReelMusic | null,
): Promise<string | null> {
  const cleanCap = cleanDisplayCaption(caption);
  const base = {
    user_id: userId, video_url: videoUrl, caption: cleanCap, thumbnail_url: thumbnailUrl || null,
  };
  const withMusic = music
    ? {
        ...base,
        music_track_id: music.track_id,
        music_title: music.title,
        music_artist: music.artist,
        music_artwork_url: music.artwork_url || null,
        music_preview_url: music.preview_url,
        music_start_ms: music.start_ms,
        music_duration_ms: music.duration_ms || null,
        mute_original: music.mute_original,
      }
    : base;
  let { data: created, error } = await supabase.from("reels").insert(withMusic).select("id").maybeSingle();
  if (error && music) {
    const fallbackCaption = encodePostMusic(cleanCap, music);
    const { data: retried, error: retryError } = await supabase.from("reels").insert({
      ...base,
      caption: fallbackCaption,
    }).select("id").maybeSingle();
    created = retried;
    error = retryError;
  }
  if (error) throw error;
  if (userId) void notifyFollowersOfNewContent(userId, "new_reel", created?.id, cleanCap);
  return created?.id ?? null;
}
export async function toggleReelLike(reelId: string, userId: string, isLiked: boolean): Promise<void> {
  try {
    if (isLiked) {
      await supabase.from('reel_likes').delete().eq('reel_id', reelId).eq('user_id', userId);
      await supabase.rpc('decrement_reel_likes', { reel_id: reelId });
    } else {
      await supabase.from('reel_likes').insert({ reel_id: reelId, user_id: userId });
      await supabase.rpc('increment_reel_likes', { reel_id: reelId });
    }
  } catch {
    // silently ignore RPC errors
  }
}

export async function deleteReel(reelId: string): Promise<void> {
  markReelDeleted(reelId);
  // Verify karte hain, warna RLS/network fail hone par UI "deleted" dikhata
  // tha aur refresh par reel wapas aa jaati thi.
  const { error } = await supabase.from('reels').delete().eq('id', reelId);
  if (error) throw error;
  // Local hide list delete ko permanent bana deti hai.
}

/** Keeps the hidden music tag when the owner edits the visible caption. */
function replaceVisibleCaption(raw: string | null | undefined, next: string): string {
  const tag = (raw || '').match(/<!--pixelgram_music:[\s\S]*?-->/)?.[0];
  const clean = next.trim();
  if (!tag) return clean;
  return clean ? `${clean}\n\n${tag}` : tag;
}

export async function updateReelCaption(reelId: string, caption: string): Promise<string> {
  const { data: row } = await supabase.from('reels').select('caption').eq('id', reelId).maybeSingle();
  const { data, error } = await supabase
    .from('reels')
    .update({ caption: replaceVisibleCaption(row?.caption, caption) })
    .eq('id', reelId)
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Reel title could not be saved');
  return caption.trim();
}

export async function updatePostCaption(postId: string, caption: string): Promise<string> {
  const { data: row } = await supabase.from('posts').select('caption').eq('id', postId).maybeSingle();
  const { data, error } = await supabase
    .from('posts')
    .update({ caption: replaceVisibleCaption(row?.caption, caption) || null })
    .eq('id', postId)
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Post title could not be saved');
  return caption.trim();
}

export const REEL_REPORT_REASONS = [
  'Galat / gandi (inappropriate) reel',
  'Fake reel / jhooti jaankari',
  'Owner ki permission ke bina upload ki gayi',
  'Fake account se upload ki gayi',
  'Spam ya dhokha (scam)',
] as const;

export async function reportReel(reel: Pick<Reel, 'id' | 'user_id'>, reason: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const { error } = await supabase.from('reports').insert({
    reporter_id: session?.user?.id,
    reported_user_id: reel.user_id,
    report_type: 'post',
    target_id: reel.id,
    reason: `Reel report: ${reason}`,
    description: `reel_id: ${reel.id}`,
    status: 'pending',
  });
  if (error) throw error;
}

export async function reportPost(post: { id: string; user_id: string }, reason: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const { error } = await supabase.from('reports').insert({
    reporter_id: session?.user?.id,
    reported_user_id: post.user_id,
    report_type: 'post',
    target_id: post.id,
    reason: `Post report: ${reason}`,
    description: `post_id: ${post.id}`,
    status: 'pending',
  });
  if (error) throw error;
}

export const VIDEO_REPORT_REASONS = REEL_REPORT_REASONS.map(r => r.replace(/reel/gi, 'video'));

export async function reportVideo(video: { id: string; user_id: string }, reason: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const { error } = await supabase.from('reports').insert({
    reporter_id: session?.user?.id,
    reported_user_id: video.user_id,
    report_type: 'post',
    target_id: video.id,
    reason: `Video report: ${reason}`,
    description: `video_id: ${video.id}`,
    status: 'pending',
  });
  if (error) throw error;
}

// ===================== REEL COMMENTS =====================
export interface ReelComment {
  id: string;
  reel_id: string;
  user_id: string;
  parent_id: string | null;
  content: string;
  created_at: string;
  profile?: Profile;
}

export async function getReelComments(reelId: string): Promise<ReelComment[]> {
  const { data, error } = await supabase
    .from('reel_comments')
    .select('*')
    .eq('reel_id', reelId)
    .order('created_at', { ascending: true })
    .limit(200);
  if (error || !data || data.length === 0) return [];

  // Fetch profiles separately instead of relying on a named FK relationship
  // for the embedded join — avoids breaking silently if the DB's foreign
  // key constraint name doesn't match what PostgREST expects.
  const userIds = Array.from(new Set(data.map((c: any) => c.user_id).filter(Boolean)));
  let profileMap: Record<string, Profile> = {};
  if (userIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('*')
      .in('user_id', userIds);
    profileMap = Object.fromEntries((profiles || []).map((p: any) => [p.user_id, p]));
  }
  return data.map((c: any) => ({ ...c, profile: profileMap[c.user_id] })) as ReelComment[];
}

export async function addReelComment(reelId: string, content: string, parentId?: string | null): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData.session?.user?.id;
  if (!uid) throw new Error('Comment karne ke liye login karein');
  const { error } = await supabase.from('reel_comments').insert({
    reel_id: reelId,
    user_id: uid,
    content,
    parent_id: parentId || null,
  });
  if (error) throw error;
}

export async function deleteReelComment(commentId: string): Promise<void> {
  await supabase.from('reel_comments').delete().eq('id', commentId);
}

export async function getReelCommentsCount(reelId: string): Promise<number> {
  const { count } = await supabase
    .from('reel_comments')
    .select('id', { count: 'exact', head: true })
    .eq('reel_id', reelId);
  return count || 0;
}


// ===================== STORY VIEWERS (Instagram-style) =====================
export interface StoryViewer {
  profile: Profile;
  viewed_at: string;
  liked: boolean;
}

/** Story par kis-kis ne dekha (aur unme se kisne like kiya) — owner ke liye. */
export async function getStoryViewers(storyId: string): Promise<StoryViewer[]> {
  const [viewsRes, likesRes] = await Promise.all([
    supabase
      .from('story_views')
      .select('created_at, profiles!story_views_viewer_id_fkey(*)')
      .eq('story_id', storyId)
      .order('created_at', { ascending: false }),
    supabase.from('story_likes').select('user_id').eq('story_id', storyId),
  ]);
  const likedSet = new Set(((likesRes.data as { user_id: string }[] | null) || []).map(l => l.user_id));
  const rows = (viewsRes.data as any[] | null) || [];
  return rows
    .map(r => ({
      profile: r.profiles as Profile,
      viewed_at: r.created_at as string,
      liked: likedSet.has(r.profiles?.user_id),
    }))
    .filter(v => !!v.profile);
}

// ===================== SONG / MUSIC PAGE =====================
/** Ek gaane par bane saare reels (sabse purana pehle — original creator pata chale). */
export async function getReelsByMusic(trackId: string): Promise<Reel[]> {
  const { data, error } = await supabase
    .from('reels')
    .select('*, profile:profiles(id, user_id, username, full_name, avatar_url, is_verified, is_private)')
    .eq('music_track_id', trackId)
    .order('created_at', { ascending: true });
  if (error) return [];
  return filterDeletedReels(dropLegacyReels((data || []) as Reel[])).map(decodeReelMusic);
}

// ===================== CHAT MEDIA UPLOAD (Photo, Video, Audio) =====================
/** Chat photo/video upload with 1-100% progress (WhatsApp jaisa). Fail hone par purana upload try hota hai. */
export async function uploadChatMediaWithProgress(
  file: File,
  userId: string,
  onProgress: (percent: number) => void,
  pathPrefix?: string,
): Promise<string> {
  const isVideo = file.type.startsWith('video/');
  const ext = (file.name.split('.').pop() || (isVideo ? 'mp4' : 'jpg')).toLowerCase().replace(/[^a-z0-9]/g, '') || (isVideo ? 'mp4' : 'jpg');
  const path = `${pathPrefix || userId}/chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
  try {
    const { uploadToB2 } = await import('./b2Upload');
    return await uploadToB2('chat', file, userId, onProgress, path);
  } catch (err) {
    console.warn('Resumable chat upload failed, falling back:', err);
    const url = await uploadChatMedia(file, userId, file.name);
    onProgress(100);
    return url;
  }
}

export async function uploadChatMedia(file: File | Blob, userId: string, originalName?: string): Promise<string> {
  const isVideo = file.type.startsWith('video/');
  const isAudio = file.type.startsWith('audio/');
  const ext = originalName ? originalName.split('.').pop() || '' : (isAudio ? 'webm' : isVideo ? 'mp4' : 'jpg');
  const filename = `${userId}/chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext || (isAudio ? 'webm' : isVideo ? 'mp4' : 'jpg')}`;

  try {
    const { uploadToB2 } = await import('./b2Upload');
    const typed = file.type ? file : new Blob([file], { type: isAudio ? 'audio/webm' : isVideo ? 'video/mp4' : 'image/jpeg' });
    return await uploadToB2('chat', typed, userId, undefined, filename);
  } catch (error) {
    console.warn('B2 chat upload failed, using Supabase storage:', error);
  }

  const preferredBucket = isVideo ? 'reels' : isAudio ? 'posts' : 'posts';
  const candidateBuckets = [preferredBucket, 'posts', 'stories', 'avatars', 'group-media'];
  let publicUrl = '';
  let lastError: any = null;

  for (const bucket of candidateBuckets) {
    try {
      const { data, error } = await supabase.storage.from(bucket).upload(filename, file, {
        contentType: file.type || (isAudio ? 'audio/webm' : isVideo ? 'video/mp4' : 'image/jpeg'),
        upsert: true,
      });
      if (!error && data) {
        const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(data.path);
        if (urlData?.publicUrl) {
          publicUrl = urlData.publicUrl;
          break;
        }
      } else {
        lastError = error;
      }
    } catch (e) {
      lastError = e;
    }
  }

  if (!publicUrl) {
    throw lastError || new Error('Upload failed');
  }
  return publicUrl;
}
