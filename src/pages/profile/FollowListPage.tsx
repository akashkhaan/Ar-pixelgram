import { ArrowLeft, Loader2 } from 'lucide-react';
// Followers / Following list — Instagram स्टाइल
import StoryRing from '@/components/common/StoryRing';
import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import MobileLayout from '@/components/layouts/MobileLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import useGoBack from '@/hooks/use-go-back';
import { cn } from '@/lib/utils';
import { followUser, getFollowers, getFollowing, getFollowStatus, unfollowUser } from '@/services/api';
import type { Profile } from '@/types/types';
import GlassSearch from '@/components/common/GlassSearch';
import { RESTRICTED_DISPLAY_NAME, isAccountRestricted } from '@/lib/accountStatus';
import { PEOPLE_ACCOUNTS_CSS, PlusIcon, VerifiedIcon, hueOf, playFollowFx, playProfileOpen, replayBtnAnim } from '@/pages/people/peopleAccounts';

// प्रत्येक username से unique gradient
function userGradient(username: string) {
  let h = 0;
  for (let i = 0; i < username.length; i++) h = (h * 31 + username.charCodeAt(i)) & 0xffffff;
  const hue1 = h % 360;
  const hue2 = (hue1 + 40) % 360;
  return `linear-gradient(135deg, hsl(${hue1},70%,55%), hsl(${hue2},80%,45%))`;
}

const FollowListPage: React.FC = () => {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const goBack = useGoBack(userId ? "/profile/" + userId : "/profile");

  // pathname से type derive करो (/followers/... या /following/...)
  const type: 'followers' | 'following' = location.pathname.startsWith('/following') ? 'following' : 'followers';

  const [list, setList] = useState<Profile[]>([]);
  const [filtered, setFiltered] = useState<Profile[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!userId) return;
    (async () => {
      setLoading(true);
      const data = type === 'followers'
        ? await getFollowers(userId)
        : await getFollowing(userId);
      setList(data);
      setFiltered(data);

      // अपने following status preload करें
      if (user) {
        const statuses = await Promise.all(
          data.map(p => getFollowStatus(user.id, p.user_id).then(s => ({ id: p.user_id, s }))
        ));
        const ids = new Set(statuses.filter(x => x.s === 'accepted').map(x => x.id));
        setFollowingIds(ids);
        setPendingIds(new Set(statuses.filter(x => x.s === 'pending').map(x => x.id)));
      }
      setLoading(false);
    })();
  }, [userId, type, user]);

  useEffect(() => {
    if (!search.trim()) { setFiltered(list); return; }
    const q = search.toLowerCase();
    setFiltered(list.filter(p =>
      p.username.toLowerCase().includes(q) || (p.full_name || '').toLowerCase().includes(q)
    ));
  }, [search, list]);

  const handleToggleFollow = async (profile: Profile, btn?: HTMLButtonElement | null) => {
    if (!user || busyIds.has(profile.user_id)) return;
    const id = profile.user_id;
    const wasOn = followingIds.has(id) || pendingIds.has(id);
    const card = btn?.closest('.acc-item') as HTMLElement | null;
    const avatar = card?.querySelector('.acc-avatar') as HTMLElement | null;
    setBusyIds(prev => new Set(prev).add(id));
    let nowOn = wasOn;
    try {
      if (wasOn) {
        await unfollowUser(id, user.id);
        setFollowingIds(prev => { const s = new Set(prev); s.delete(id); return s; });
        setPendingIds(prev => { const s = new Set(prev); s.delete(id); return s; });
        nowOn = false;
        toast.success(`${profile.username} को unfollow किया`);
      } else {
        await followUser(id, profile.is_private);
        if (btn) playFollowFx(btn, avatar, card, hueOf(profile.username || id));
        if (!profile.is_private) {
          setFollowingIds(prev => new Set([...prev, id]));
          toast.success(`${profile.username} को follow किया`);
        } else {
          setPendingIds(prev => new Set([...prev, id]));
          toast.success('Follow request भेजी गई');
        }
        nowOn = true;
      }
    } catch (err) {
      console.error('Follow action failed:', err);
      toast.error('Action failed, please try again');
    } finally {
      setBusyIds(prev => { const s = new Set(prev); s.delete(id); return s; });
      requestAnimationFrame(() => replayBtnAnim(btn ?? null, nowOn));
    }
  };

  const isOwnProfile = userId === user?.id;

  return (
    <MobileLayout>
      <style>{PEOPLE_ACCOUNTS_CSS}</style>
      <div className="page-transition">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border sticky top-0 bg-background/95 backdrop-blur-sm z-10">
          <button onClick={goBack} className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-muted transition-colors">
            <ArrowLeft className="w-5 h-5 text-foreground" />
          </button>
          <h2 className="text-lg font-bold text-foreground flex-1">
            {type === 'followers' ? 'Followers' : 'Following'}
          </h2>
          <span className="text-sm text-muted-foreground">{list.length}</span>
        </div>

        {/* Search */}
        <div className="px-4 py-2.5 border-b border-border/50">
          <div className="relative">
            <GlassSearch
              placeholder="Search..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* List */}
        {loading ? (
          <div className="space-y-0">
            {Array.from({length: 8}).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3 border-b border-border/40">
                <div className="w-12 h-12 rounded-full bg-muted animate-pulse shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 w-32 bg-muted animate-pulse rounded-full" />
                  <div className="h-3 w-24 bg-muted animate-pulse rounded-full" />
                </div>
                <div className="h-8 w-20 bg-muted animate-pulse rounded-xl shrink-0" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center px-6">
            <p className="text-muted-foreground">
              {search ? 'कोई user नहीं मिला' : type === 'followers' ? 'अभी कोई follower नहीं' : 'कोई following नहीं'}
            </p>
          </div>
        ) : (
          <div className="people-accounts">
          <main className="acc-list pt-2" aria-label={type === 'followers' ? 'Followers' : 'Following'}>
            {filtered.map(profile => {
              const isMe = profile.user_id === user?.id;
              const isFollowing = followingIds.has(profile.user_id);
              const isPending = pendingIds.has(profile.user_id);
              const isBusy = busyIds.has(profile.user_id);
              // Suspended/locked account => Instagram jaisa "Pixelgram User"
              const hideIdentity = isAccountRestricted(profile);
              const shownUser = hideIdentity ? RESTRICTED_DISPLAY_NAME : profile.username;
              const displayName = hideIdentity ? '' : (profile.full_name || `@${profile.username}`);
              const initial = (profile.full_name || profile.username || '?').charAt(0).toUpperCase();
              const hue = hueOf(profile.username || profile.user_id);
              return (
                <div
                  key={profile.id || profile.user_id}
                  className="acc-item"
                  onClick={e => playProfileOpen(e.currentTarget, hue, () => navigate(`/profile/${profile.user_id}`))}
                >
                  <StoryRing userId={profile.user_id}>
                    <button
                      type="button"
                      className={`acc-avatar${!hideIdentity && profile.avatar_url ? ' has-photo' : ''}`}
                      style={{ '--h': hue } as React.CSSProperties}
                      aria-label={`View ${shownUser}'s profile`}
                    >
                      {!hideIdentity && profile.avatar_url ? (
                        <img src={profile.avatar_url} alt={shownUser} loading="lazy" />
                      ) : (
                        <span aria-hidden="true">{initial}</span>
                      )}
                    </button>
                  </StoryRing>

                  <button type="button" className="acc-who">
                    <div className="acc-user">
                      <span>{shownUser}</span>
                      {!hideIdentity && profile.is_verified && <VerifiedIcon />}
                    </div>
                    {displayName && <div className="acc-name">{displayName}</div>}
                  </button>

                  {!isMe ? (
                    <button
                      type="button"
                      className={`acc-btn ${isFollowing ? 'is-on' : isPending ? 'is-pending' : ''}`}
                      onClick={e => { e.stopPropagation(); handleToggleFollow(profile, e.currentTarget); }}
                      disabled={isBusy}
                      aria-pressed={isFollowing || isPending}
                      aria-label={`${isFollowing || isPending ? 'Unfollow' : 'Follow'} ${shownUser}`}
                    >
                      <span className="in">
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isFollowing ? (
                          <span>Following</span>
                        ) : isPending ? (
                          <span>Requested</span>
                        ) : (
                          <>
                            <PlusIcon />
                            <span>Follow</span>
                          </>
                        )}
                      </span>
                    </button>
                  ) : isOwnProfile ? (
                    <span className="acc-state shrink-0 pr-1">You</span>
                  ) : null}
                </div>
              );
            })}
          </main>
          </div>
        )}
      </div>
    </MobileLayout>
  );
};

export default FollowListPage;
