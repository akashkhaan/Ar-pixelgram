import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Copy, Eye, EyeOff, Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import FacebookIcon from '@/components/icons/FacebookIcon';
import MobileLayout from '@/components/layouts/MobileLayout';
import { Button } from '@/components/ui/button';
import { supabase } from '@/db/supabase';
import { useAuth } from '@/contexts/AuthContext';
import useGoBack from '@/hooks/use-go-back';

interface FacebookTokenResult {
  accessToken: string;
  tokenType: string;
  expiresAt: string | null;
  facebookUser: {
    id: string;
    name?: string | null;
  } | null;
}

const ERR_MESSAGES: Record<string, string> = {
  not_configured: 'Meta App ID aur App Secret abhi Supabase secrets me set nahi kiye gaye hain.',
  unauthorized: 'Pehle Pixelgram account me login karein.',
  invalid_state: 'Security state invalid ya expire ho gaya. Dobara try karein.',
  redirect_not_allowed: 'Redirect URL allowlist me nahi hai.',
  oauth_exchange_failed: 'Facebook se token exchange fail hua. Meta App settings check karein.',
  missing_code: 'Facebook authorization code nahi mila.',
};

const formatExpiry = (iso?: string | null) => {
  if (!iso) return 'Meta ke hisaab se (short/long-lived)';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
};

const FacebookTokenPage: React.FC = () => {
  const goBack = useGoBack();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { session } = useAuth() as { session?: { access_token?: string } | null };

  const [busy, setBusy] = useState(false);
  const [exchanging, setExchanging] = useState(false);
  const [tokenData, setTokenData] = useState<FacebookTokenResult | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const handledCodeRef = useRef<string | null>(null);

  const authHeaders = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const jwt = data.session?.access_token || session?.access_token;
    if (!jwt) throw new Error('unauthorized');
    return { Authorization: `Bearer ${jwt}` };
  }, [session?.access_token]);

  const exchangeCode = useCallback(
    async (code: string, state: string) => {
      setExchanging(true);
      setErrorMsg(null);
      try {
        const headers = await authHeaders();
        const { data, error } = await supabase.functions.invoke('facebook-oauth-callback', {
          body: { code, state },
          headers,
        });
        if (error || data?.error) {
          const errKey = data?.error || error?.message || 'oauth_exchange_failed';
          throw new Error(errKey);
        }
        setTokenData({
          accessToken: data.accessToken,
          tokenType: data.tokenType || 'bearer',
          expiresAt: data.expiresAt || null,
          facebookUser: data.facebookUser || null,
        });
        toast.success('Facebook Access Token mil gaya!');
      } catch (e: any) {
        const key = String(e?.message || 'oauth_exchange_failed');
        const friendly = ERR_MESSAGES[key] || key;
        setErrorMsg(friendly);
        toast.error(friendly);
      } finally {
        setExchanging(false);
        navigate('/settings/facebook-token', { replace: true });
      }
    },
    [authHeaders, navigate],
  );

  useEffect(() => {
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const fbError = searchParams.get('error');
    const fbErrorDesc = searchParams.get('error_description');

    if (fbError) {
      const msg = fbErrorDesc || 'Facebook login cancel ya fail ho gaya.';
      setErrorMsg(msg);
      toast.error(msg);
      navigate('/settings/facebook-token', { replace: true });
      return;
    }

    if (code && state && handledCodeRef.current !== code) {
      handledCodeRef.current = code;
      void exchangeCode(code, state);
    }
  }, [searchParams, exchangeCode, navigate]);

  const onConnectFacebook = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const headers = await authHeaders();
      const redirectUri = `${window.location.origin}/settings/facebook-token`;
      const { data, error } = await supabase.functions.invoke('facebook-oauth-start', {
        body: { redirectUri },
        headers,
      });
      if (error || data?.error || !data?.url) {
        const errKey = data?.error || error?.message || 'not_configured';
        throw new Error(errKey);
      }

      // On Android/iOS Capacitor builds with @capacitor/browser installed, open official
      // Facebook OAuth inside Custom Tabs / SFSafariViewController (never an embedded WebView).
      const cap = (window as any)?.Capacitor;
      if (cap?.isNativePlatform?.() && cap?.Plugins?.Browser?.open) {
        await cap.Plugins.Browser.open({ url: data.url });
      } else {
        window.location.href = data.url;
      }
    } catch (e: any) {
      const key = String(e?.message || 'not_configured');
      const friendly = ERR_MESSAGES[key] || key;
      setErrorMsg(friendly);
      toast.error(friendly);
    } finally {
      setBusy(false);
    }
  };

  const onCopyToken = async () => {
    if (!tokenData?.accessToken) return;
    try {
      await navigator.clipboard.writeText(tokenData.accessToken);
      toast.success('Token copy ho gaya');
    } catch {
      toast.error('Copy nahi ho paya, manually select karein');
    }
  };

  const maskedToken = tokenData?.accessToken
    ? `${tokenData.accessToken.slice(0, 10)}${'•'.repeat(24)}${tokenData.accessToken.slice(-6)}`
    : '';

  return (
    <MobileLayout hideBottomNav>
      <div className="min-h-screen bg-background px-4 py-4 pb-10">
        <div className="flex items-center gap-3 mb-6">
          <button
            type="button"
            onClick={goBack}
            className="w-9 h-9 rounded-full flex items-center justify-center bg-muted hover:bg-muted/80"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg font-semibold">Facebook Access Token</h1>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#1877F2]/15 text-[#1877F2] flex items-center justify-center shrink-0">
              <FacebookIcon size={28} />
            </div>
            <div>
              <h2 className="font-semibold text-base">Official Facebook Login</h2>
              <p className="text-xs text-muted-foreground">
                Meta OAuth se login karke token seedha Pixelgram me paayein.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-muted/60 p-3 flex items-start gap-2.5 text-xs text-muted-foreground">
            <ShieldCheck className="w-4 h-4 text-[#1877F2] shrink-0 mt-0.5" />
            <span>
              Pixelgram kabhi aapka Facebook email ya password nahi mangta. Login official Facebook window me hota hai aur token automatically yahan wapas aa jata hai.
            </span>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {errorMsg}
            </div>
          )}

          {exchanging ? (
            <div className="flex flex-col items-center justify-center py-6 gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin text-[#1877F2]" />
              <span>Facebook token verify kiya ja raha hai...</span>
            </div>
          ) : tokenData ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Connected{tokenData.facebookUser?.name ? `: ${tokenData.facebookUser.name}` : ''}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-muted-foreground">Access Token</div>
                <div className="rounded-xl border border-border bg-muted/40 p-3 font-mono text-xs break-all select-all">
                  {showToken ? tokenData.accessToken : maskedToken}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Expires: {formatExpiry(tokenData.expiresAt)}
                </div>
              </div>

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={() => setShowToken((v) => !v)}
                >
                  {showToken ? <EyeOff className="w-4 h-4 mr-1.5" /> : <Eye className="w-4 h-4 mr-1.5" />}
                  {showToken ? 'Hide' : 'Show'}
                </Button>
                <Button type="button" className="flex-1 bg-[#1877F2] hover:bg-[#166FE5] text-white" onClick={onCopyToken}>
                  <Copy className="w-4 h-4 mr-1.5" />
                  Copy Token
                </Button>
              </div>

              <Button
                type="button"
                variant="ghost"
                className="w-full text-destructive hover:text-destructive"
                onClick={() => {
                  setTokenData(null);
                  setShowToken(false);
                  toast.success('Token screen se hata diya gaya');
                }}
              >
                <LogOut className="w-4 h-4 mr-1.5" />
                Clear Token
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              disabled={busy}
              onClick={onConnectFacebook}
              className="w-full bg-[#1877F2] hover:bg-[#166FE5] text-white h-11 font-medium"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <FacebookIcon size={18} className="mr-2" />
              )}
              Continue with Facebook
            </Button>
          )}
        </div>
      </div>
    </MobileLayout>
  );
};

export default FacebookTokenPage;
