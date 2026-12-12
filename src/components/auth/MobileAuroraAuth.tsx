import { saveCurrentAccount } from "@/lib/savedAccounts";
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/db/supabase';
import { getProfile, updateProfile } from '@/services/api';
import { withTimeout } from '@/lib/withTimeout';
import { toast } from 'sonner';
import { friendlyAuthError, afterSignupEmailNotice, resendSignupConfirmation } from '@/lib/authEmail';
import { findAccounts } from '@/services/passwordReset';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import './pixelgram-signin.css';

interface MobileAuroraAuthProps {
  initialMode?: 'login' | 'register';
}

type View = 'signin' | 'signup' | 'forgot';
type Msg = { text: string; ok?: boolean };
const EMPTY: Msg = { text: '' };

export const MobileAuroraAuth: React.FC<MobileAuroraAuthProps> = ({ initialMode = 'login' }) => {
  const [view, setViewState] = useState<View>(initialMode === 'register' ? 'signup' : 'signin');
  const navigate = useNavigate();

  // Phone dark mode / Android WebView auto-dark is screen ko kaala na kare: sirf is screen par white rakho
  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const meta = document.querySelector('meta[name="theme-color"]');
    const prev = { scheme: root.style.colorScheme, bodyBg: body.style.backgroundColor, theme: meta?.getAttribute('content') };
    root.style.colorScheme = 'only light';
    body.style.backgroundColor = '#ffffff';
    meta?.setAttribute('content', '#ffffff');
    return () => {
      root.style.colorScheme = prev.scheme;
      body.style.backgroundColor = prev.bodyBg;
      if (meta && prev.theme) meta.setAttribute('content', prev.theme);
    };
  }, []);

  // Inline messages + red-border fields (HTML jaisa)
  const [siMsg, setSiMsg] = useState<Msg>(EMPTY);
  const [suMsg, setSuMsg] = useState<Msg>(EMPTY);
  const [fgMsg, setFgMsg] = useState<Msg>(EMPTY);
  const [bad, setBad] = useState<string[]>([]);
  const isBad = (id: string) => (bad.includes(id) ? 'bad' : undefined);

  const setView = (v: View) => {
    setSiMsg(EMPTY); setSuMsg(EMPTY); setFgMsg(EMPTY); setBad([]);
    setViewState(v);
  };

  // Login form state
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginShowPass, setLoginShowPass] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);

  // Register form state
  const [regFirst, setRegFirst] = useState('');
  const [regLast, setRegLast] = useState('');
  const [regUser, setRegUser] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPass, setRegPass] = useState('');
  const [regShowPass, setRegShowPass] = useState(false);
  const [regLoading, setRegLoading] = useState(false);

  // Forgot form state
  const [fgId, setFgId] = useState('');
  const [fgLoading, setFgLoading] = useState(false);

  // Handle Login submission
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBad([]); setSiMsg(EMPTY);
    if (!loginUser.trim() || !loginPass) {
      setBad([!loginUser.trim() ? 'si_id' : 'si_pw']);
      setSiMsg({ text: 'Enter your details and password.' });
      return;
    }
    setLoginLoading(true);

    let data: Awaited<ReturnType<typeof supabase.auth.getUser>>['data'] | null = null;
    let loginError: string | null = null;

    try {
      const { data: fnData, error: fnError } = await supabase.functions.invoke('login-with-identifier', {
        body: { identifier: loginUser.trim(), password: loginPass },
      });
      if (fnError || fnData?.error) {
        loginError = fnData?.error || 'Invalid login credentials';
      } else if (fnData?.access_token && fnData?.refresh_token) {
        const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
          access_token: fnData.access_token,
          refresh_token: fnData.refresh_token,
        });
        if (sessionError) loginError = sessionError.message;
        else data = { user: sessionData.user };
      } else {
        loginError = 'Invalid login credentials';
      }
    } catch {
      loginError = null;
    }

    if (!data?.user && !loginError && loginUser.includes('@')) {
      const res = await supabase.auth.signInWithPassword({ email: loginUser.trim(), password: loginPass });
      if (res.error) loginError = res.error.message;
      else data = { user: res.data.user };
    }

    if (!data?.user && !loginError) loginError = 'Invalid login credentials';

    // Server function "not confirmed" ko bhi generic error bana deta hai — email par
    // seedha check karke batao ki email confirm nahi hua.
    if (!data?.user && loginError && loginError.toLowerCase().includes('invalid') && loginUser.includes('@')) {
      const chk = await supabase.auth.signInWithPassword({ email: loginUser.trim().toLowerCase(), password: loginPass });
      if (chk.data?.user) data = { user: chk.data.user };
      else if (chk.error && /not confirmed/i.test(chk.error.message)) loginError = 'Email not confirmed';
    }

    if (!data?.user && loginError) {
      setLoginLoading(false);
      const lowerErr = loginError.toLowerCase();

      if (lowerErr.includes('email not confirmed') || lowerErr.includes('not confirmed')) {
        setSiMsg({ text: 'Email not confirmed. Open the link in your inbox.' });
        toast.error('Email confirm nahi hua hai. Inbox me link kholo.', {
          duration: 8000,
          action: {
            label: 'Resend link',
            onClick: () => {
              void resendSignupConfirmation(loginUser).then((r) =>
                r.ok ? toast.success(r.message, { duration: 8000 }) : toast.error(r.message)
              );
            },
          },
        });
        return;
      }

      if (lowerErr.includes('invalid')) {
        setBad(['si_id', 'si_pw']);
        setSiMsg({ text: 'Incorrect username/email or password. Try again.' });
      } else {
        setSiMsg({ text: friendlyAuthError(loginError) });
      }
      return;
    }

    if (data?.user) {
      let profile: Awaited<ReturnType<typeof getProfile>> = null;
      let profileFetchFailed = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          profile = await withTimeout(getProfile(data.user.id), 15000);
          profileFetchFailed = false;
          if (profile) break;
        } catch (err) {
          console.error('getProfile failed during login', err);
          profileFetchFailed = true;
        }
        if (attempt < 2) await new Promise((res) => setTimeout(res, 600));
      }

      if (profile && profile.account_status === 'permanently_disabled') {
        await supabase.auth.signOut();
        setLoginLoading(false);
        navigate('/account-deleted');
        return;
      }

      if (!profile) {
        setLoginLoading(false);
        if (profileFetchFailed) {
          toast.error('Profile load nahi ho paaya. Internet check karein — aapka account safe hai.');
        }
        navigate('/home');
        return;
      }

      setLoginLoading(false);
      toast.success('Login successful!');
      supabase.auth.getSession().then(({ data: sData }) => { saveCurrentAccount(data.user, profile, sData.session, loginPass); }).catch(() => {});
      if (profile?.is_admin) {
        navigate('/admin');
      } else {
        navigate('/home');
      }
    } else {
      setLoginLoading(false);
      navigate('/home');
    }
  };

  // Handle Signup submission
  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBad([]); setSuMsg(EMPTY);
    const cleanUsername = regUser.toLowerCase().trim();
    const cleanEmail = regEmail.trim().toLowerCase();
    const wrong: string[] = [];
    if (!regFirst.trim()) wrong.push('su_fn');
    if (!regLast.trim()) wrong.push('su_ln');
    if (!cleanUsername || /\s/.test(cleanUsername)) wrong.push('su_un');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) wrong.push('su_em');
    if (!regPass) wrong.push('su_pw');
    if (wrong.length) {
      setBad(wrong);
      setSuMsg({ text: wrong.includes('su_un') && cleanUsername ? 'Username cannot contain spaces.' : 'Please fill all fields correctly.' });
      return;
    }
    if (!/^[a-z0-9_.]{3,20}$/.test(cleanUsername)) {
      setBad(['su_un']);
      setSuMsg({ text: 'Username must be 3-20 characters (letters, numbers, _ and .).' });
      return;
    }
    if (regPass.length < 6) {
      setBad(['su_pw']);
      setSuMsg({ text: 'Password must be at least 6 characters.' });
      return;
    }

    setRegLoading(true);
    const fullName = (regFirst.trim() + ' ' + regLast.trim()).trim();

    try {
      const { data: userExists } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('username', cleanUsername)
        .maybeSingle();

      if (userExists) {
        setBad(['su_un']);
        setSuMsg({ text: 'This username is already taken.' });
        setRegLoading(false);
        return;
      }

      const emailToUse = cleanEmail;

      const { data, error } = await supabase.auth.signUp({
        email: emailToUse,
        password: regPass,
        options: {
          data: {
            username: cleanUsername,
            full_name: fullName,
          },
        },
      });

      if (error) {
        if (/already registered|already exists/i.test(error.message)) {
          setBad(['su_em']);
          setSuMsg({ text: 'An account with this email already exists.' });
        } else {
          setSuMsg({ text: friendlyAuthError(error.message) });
        }
        setRegLoading(false);
        return;
      }

      // Supabase pehle se registered email par error nahi deta, sirf khali identities lauta deta hai
      // aur koi email nahi bhejta. Isliye yahan saaf bata do ki account pehle se hai.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setBad(['su_em']);
        setSuMsg({ text: 'An account with this email already exists. Please sign in.' });
        setRegLoading(false);
        return;
      }

      const userId = data.user?.id;
      if (userId) {
        try {
          await updateProfile(userId, {
            full_name: fullName,
          });
        } catch {
          // Profile trigger will handle creation
        }
      }

      if (!data.session) {
        const notice = await afterSignupEmailNotice(emailToUse);
        setSuMsg({ text: 'Account created! Taking you to sign in…', ok: true });
        setRegFirst(''); setRegLast(''); setRegUser(''); setRegEmail(''); setRegPass('');
        toast.success(notice, { duration: 8000 });
        setTimeout(() => {
          setView('signin');
          setSiMsg({ text: 'Account created. Please sign in.', ok: true });
        }, 1100);
      } else {
        toast.success('Account created successfully! Welcome to Pixelgram.');
        navigate('/home');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Registration failed';
      setSuMsg({ text: msg });
    } finally {
      setRegLoading(false);
    }
  };

  // Forgot: account dhoondo, phir existing OTP reset flow par bhejo
  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBad([]); setFgMsg(EMPTY);
    const id = fgId.trim();
    if (!id) {
      setBad(['fg_id']);
      setFgMsg({ text: 'Please enter your username or email.' });
      return;
    }
    setFgLoading(true);
    try {
      const list = await findAccounts(id);
      if (!list.length) {
        setBad(['fg_id']);
        setFgMsg({ text: 'No account found with these details.' });
        return;
      }
      setFgMsg({ text: 'Account found. Sending reset code…', ok: true });
      navigate('/forgot-password', { state: { identifier: id, accounts: list } });
    } catch (err: unknown) {
      setFgMsg({ text: err instanceof Error ? err.message : 'Something went wrong. Try again.' });
    } finally {
      setFgLoading(false);
    }
  };

  const eye = (shown: boolean, toggle: () => void) => (
    <button type="button" className="eye" aria-label={shown ? 'Hide password' : 'Show password'} onClick={toggle}>
      {shown ? <EyeOff strokeWidth={1.8} /> : <Eye strokeWidth={1.8} />}
    </button>
  );
  const brand = <div className="brand"><img className="logo" src="/icon.png" alt="" />Pixelgram</div>;
  const msgEl = (m: Msg) => <p className={`msg${m.ok ? ' ok' : ''}`} role="alert">{m.text}</p>;

  return (
    <div className="pixelgram-signin">
      <div className="container">
        {view === 'signup' ? (
          <div className="form-box" key="signup">
            {brand}
            <h1>Create account</h1>
            <p className="sub">Join us in less than a minute.</p>
            <form onSubmit={handleSignUp} noValidate>
              <div className="row">
                <div className="f"><input className={isBad('su_fn')} aria-label="First name" autoComplete="given-name" placeholder="First name" value={regFirst} onChange={(e) => setRegFirst(e.target.value)} /></div>
                <div className="f"><input className={isBad('su_ln')} aria-label="Last name" autoComplete="family-name" placeholder="Last name" value={regLast} onChange={(e) => setRegLast(e.target.value)} /></div>
              </div>
              <div className="f"><input className={isBad('su_un')} aria-label="Username" autoComplete="username" autoCapitalize="none" placeholder="Username" value={regUser} onChange={(e) => setRegUser(e.target.value)} /></div>
              <div className="f"><input className={isBad('su_em')} type="email" aria-label="Email" autoComplete="email" placeholder="Email address" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} /></div>
              <div className="f pw">
                <input className={isBad('su_pw')} type={regShowPass ? 'text' : 'password'} aria-label="Password" autoComplete="new-password" placeholder="Password" value={regPass} onChange={(e) => setRegPass(e.target.value)} />
                {eye(regShowPass, () => setRegShowPass(!regShowPass))}
              </div>
              {msgEl(suMsg)}
              <button className="btn" type="submit" disabled={regLoading}>{regLoading && <Loader2 className="spin" />}{regLoading ? 'Creating account…' : 'Create account'}</button>
            </form>
            <p className="m-only">Already have an account? <a className="lnk" onClick={() => setView('signin')}>Sign in</a></p>
          </div>
        ) : (
          <div className="form-box" key="signin">
            {brand}
            {view === 'forgot' ? (
              <div className="panel" key="forgot">
                <a className="lnk back" onClick={() => setView('signin')}>← Back to sign in</a>
                <h1>Reset password</h1>
                <p className="sub">Enter your username or email and we will send a reset link.</p>
                <form onSubmit={handleForgot} noValidate>
                  <div className="f"><input className={isBad('fg_id')} aria-label="Username or email" autoCapitalize="none" placeholder="Username or email" value={fgId} onChange={(e) => setFgId(e.target.value)} /></div>
                  {msgEl(fgMsg)}
                  <button className="btn" type="submit" disabled={fgLoading}>{fgLoading && <Loader2 className="spin" />}Send reset link</button>
                </form>
              </div>
            ) : (
              <div className="panel" key="in">
                <h1>Sign in</h1>
                <p className="sub">Welcome back, enter your details.</p>
                <form onSubmit={handleLogin} noValidate>
                  <div className="f"><input className={isBad('si_id')} aria-label="Username or email" autoComplete="username" autoCapitalize="none" placeholder="Username or email" value={loginUser} onChange={(e) => setLoginUser(e.target.value)} /></div>
                  <div className="f pw">
                    <input className={isBad('si_pw')} type={loginShowPass ? 'text' : 'password'} aria-label="Password" autoComplete="current-password" placeholder="Password" value={loginPass} onChange={(e) => setLoginPass(e.target.value)} />
                    {eye(loginShowPass, () => setLoginShowPass(!loginShowPass))}
                  </div>
                  <div className="meta"><a className="lnk" onClick={() => setView('forgot')}>Forgot password?</a></div>
                  {msgEl(siMsg)}
                  <button className="btn" type="submit" disabled={loginLoading}>{loginLoading && <Loader2 className="spin" />}{loginLoading ? 'Signing in…' : 'Sign in'}</button>
                </form>
                <p className="m-only">New here? <a className="lnk" onClick={() => setView('signup')}>Sign up</a></p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default MobileAuroraAuth;
