import { CountryPhoneInput } from "@/components/common/CountryPhoneInput";
import { saveCurrentAccount } from "@/lib/savedAccounts";
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/db/supabase';
import { getProfile, updateProfile } from '@/services/api';
import { withTimeout } from '@/lib/withTimeout';
import { toast } from 'sonner';
import { friendlyAuthError, afterSignupEmailNotice, resendSignupConfirmation } from '@/lib/authEmail';
import { Eye, EyeOff, Loader2, Mail, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import './pixelgram-signin.css';

interface MobileAuroraAuthProps {
  initialMode?: 'login' | 'register';
}

export const MobileAuroraAuth: React.FC<MobileAuroraAuthProps> = ({ initialMode = 'login' }) => {
  const [isSignUp, setIsSignUp] = useState(initialMode === 'register');
  const navigate = useNavigate();

  // Login form state
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginShowPass, setLoginShowPass] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);

  // Register form state
  const [regFirst, setRegFirst] = useState('');
  const [regLast, setRegLast] = useState('');
  const [regUser, setRegUser] = useState('');
  const [regContact, setRegContact] = useState('');
  const [contactMode, setContactMode] = useState<'email' | 'phone'>('email');
  const [regPass, setRegPass] = useState('');
  const [regShowPass, setRegShowPass] = useState(false);
  const [regLoading, setRegLoading] = useState(false);

  // Handle Login submission
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginUser.trim() || !loginPass) {
      toast.error('Please fill all fields');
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
        toast.error("Wrong username/email/phone or password. If you don't have an account, please Sign Up first.");
      } else {
        toast.error(friendlyAuthError(loginError));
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
    if (!regFirst.trim() || !regLast.trim()) {
      toast.error('Please enter both First Name and Last Name');
      return;
    }
    if (!regUser.trim()) {
      toast.error('Please choose a username');
      return;
    }
    const cleanUsername = regUser.toLowerCase().trim();
    if (!/^[a-z0-9_.]{3,20}$/.test(cleanUsername)) {
      toast.error('Username must be 3-20 characters (letters, numbers, _ and . allowed)');
      return;
    }
    if (contactMode === 'email' && (!regContact.trim() || !regContact.includes('@'))) {
      toast.error('Please enter a valid email address');
      return;
    }
    if (contactMode === 'phone' && (!regContact.trim() || regContact.length < 8)) {
      toast.error('Please enter your mobile number');
      return;
    }
    if (regPass.length < 6) {
      toast.error('Password must be at least 6 characters');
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
        toast.error('This username is already taken. Please choose another.');
        setRegLoading(false);
        return;
      }

      const emailToUse = regContact.includes('@')
        ? regContact.trim().toLowerCase()
        : cleanUsername + '@pixelgram.app';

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
        toast.error(friendlyAuthError(error.message));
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
        toast.success(await afterSignupEmailNotice(emailToUse), { duration: 8000 });
        setIsSignUp(false);
      } else {
        toast.success('Account created successfully! Welcome to Pixelgram.');
        navigate('/home');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Registration failed';
      toast.error(msg);
    } finally {
      setRegLoading(false);
    }
  };

  return (
    <div className="pixelgram-signin">
      <div className="signin-card">
        <div className="signin-form" key={isSignUp ? 'signup' : 'signin'}>
          <div className="signin-brand"><img className="signin-logo" src="/icon.png" alt="" />Pixelgram</div>
          {isSignUp ? (
            <>
              <h1>Create account</h1>
              <p className="signin-sub">Join us in less than a minute.</p>
              <form onSubmit={handleSignUp} id="signupForm">
                <div className="signin-row">
                  <div className="signin-field"><input id="s-first" aria-label="First name" placeholder="First name" required autoComplete="given-name" value={regFirst} onChange={(e) => setRegFirst(e.target.value)} /></div>
                  <div className="signin-field"><input id="s-last" aria-label="Last name" placeholder="Last name" required autoComplete="family-name" value={regLast} onChange={(e) => setRegLast(e.target.value)} /></div>
                </div>
                <div className="signin-field"><input id="s-user" aria-label="Username" placeholder="Username" required autoComplete="username" value={regUser} onChange={(e) => setRegUser(e.target.value)} /></div>
                <div className="signin-contact-modes">
                  <Button type="button" variant="ghost" className="signin-contact" aria-pressed={contactMode === 'email'} onClick={() => { setContactMode('email'); setRegContact(''); }}><Mail />Email</Button>
                  <Button type="button" variant="ghost" className="signin-contact" aria-pressed={contactMode === 'phone'} onClick={() => { setContactMode('phone'); setRegContact(''); }}><Smartphone />Mobile Number</Button>
                </div>
                {contactMode === 'phone' ? (
                  <div className="signin-phone"><CountryPhoneInput value={regContact} onChange={(val) => setRegContact(val)} placeholder="Enter mobile number" /></div>
                ) : (
                  <div className="signin-field"><input id="s-contact" type="email" aria-label="Email" placeholder="Email address" required autoComplete="email" value={regContact} onChange={(e) => setRegContact(e.target.value)} /></div>
                )}
                <div className="signin-field signin-password">
                  <input id="s-pass" type={regShowPass ? 'text' : 'password'} aria-label="Password" placeholder="Password" required autoComplete="new-password" value={regPass} onChange={(e) => setRegPass(e.target.value)} />
                  <Button type="button" variant="ghost" size="icon" className="signin-eye" aria-label={regShowPass ? 'Hide password' : 'Show password'} onClick={() => setRegShowPass(!regShowPass)}>{regShowPass ? <EyeOff /> : <Eye />}</Button>
                </div>
                <div className="signin-message-space" />
                <Button type="submit" className="signin-submit" disabled={regLoading}>{regLoading && <Loader2 className="animate-spin" />}{regLoading ? 'Creating account…' : 'Create account'}</Button>
              </form>
              <p className="signin-switch">Already have an account? <Button type="button" variant="link" className="signin-link" onClick={() => setIsSignUp(false)}>Sign in</Button></p>
            </>
          ) : (
            <>
              <h1>Sign in</h1>
              <p className="signin-sub">Welcome back, enter your details.</p>
              <form onSubmit={handleLogin} id="loginForm">
                <div className="signin-field"><input id="l-user" aria-label="Username, Email or Phone" placeholder="Username, email or phone" required autoComplete="username" value={loginUser} onChange={(e) => setLoginUser(e.target.value)} /></div>
                <div className="signin-field signin-password">
                  <input id="l-pass" type={loginShowPass ? 'text' : 'password'} aria-label="Password" placeholder="Password" required autoComplete="current-password" value={loginPass} onChange={(e) => setLoginPass(e.target.value)} />
                  <Button type="button" variant="ghost" size="icon" className="signin-eye" aria-label={loginShowPass ? 'Hide password' : 'Show password'} onClick={() => setLoginShowPass(!loginShowPass)}>{loginShowPass ? <EyeOff /> : <Eye />}</Button>
                </div>
                <div className="signin-meta"><Button type="button" variant="link" className="signin-link" onClick={() => navigate('/forgot-password')}>Forgot password?</Button></div>
                <div className="signin-message-space" />
                <Button type="submit" className="signin-submit" disabled={loginLoading}>{loginLoading && <Loader2 className="animate-spin" />}{loginLoading ? 'Signing In…' : 'Sign in'}</Button>
              </form>
              <p className="signin-switch">New here? <Button type="button" variant="link" className="signin-link" onClick={() => setIsSignUp(true)}>Sign up</Button></p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default MobileAuroraAuth;
