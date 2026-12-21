import { clearScreenCache } from '@/lib/screenCache';
import { clearSessionMarks, heartbeat } from '@/services/loginSessions';
import { saveCurrentAccount } from '@/lib/savedAccounts';
import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { ensureDevice, shareRecentKeys } from '@/services/e2ee';
import type { User } from '@supabase/supabase-js';
import { purgeLegacyMediaForUser } from '@/lib/legacyCleanup';
import { supabase } from '@/db/supabase';
import type { Profile } from '@/types/types';
import { getProfile, setOnlineStatus } from '@/services/api';
import { usePushSubscription } from '@/hooks/usePushSubscription';
import { useNativePush } from '@/hooks/useNativePush';
import { useNativeNotifications } from '@/hooks/useNativeNotifications';
import { withTimeout } from '@/lib/withTimeout';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  refreshProfile: async () => {},
  signOut: async () => {},
});

function getInitialCachedUser(): User | null {
  if (typeof window === 'undefined') return null;
  try {
    const directKey = 'sb-ojctcqahhkdehtgffzvx-auth-token';
    const directRaw = localStorage.getItem(directKey);
    if (directRaw) {
      const parsed = JSON.parse(directRaw);
      if (parsed?.user) return parsed.user as User;
    }
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.user) return parsed.user as User;
        }
      }
    }
    const savedRaw = localStorage.getItem('pixelgram_saved_accounts');
    if (savedRaw) {
      const list = JSON.parse(savedRaw);
      if (Array.isArray(list) && list.length > 0 && list[0]?.user_id) {
        return {
          id: list[0].user_id,
          email: list[0].email,
          user_metadata: {
            username: list[0].username,
            full_name: list[0].full_name,
            avatar_url: list[0].avatar_url,
          },
        } as unknown as User;
      }
    }
  } catch {}
  return null;
}

function getInitialCachedProfile(): Profile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('pixelgram_cached_profile');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(getInitialCachedUser);
  const [profile, setProfileState] = useState<Profile | null>(getInitialCachedProfile);
  const setProfile = useCallback((p: Profile | null) => {
    setProfileState(p);
    try {
      if (p) localStorage.setItem('pixelgram_cached_profile', JSON.stringify(p));
      else localStorage.removeItem('pixelgram_cached_profile');
    } catch {}
  }, []);
  const [loading, setLoading] = useState<boolean>(() => !getInitialCachedUser());

  // Register service worker + subscribe this device to Web Push so incoming
  // calls & messages can wake the phone even when the app is closed/locked.
  usePushSubscription(user?.id);
  useNativeNotifications(user?.id);
  useNativePush(user?.id);
  useEffect(() => {
    void ensureDevice(user?.id);
    // Thodi der baad: naye devices ko haal ke messages ki key share (WhatsApp jaisa "waiting" khatam).
    const t = window.setTimeout(() => shareRecentKeys(user?.id), 6000);
    return () => window.clearTimeout(t);
  }, [user?.id]);

  const refreshProfile = useCallback(async () => {
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (currentUser) {
        const p = await withTimeout(getProfile(currentUser.id));
        // Network error par purana profile mat mitao
        if (p) setProfile(p);
      }
    } catch (e) {
      console.error('refreshProfile failed', e);
    }
  }, []);

  // Retry getProfile until the DB trigger creates the row (handles new user race condition)
  const getProfileWithRetry = useCallback(async (userId: string, retries = 5, delayMs = 600): Promise<Profile | null> => {
    for (let i = 0; i < retries; i++) {
      try {
        const p = await withTimeout(getProfile(userId), 15000);
        if (p) return p;
      } catch (e) {
        // network/timeout — agla retry
        console.error('getProfile failed', e);
      }
      if (i < retries - 1) await new Promise(res => setTimeout(res, delayMs));
    }
    return null;
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
      if (session?.user) {
        const p = await getProfileWithRetry(session.user.id);
        if (p) setProfile(p);
      }
    }).catch((e) => {
      console.error('getSession failed', e);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // Deploy/service-worker reload ke dauran transient null callbacks ko logout
      // mat samjho. User ko sirf Supabase ke explicit SIGNED_OUT event par hatao.
      if (event === 'SIGNED_OUT') clearSessionMarks();
      if (session?.user) {
        setUser(session.user);
        if (session) saveCurrentAccount(session.user, profile, session);
      } else if (event === 'SIGNED_OUT') {
        setUser(null);
      }
      if (session?.user) {
        const userId = session.user.id;
        // Supabase auth callback ke andar await karke koi database/auth request
        // chalane se auth lock deadlock ho sakta hai. Callback ko turant return
        // karne do aur profile request next task me chalao.
        setTimeout(() => {
          getProfileWithRetry(userId, 5, 500)
            .then((p) => {
              if (p) setProfile(p);
            })
            .catch((e) => console.error('auth profile refresh failed', e));
        }, 0);
      } else if (event === 'SIGNED_OUT') {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Auto-save active account credentials for instant Facebook-style account switching
  useEffect(() => {
    if (user && profile) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session && user) {
          saveCurrentAccount(user, profile, session);
        }
      });
    }
  }, [user, profile]);

  // Purane band ho chuke project wale broken post/reel apne aap database se
  // hata do (sirf apne hi rows, ek baar).
  useEffect(() => {
    if (user?.id) void purgeLegacyMediaForUser(user.id);
  }, [user?.id]);


  // Login activity: is device ko record karo, aur remote logout hua ho to sign out
  useEffect(() => {
    if (!user?.id) return;
    const uid = user.id;
    let stopped = false;
    const check = () => {
      heartbeat(uid).then(async (kicked) => {
        if (kicked && !stopped) {
          stopped = true;
          await supabase.auth.signOut().catch(() => {});
          setUser(null);
          setProfile(null);
        }
      }).catch(() => {});
    };
    check();
    const iv = setInterval(check, 30000);
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { stopped = true; clearInterval(iv); document.removeEventListener('visibilitychange', onVis); };
  }, [user?.id]);

  // Realtime Presence / Online Status management
  useEffect(() => {
    if (!user?.id) return;
    const uid = user.id;

    try {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        setOnlineStatus(uid, true).catch(() => {});
      }
    } catch {}

    const interval = setInterval(() => {
      try {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          setOnlineStatus(uid, true).catch(() => {});
        }
      } catch {}
    }, 30000);

    const handleVisibility = () => {
      try {
        if (document.visibilityState === 'visible') {
          setOnlineStatus(uid, true).catch(() => {});
        } else {
          setOnlineStatus(uid, false).catch(() => {});
        }
      } catch {}
    };

    const handleUnload = () => {
      try {
        setOnlineStatus(uid, false).catch(() => {});
      } catch {}
    };

    window.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);

    return () => {
      clearInterval(interval);
      window.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
      try {
        setOnlineStatus(uid, false).catch(() => {});
      } catch {}
    };
  }, [user?.id]);

  const signOut = async () => {
    if (user?.id) { await setOnlineStatus(user.id, false).catch(() => {}); }
    await supabase.auth.signOut();
    clearScreenCache();
    setUser(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider value={{ user, profile, loading, refreshProfile, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};
