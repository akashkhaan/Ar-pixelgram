// लोग/डिस्कवर पेज — Accounts list (SETSM design: glossy 3D cards + animated Follow button; profile tap old profile page kholta hai)
import React, { useState, useEffect, useCallback } from 'react';
import StoryRing from '@/components/common/StoryRing';
import { useNavigate } from 'react-router-dom';
import MobileLayout from '@/components/layouts/MobileLayout';
import { useAuth } from '@/contexts/AuthContext';
import { getAllProfiles, getFollowStatus, followUser, unfollowUser, createNotification } from '@/services/api';
import type { Profile } from '@/types/types';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import GlassSearch from '@/components/common/GlassSearch';
import { readScreenCache, writeScreenCache } from '@/lib/screenCache';
import PullToRefresh from '@/components/common/PullToRefresh';

import { PEOPLE_ACCOUNTS_CSS, PlusIcon, VerifiedIcon, hueOf, playFollowFx, playProfileOpen, replayBtnAnim } from './peopleAccounts';

type PeopleCache = { profiles: Profile[]; followMap: Record<string, 'accepted' | 'pending' | null> };

const PeoplePage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  // Pichhli baar ki list turant dikhao; naya data peeche se aakar badal deta hai.
  const cacheKey = user ? `people:${user.id}` : null;
  const [cached] = useState(() => readScreenCache<PeopleCache>(cacheKey));
  const [profiles, setProfiles] = useState<Profile[]>(cached?.profiles ?? []);
  const [filtered, setFiltered] = useState<Profile[]>(cached?.profiles ?? []);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(!cached);
  const [followMap, setFollowMap] = useState<Record<string, 'accepted' | 'pending' | null>>(cached?.followMap ?? {});
  const followMapRef = React.useRef(followMap);
  followMapRef.current = followMap;
  const [followLoading, setFollowLoading] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      const all = await getAllProfiles(0, 100);
      const others = all.filter(p => p.user_id !== user?.id);
      setProfiles(others);
      setFiltered(others);
      setLoading(false);

      if (user) {
        const statusEntries = await Promise.all(
          others.map(async p => [p.user_id, await getFollowStatus(user.id, p.user_id)] as [string, 'accepted' | 'pending' | null])
        );
        const map = Object.fromEntries(statusEntries);
        setFollowMap(map);
        writeScreenCache<PeopleCache>(`people:${user.id}`, { profiles: others, followMap: map });
      }
    } catch (err) {
      console.error('Failed to load profiles:', err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!search.trim()) {
      setFiltered(profiles);
      return;
    }
    const q = search.toLowerCase();
    setFiltered(profiles.filter(p =>
      p.username.toLowerCase().includes(q) || (p.full_name || '').toLowerCase().includes(q)
    ));
  }, [search, profiles]);

  const handleFollow = async (profile: Profile, btn?: HTMLButtonElement | null) => {
    if (!user) return;
    const card = btn?.closest('.acc-item') as HTMLElement | null;
    const avatar = card?.querySelector('.acc-avatar') as HTMLElement | null;
    const hue = hueOf(profile.username || profile.user_id);
    setFollowLoading(prev => ({ ...prev, [profile.user_id]: true }));
    const status = followMap[profile.user_id];
    try {
      if (status === 'accepted' || status === 'pending') {
        await unfollowUser(profile.user_id, user.id);
        setFollowMap(prev => ({ ...prev, [profile.user_id]: null }));
        toast.success(`Unfollowed ${profile.username}`);
      } else {
        await followUser(profile.user_id, profile.is_private);
        if (profile.is_private) {
          setFollowMap(prev => ({ ...prev, [profile.user_id]: 'pending' }));
          if (btn) playFollowFx(btn, avatar, card, hue);
          await createNotification(profile.user_id, 'follow_request', user.id);
          toast.success('Follow request sent');
        } else {
          setFollowMap(prev => ({ ...prev, [profile.user_id]: 'accepted' }));
          if (btn) playFollowFx(btn, avatar, card, hue);
          await createNotification(profile.user_id, 'follow', user.id);
          toast.success(`Following ${profile.username}`);
        }
      }
    } catch (err) {
      console.error('Follow action failed:', err);
      toast.error('Action failed, please try again');
    } finally {
      setFollowLoading(prev => ({ ...prev, [profile.user_id]: false }));
      requestAnimationFrame(() => replayBtnAnim(btn ?? null, followMapRef.current[profile.user_id] != null));
    }
  };

  return (
    <MobileLayout
      autoHideNav
      statusBarOverlay
      headerAction={
        <GlassSearch
          placeholder="Search by name or username..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      }
    >
      <style>{PEOPLE_ACCOUNTS_CSS}</style>

      <PullToRefresh onRefresh={load}>
      <div className="people-accounts">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3">
            <Loader2 className="w-8 h-8 animate-spin acc-state" />
            <span className="acc-state">Loading people...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center px-6">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-3 text-2xl bg-[var(--acc-tint)] border border-[var(--acc-line)]">
              🔍
            </div>
            <p className="text-sm font-semibold" style={{ color: 'var(--acc-text)' }}>No people found</p>
            <p className="text-xs mt-1" style={{ color: 'var(--acc-muted)' }}>Try searching with a different name or username</p>
          </div>
        ) : (
          <main className="acc-list" aria-label="Accounts">
            {filtered.map(profile => {
              const status = followMap[profile.user_id];
              const isFollowLoading = !!followLoading[profile.user_id];
              const isFollowed = status === 'accepted';
              const isPending = status === 'pending';
              const displayName = profile.full_name || `@${profile.username}`;
              const initial = (profile.full_name || profile.username || '?').charAt(0).toUpperCase();

              return (
                <div
                  key={profile.id || profile.user_id}
                  className="acc-item"
                  onClick={e => playProfileOpen(e.currentTarget, hueOf(profile.username || profile.user_id), () => navigate(`/profile/${profile.user_id}`))}
                >
                  <StoryRing userId={profile.user_id}>
                  <button
                    type="button"
                    className={`acc-avatar${profile.avatar_url ? ' has-photo' : ''}`}
                    style={{ '--h': hueOf(profile.username || profile.user_id) } as React.CSSProperties}
                    
                    aria-label={`View ${profile.username}'s profile`}
                  >
                    {profile.avatar_url ? (
                      <img src={profile.avatar_url} alt={profile.username} loading="lazy" />
                    ) : (
                      <span aria-hidden="true">{initial}</span>
                    )}
                  </button>
                  </StoryRing>

                  <button
                    type="button"
                    className="acc-who"
                    
                  >
                    <div className="acc-user">
                      <span>{profile.username}</span>
                      {profile.is_verified && <VerifiedIcon />}
                    </div>
                    <div className="acc-name">{displayName}</div>
                  </button>

                  <button
                    type="button"
                    className={`acc-btn ${isFollowed ? 'is-on' : isPending ? 'is-pending' : ''}`}
                    onClick={e => { e.stopPropagation(); handleFollow(profile, e.currentTarget); }}
                    disabled={isFollowLoading}
                    aria-pressed={isFollowed || isPending}
                    aria-label={`${isFollowed || isPending ? 'Unfollow' : 'Follow'} ${profile.username}`}
                  >
                    <span className="in">
                      {isFollowLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isFollowed ? (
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
                </div>
              );
            })}
          </main>
        )}
      </div>
      </PullToRefresh>
    </MobileLayout>
  );
};

export default PeoplePage;
