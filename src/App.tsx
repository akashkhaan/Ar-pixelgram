import { signalAfterPaint } from '@/lib/nativeStartup.js';
import InAppBrowserModal from "@/components/common/InAppBrowserModal";
import React, { Suspense, useEffect } from "react";
import { useAuth } from '@/contexts/AuthContext';
import { resumeAllPendingUploads } from '@/services/persistentUploadQueue';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import { audioPlayerService } from "@/services/audioPlayerService";
import { Toaster } from "@/components/ui/sonner";
import PixelgramAssistant from "@/components/pixelgram-ai/PixelgramAssistant";
import { AuthProvider } from "@/contexts/AuthContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { RouteGuard } from "@/components/common/RouteGuard";
import { CallProvider, useCall } from "@/contexts/CallContext";
import { GroupCallProvider, useGroupCall } from "@/contexts/GroupCallContext";
import { CallOverlay, IncomingCallModal } from "@/components/call/CallOverlay";
import { IncomingGroupCallModal } from "@/components/call/IncomingGroupCallModal";
import GroupCallOverlay from "@/components/call/GroupCallOverlay";
import UploadProgressOverlay from "@/components/common/UploadProgressOverlay";
import AppUpdateSheet from "@/components/common/AppUpdateSheet";
import BackgroundPushSetup from "@/components/common/BackgroundPushSetup";
import MiniVideoPlayer from "@/components/videos/MiniVideoPlayer";
import { routes } from "./routes";
import { useVisitTracker } from "@/hooks/useVisitTracker";
import { prewarmScreens } from "@/lib/screenPrewarm";


const UploadAutoResumer: React.FC = () => {
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    try {
      void resumeAllPendingUploads();
    } catch (e) {
      console.warn("Upload resume error:", e);
    }
  }, [user?.id]);
  return null;
};

const ScreenPrewarmer: React.FC = () => {
  const { user } = useAuth();
  useEffect(() => {
    if (user) prewarmScreens();
  }, [user?.id]);
  return null;
};

const VisitTracker: React.FC = () => {
  useVisitTracker();
  return null;
};

const GlobalAudioAutoStopper: React.FC = () => {
  const location = useLocation();

  useEffect(() => {
    if (!location.pathname.startsWith('/song/')) {
      audioPlayerService.stop();
    }
  }, [location.pathname]);

  useEffect(() => {
    const stopAll = () => {
      audioPlayerService.stop();
      document.querySelectorAll('audio').forEach((a) => {
        try { a.pause(); } catch {}
      });
    };
    window.addEventListener('popstate', stopAll);
    window.addEventListener('appCallBackPressed', stopAll);
    window.addEventListener('pagehide', stopAll);
    return () => {
      window.removeEventListener('popstate', stopAll);
      window.removeEventListener('appCallBackPressed', stopAll);
      window.removeEventListener('pagehide', stopAll);
    };
  }, []);

  return null;
};

const StartupBackdrop: React.FC = () => {
  const { pathname } = useLocation();
  const isReels = ['/', '/home', '/reels'].includes(pathname);
  return <div className={isReels ? 'min-h-screen startup-reels' : 'min-h-screen bg-background'} aria-busy="true" />;
};

// This effect mounts only after the lazy route resolves, not before React paints.
const NativePageReady: React.FC = () => {
  const { pathname } = useLocation();
  const { loading, user } = useAuth();
  useEffect(() => {
    if (loading || (pathname === '/' && user)) return;
    return signalAfterPaint(() => {
      (window as any).__pgAppReady = true;
      try { (window as any).AndroidNotification?.setWebReady?.(); } catch {}
    }, requestAnimationFrame, cancelAnimationFrame);
  }, [pathname, loading, user?.id]);
  return null;
};

// Call ke Answer/Join se app khula ho to pehle home/reels load mat karo:
// sirf dark background + call screen. Call khatam (ya chhota) hote hi app normal khulta hai.
const isCallLaunchNow = (): boolean => {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { __pgCallLaunch?: boolean; AndroidNotification?: { isCallLaunch?: () => boolean } };
  if (w.__pgCallLaunch) return true;
  try { return !!w.AndroidNotification?.isCallLaunch?.(); } catch { return false; }
};

const CallLaunchGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const call = useCall();
  const group = useGroupCall();
  const [gated, setGated] = React.useState(isCallLaunchNow);
  const sawCall = React.useRef(false);
  const callOn = call.status !== 'idle' || group.active || !!group.incoming;
  useEffect(() => {
    if (!gated) return;
    if (callOn) sawCall.current = true;
    if ((sawCall.current && !callOn) || call.minimized || group.minimized) {
      (window as unknown as { __pgCallLaunch?: boolean }).__pgCallLaunch = false;
      setGated(false);
    }
  }, [gated, callOn, call.minimized, group.minimized]);
  useEffect(() => {
    if (!gated) return;
    // Splash turant hatao; call screen upar khud aa jayegi.
    try { (window as any).__pgAppReady = true; (window as any).AndroidNotification?.setWebReady?.(); } catch {}
    // Safety: call kabhi aaya hi nahi to 30s baad app normal khol do.
    const t = window.setTimeout(() => { if (!sawCall.current) setGated(false); }, 30000);
    return () => window.clearTimeout(t);
  }, [gated]);
  useEffect(() => {
    if (gated) return;
    try { document.documentElement.style.background = ''; document.body.style.background = ''; } catch {}
  }, [gated]);
  if (gated) return <div style={{ position: 'fixed', inset: 0, background: '#0B0B0F' }} aria-busy="true" />;
  return <>{children}</>;
};

const App: React.FC = () => {
  return (
    <LanguageProvider>
      <Router>
        <AuthProvider>
          <CallProvider>
            <GroupCallProvider>
              <VisitTracker />
              <GlobalAudioAutoStopper />
              <UploadAutoResumer />
              <ScreenPrewarmer />
              <CallLaunchGate>
              <RouteGuard>
                <Suspense fallback={<StartupBackdrop />}>
                <Routes>
                  {routes.map((route, index) => (
                    <Route
                      key={index}
                      path={route.path}
                      element={route.element}
                    />
                  ))}
                  <Route path="*" element={<Navigate to="/home" replace />} />
                </Routes>
                <NativePageReady />
                </Suspense>
              </RouteGuard>
              </CallLaunchGate>
              <IncomingCallModal />
              <IncomingGroupCallModal />
              <CallOverlay />
              <GroupCallOverlay />
              <UploadProgressOverlay />
              <MiniVideoPlayer />
              <InAppBrowserModal />
              <AppUpdateSheet />
              <BackgroundPushSetup />
              <PixelgramAssistant />
            </GroupCallProvider>
          </CallProvider>
        </AuthProvider>
        <Toaster />
      </Router>
    </LanguageProvider>
  );
};

export default App;
