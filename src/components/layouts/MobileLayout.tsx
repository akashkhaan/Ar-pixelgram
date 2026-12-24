import BottomNav from "@/components/layouts/BottomNav";
import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, Video, BookOpen, MessageCircle, User, Bell, Globe, Gamepad2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { cn } from '@/lib/utils';
import { useStatusBarOverlay } from '@/lib/statusBarOverlay';

interface MobileLayoutProps {
  children: React.ReactNode;
  hideNav?: boolean;
  hideHeader?: boolean; // top header (logo + notification bell) छिपाओ
  autoHideNav?: boolean; // scroll down पर bottom nav गायब, scroll up पर वापस (YouTube जैसा)
  fullscreen?: boolean; // header + nav दोनों छिपाओ, pure black bg (reels के लिए)
  noScroll?: boolean; // freeze page, only allow internal scroll (e.g. Chat)
  headerAction?: React.ReactNode; // header me notification bell ke bagal me dikhne wala action (jaise search)
  statusBarOverlay?: boolean; // APK me page ko time wali patti ke peeche tak full screen dikhao
  stickyContent?: boolean; // page ke andar position:sticky chalne do (Posts feed ke stacked cards)
}

const MobileLayout: React.FC<MobileLayoutProps> = ({ children, hideNav = false, hideHeader = false, autoHideNav = true, fullscreen = false, noScroll = false, stickyContent = false, headerAction, statusBarOverlay = false }) => {
  useStatusBarOverlay(statusBarOverlay && !fullscreen && !hideHeader);
  const location = useLocation();
  const [navHidden, setNavHidden] = useState(false);
  const lastScrollY = useRef(0);
  // Nav chhupne/dikhne par neeche ki padding badalti hai; us wajah se aaya scroll jump nav ko dobara toggle na kare
  const ignoreScrollUntil = useRef(0);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const scrollArea = mainRef.current;
    if (!autoHideNav || hideNav || !scrollArea) {
      setNavHidden(false);
      return;
    }
    const onScroll = () => {
      const y = Math.max(scrollArea.scrollTop, window.scrollY);
      const delta = y - lastScrollY.current;
      lastScrollY.current = y;
      if (y <= 40) { setNavHidden(false); return; }
      if (performance.now() < ignoreScrollUntil.current) return;
      if (delta > 6) {
        setNavHidden(prev => { if (!prev) ignoreScrollUntil.current = performance.now() + 450; return true; });
      } else if (delta < -6) {
        setNavHidden(prev => { if (prev) ignoreScrollUntil.current = performance.now() + 450; return false; });
      }
    };
    scrollArea.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollArea.removeEventListener('scroll', onScroll);
      window.removeEventListener('scroll', onScroll);
    };
  }, [autoHideNav, hideNav]);
  const { profile, user } = useAuth();
  const { t } = useLanguage();
  const unreadNotifications = useUnreadNotifications(user?.id);
  // fullscreen mode — reels की तरह pure black, no header, no nav
  if (fullscreen) {
    return (
      <div className="fixed inset-0 w-full bg-black overflow-hidden">
        {children}
      </div>
    );
  }

  const navItems = [
    { path: '/home', icon: Home, label: t('home') },
    { path: '/videos', icon: Video, label: 'वीडियो' },
    { path: '/people', icon: Globe, label: 'लोग' },
    { path: '/stories', icon: BookOpen, label: t('stories') },
    { path: '/chat', icon: MessageCircle, label: t('chat') },
    { path: '/profile', icon: User, label: t('profile') },
  ];

  return (
    <div className={cn("flex flex-col w-full max-w-lg mx-auto bg-background", noScroll ? "fixed inset-0 overflow-hidden" : "min-h-screen")}>
      {/* Premium Top Header */}
      {!hideHeader && (
      <header
        className="pg-app-header sticky top-0 z-40 flex items-center justify-between gap-3 px-4 py-3 glass-card border-b border-border/40"
        style={statusBarOverlay ? { paddingTop: 'calc(var(--pg-status-bar, 0px) + 0.75rem)' } : undefined}
      >
        {/* Time wali patti ke peeche halka parda, taaki time/battery hamesha padhe ja sakein */}
        {statusBarOverlay && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 bg-black/35 dark:bg-black/10" style={{ height: 'var(--pg-status-bar, 0px)' }} />
        )}
        {/* Logo with animated rainbow */}
        <Link to="/home" className="pg-app-logo flex items-center gap-2 shrink-0">
          <span className="text-xl font-black rainbow-text tracking-tight">Pixelgram</span>
        </Link>

        <div className="flex items-center justify-end gap-2 flex-1 min-w-0">
          {headerAction && <div className="flex-1 min-w-0 flex justify-end">{headerAction}</div>}
          {/* Games (sirf coins) — notification ke bagal me */}
          <Link to="/games" aria-label="Games" className="relative w-9 h-9 shrink-0 flex items-center justify-center rounded-full hover:bg-muted/60 transition-colors">
            <Gamepad2 className="w-5 h-5 text-foreground" />
          </Link>
          {/* Notifications */}
          <Link to="/notifications" className="relative w-9 h-9 shrink-0 flex items-center justify-center rounded-full hover:bg-muted/60 transition-colors">
            <Bell className="w-5 h-5 text-foreground" />
            {unreadNotifications > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex min-w-4 h-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground ring-2 ring-background">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </Link>
        </div>
      </header>
      )}

      {/* Main Content */}
      <main ref={mainRef} className={cn('flex-1', noScroll ? 'min-h-0 overflow-hidden flex flex-col' : stickyContent ? 'overflow-visible' : 'overflow-y-auto', !hideNav && !navHidden && 'pb-nav')}>
        {children}
      </main>

      {!hideNav && <BottomNav hidden={navHidden} />}

    </div>
  );
};

export default MobileLayout;
