import { supabase } from "@/db/supabase";
import { withTimeout } from "@/lib/withTimeout";

export interface AssistantAccount {
  userId: string;
  fullName: string;
  username: string;
  avatarUrl: string | null;
  followers: number;
  following: number;
  posts: number;
  reels: number;
  videos: number;
}

/** Sirf signed-in user ka apna data; har count database se exact aata hai. */
export async function getOwnAssistantAccount(userId: string): Promise<AssistantAccount> {
  const request = Promise.all([
    supabase.from("profiles").select("user_id, username, full_name, avatar_url").eq("user_id", userId).maybeSingle(),
    supabase.from("follows").select("id", { count: "exact", head: true }).eq("following_id", userId).eq("status", "accepted"),
    supabase.from("follows").select("id", { count: "exact", head: true }).eq("follower_id", userId).eq("status", "accepted"),
    supabase.from("posts").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("reels").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("videos").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  const [profile, followers, following, posts, reels, videos] = await withTimeout(request, 20000);
  const failure = [profile, followers, following, posts, reels, videos].find((result) => result.error);
  if (failure?.error) throw failure.error;
  if (!profile.data) throw new Error("Profile not found");

  return {
    userId,
    fullName: profile.data.full_name?.trim() || profile.data.username,
    username: profile.data.username,
    avatarUrl: profile.data.avatar_url || null,
    followers: followers.count ?? 0,
    following: following.count ?? 0,
    posts: posts.count ?? 0,
    reels: reels.count ?? 0,
    videos: videos.count ?? 0,
  };
}
