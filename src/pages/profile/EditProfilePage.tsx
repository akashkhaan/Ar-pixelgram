import React, { useState, useEffect, useRef } from 'react';
import ProfilePhotoCropper from '@/components/profile/ProfilePhotoCropper';
import GallerySheet from '@/components/reels/GallerySheet';
import { canUseInAppGallery } from '@/services/deviceGallery';
import { proDashboardEnabled } from '@/lib/profile/professionalStats';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/supabase';
import MobileLayout from '@/components/layouts/MobileLayout';
import useGoBack from '@/hooks/use-go-back';
import { updateProfile, uploadImage, checkUsernameAvailable } from '@/services/api';
import { toast } from 'sonner';
import { Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { EP_CSS, DobPicker, buzz, tone, sparks, center, parseDob, fmtDob } from './editProfileFx';

const EditProfilePage: React.FC = () => {
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const goBack = useGoBack("/profile");

  const [form, setForm] = useState({
    full_name: '',
    username: '',
    bio: '',
    dob: '',
    is_private: false,
    show_pro_dashboard: false,
    website_link_1: '',
    website_link_2: '',
    instagram_url: '',
    facebook_url: '',
  });

  // Modal for editing the 4 links
  const [showLinksModal, setShowLinksModal] = useState(false);
  const [modalLinks, setModalLinks] = useState({
    website_link_1: '',
    website_link_2: '',
    instagram_url: '',
    facebook_url: '',
  });

  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [linksSaving, setLinksSaving] = useState(false);
  const [saveDone, setSaveDone] = useState(false);
  const [bump, setBump] = useState(0);
  const [dobOpen, setDobOpen] = useState(false);
  const avRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const saveLRef = useRef<HTMLButtonElement>(null);
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');

  useEffect(() => {
    if (profile) {
      const initialLinks = {
        website_link_1: profile.website_link_1 || (user?.user_metadata?.website_link_1 as string) || '',
        website_link_2: profile.website_link_2 || (user?.user_metadata?.website_link_2 as string) || '',
        instagram_url: profile.instagram_url || (user?.user_metadata?.instagram_url as string) || '',
        facebook_url: profile.facebook_url || (user?.user_metadata?.facebook_url as string) || '',
      };

      setForm({
        full_name: profile.full_name || '',
        username: profile.username || '',
        bio: profile.bio || '',
        dob: profile.dob || '',
        is_private: profile.is_private,
        show_pro_dashboard: proDashboardEnabled(user?.user_metadata),
        ...initialLinks,
      });

      setModalLinks(initialLinks);

      if (profile.avatar_url) setAvatarPreview(profile.avatar_url);
    }
  }, [profile, user]);

  // Username uniqueness check with debounce
  useEffect(() => {
    const trimmed = form.username.trim().toLowerCase();
    if (!trimmed || trimmed === profile?.username) { setUsernameStatus('idle'); return; }
    if (!/^[a-z0-9._]{3,30}$/.test(trimmed)) { setUsernameStatus('invalid'); return; }

    setUsernameStatus('checking');
    const t = setTimeout(async () => {
      if (!user) return;
      const ok = await checkUsernameAvailable(trimmed, user.id);
      setUsernameStatus(ok ? 'available' : 'taken');
    }, 600);
    return () => clearTimeout(t);
  }, [form.username, profile?.username, user]);

  // Photo chuno -> pehle Instagram jaisa move/zoom screen -> phir yahan lagti hai
  const [avatarDraft, setAvatarDraft] = useState<File | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const openAvatarPicker = () => {
    if (canUseInAppGallery()) setGalleryOpen(true);
    else fileRef.current?.click();
  };
  const handleAvatarSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) setAvatarDraft(file);
  };
  const applyCroppedAvatar = (file: File) => {
    const av = avRef.current;
    if (file.size > 2 * 1024 * 1024) { if (av) { av.classList.remove('shake'); void av.offsetWidth; av.classList.add('shake'); } buzz([30, 30, 30]); toast.error('Avatar must be under 2MB'); return; }
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
    if (av) { av.animate([{ transform: 'scale(1)' }, { transform: 'scale(.82) rotate(-8deg)', offset: .3 }, { transform: 'scale(1.14) rotate(4deg)', offset: .65 }, { transform: 'scale(1)' }], { duration: 650, easing: 'cubic-bezier(.34,1.7,.5,1)' }); const r = av.getBoundingClientRect(); sparks(r.left + r.width / 2, r.top + r.height / 2, 280, 18); }
    buzz([10, 30, 16]); tone([[660, 0], [990, .08]]);
  };

  // Open links modal with fresh form data
  const handleOpenLinksModal = () => {
    setModalLinks({
      website_link_1: form.website_link_1 || '',
      website_link_2: form.website_link_2 || '',
      instagram_url: form.instagram_url || '',
      facebook_url: form.facebook_url || '',
    });
    setShowLinksModal(true);
  };

  // Save links from the 4-box modal
  const handleSaveLinksModal = async () => {
    const cleanLink1 = modalLinks.website_link_1.trim();
    const cleanLink2 = modalLinks.website_link_2.trim();
    const cleanInsta = modalLinks.instagram_url.trim();
    const cleanFb = modalLinks.facebook_url.trim();

    // Update main form state
    setForm(prev => ({
      ...prev,
      website_link_1: cleanLink1,
      website_link_2: cleanLink2,
      instagram_url: cleanInsta,
      facebook_url: cleanFb,
    }));

    if (!user) {
      setShowLinksModal(false);
      return;
    }

    setLinksSaving(true);
    try {
      const payload: any = {
        website_link_1: cleanLink1 || null,
        website_link_2: cleanLink2 || null,
        instagram_url: cleanInsta || null,
        facebook_url: cleanFb || null,
      };

      try {
        await updateProfile(user.id, payload);
      } catch (err) {
        console.warn('Fallback update if migration pending:', err);
      }

      try {
        await supabase.auth.updateUser({
          data: {
            website_link_1: cleanLink1 || null,
            website_link_2: cleanLink2 || null,
            instagram_url: cleanInsta || null,
            facebook_url: cleanFb || null,
            show_pro_dashboard: form.show_pro_dashboard,
          },
        });
      } catch {}

      await refreshProfile();
      { const b = saveLRef.current; if (b) { const r = b.getBoundingClientRect(); sparks(r.left + r.width / 2, r.top + r.height / 2, 260, 14); } }
      tone([[660, 0], [990, .08]]); buzz([10, 30, 14]);
      toast.success('Links save ho gaye ✨');
      setShowLinksModal(false); setBump(b => b + 1);
    } catch {
      toast.error('Links save nahi huye, dobara koshish karein');
    } finally {
      setLinksSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (usernameStatus === 'taken') { toast.error('यह username पहले से लिया जा चुका है'); return; }
    if (usernameStatus === 'invalid') { toast.error('Username 3-30 अक्षर, केवल a-z 0-9 . _'); return; }
    if (usernameStatus === 'checking') { toast.error('Username check हो रहा है, रुकें…'); return; }

    setLoading(true);
    try {
      let avatarUrl = profile?.avatar_url || '';
      if (avatarFile) {
        avatarUrl = await uploadImage('avatars', avatarFile, user.id);
      }

      const cleanLink1 = form.website_link_1.trim();
      const cleanLink2 = form.website_link_2.trim();
      const cleanInsta = form.instagram_url.trim();
      const cleanFb = form.facebook_url.trim();

      const profilePayload: any = {
        full_name: form.full_name,
        username: form.username.trim().toLowerCase(),
        bio: form.bio,
        avatar_url: avatarUrl,
        dob: form.dob || null,
        is_private: form.is_private,
        website_link_1: cleanLink1 || null,
        website_link_2: cleanLink2 || null,
        instagram_url: cleanInsta || null,
        facebook_url: cleanFb || null,
      };

      // 1. Try updating profiles table with all fields
      try {
        await updateProfile(user.id, profilePayload);
      } catch (dbErr: any) {
        console.warn('Fallback update if migration pending:', dbErr);
        const { website_link_1, website_link_2, instagram_url, facebook_url, ...corePayload } = profilePayload;
        await updateProfile(user.id, corePayload);
      }

      // 2. Also save into Supabase auth user metadata for seamless client-side backup
      try {
        await supabase.auth.updateUser({
          data: {
            website_link_1: cleanLink1 || null,
            website_link_2: cleanLink2 || null,
            instagram_url: cleanInsta || null,
            facebook_url: cleanFb || null,
            show_pro_dashboard: form.show_pro_dashboard,
          },
        });
      } catch (authMetaErr) {
        console.warn('User metadata backup skipped:', authMetaErr);
      }

      await refreshProfile();
      setSaveDone(true);
      { const b = saveRef.current; if (b) { const r = b.getBoundingClientRect(); sparks(r.left + r.width / 2, r.top + r.height / 2, 160, 26); } }
      tone([[523, 0], [659, .09], [784, .18]]); buzz([12, 40, 20]);
      toast.success('Profile update हो गया!');
      setTimeout(() => navigate('/profile'), 900);
    } catch {
      toast.error('Profile update नहीं हुआ, दोबारा कोशिश करें।');
    } finally {
      setLoading(false);
    }
  };

  // Count how many links are currently active
  const activeLinksCount = [
    form.website_link_1,
    form.website_link_2,
    form.instagram_url,
    form.facebook_url,
  ].filter(l => Boolean(l && l.trim())).length;
  const linkNames = [['YouTube', form.website_link_1], ['Insta', form.instagram_url], ['FB', form.facebook_url], ['Website', form.website_link_2]].filter(([, v]) => v && v.trim()).map(([n]) => n);

  const sheetOpen = showLinksModal || dobOpen;
  useEffect(() => {
    document.body.style.overflow = sheetOpen ? 'hidden' : '';
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setShowLinksModal(false); setDobOpen(false); } };
    document.addEventListener('keydown', k);
    return () => { document.body.style.overflow = ''; document.removeEventListener('keydown', k); };
  }, [sheetOpen]);

  useEffect(() => {
    const id = 'ep-font';
    if (!document.getElementById(id)) { const l = document.createElement('link'); l.id = id; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;800&display=swap'; document.head.append(l); }
    const sp = 'cubic-bezier(.2,.9,.25,1.05)';
    const root = document.querySelector('.ep'); if (!root) return;
    root.querySelector('.bk')?.animate([{ transform: 'translateX(-18px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 500, delay: 120, easing: sp, fill: 'backwards' });
    root.querySelector('h1')?.animate([{ transform: 'translateX(-24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 600, delay: 200, easing: sp, fill: 'backwards' });
    avRef.current?.animate([{ transform: 'scale(0) rotate(-120deg)' }, { transform: 'scale(1.12) rotate(6deg)', offset: .65 }, { transform: 'none' }], { duration: 850, delay: 300, easing: 'cubic-bezier(.34,1.5,.5,1)', fill: 'backwards' });
    root.querySelectorAll('.avw small').forEach(e => e.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 500, delay: 700, fill: 'backwards' }));
    root.querySelectorAll('.rv').forEach((e, i) => e.animate([{ transform: 'translateY(30px) scale(.97)', opacity: 0 }, { transform: 'translateY(-3px)', opacity: 1, offset: .7 }, { transform: 'none', opacity: 1 }], { duration: 650, delay: 420 + i * 75, easing: sp, fill: 'backwards' }));
  }, []);

  const toggleSw = (e: React.MouseEvent<HTMLButtonElement>, key: 'is_private' | 'show_pro_dashboard', emo: string[]) => {
    const on = !form[key];
    setForm(p => ({ ...p, [key]: on }));
    buzz(10); tone([[on ? 700 : 480, 0]]);
    if (on) { const c = center(e.currentTarget); sparks(c.x + 12, c.y, 270, 8, emo); }
  };

  const clearLink = (e: React.MouseEvent<HTMLButtonElement>, key: keyof typeof modalLinks) => {
    buzz(10); const c = center(e.currentTarget); sparks(c.x, c.y, 350, 6);
    const inp = e.currentTarget.closest('.lk')?.querySelector('input');
    if (inp) inp.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(40px)', opacity: 0 }], { duration: 260, easing: 'ease-in' }).onfinish = () => setModalLinks(p => ({ ...p, [key]: '' }));
    else setModalLinks(p => ({ ...p, [key]: '' }));
  };

  const dobDate = parseDob(form.dob);
  const bioLen = [...form.bio].length;
  const globe = <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" /></svg>;
  const igIco = <svg viewBox="0 0 24 24" style={{ color: '#e1306c' }}><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17.5 6.5h.01" /></svg>;
  const fbIco = <svg viewBox="0 0 24 24" style={{ color: '#1877f2' }}><path d="M14 21v-8h2.7l.5-3.2H14V7.8c0-.9.3-1.6 1.7-1.6h1.6V3.3c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.5-4 4.1v2.5H8V13h2.9v8z" fill="currentColor" stroke="none" /></svg>;
  const linkFields: { key: keyof typeof modalLinks; label: string; lead: React.ReactNode; fld: React.ReactNode; ph: string; type?: string }[] = [
    { key: 'website_link_1', label: 'Link 1 (YouTube ya Website URL)', lead: <svg viewBox="0 0 24 24" style={{ color: '#ff2d2d' }}><rect x="2" y="5" width="20" height="14" rx="4" /><path d="M10 9l5 3-5 3z" fill="currentColor" stroke="none" /></svg>, fld: globe, ph: 'https://youtube.com/@channel ya website', type: 'url' },
    { key: 'website_link_2', label: 'Link 2 (Website URL)', lead: <span style={{ color: '#2b7de9', display: 'flex' }}>{globe}</span>, fld: globe, ph: 'https://yourwebsite.com', type: 'url' },
    { key: 'instagram_url', label: 'Instagram Account (Link ya @handle)', lead: igIco, fld: igIco, ph: 'https://instagram.com/username ya @username' },
    { key: 'facebook_url', label: 'Facebook Account (Profile URL ya Username)', lead: fbIco, fld: fbIco, ph: 'https://facebook.com/username' },
  ];
  const linkIco = <svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>;

  return (
    <MobileLayout hideNav>
      <style>{EP_CSS}</style>
      <form className="ep" onSubmit={handleSubmit}>
        <button className="bk" type="button" onClick={() => { buzz(8); goBack(); }}><svg viewBox="0 0 24 24"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>Back</button>
        <h1>Edit Profile</h1>

        <div className="avw">
          <button className="av" ref={avRef} type="button" aria-label="Change photo" onClick={openAvatarPicker}>
            {avatarPreview ? <img src={avatarPreview} alt="" /> : (profile?.username?.[0]?.toUpperCase() || 'P')}
            <span className="cam"><svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></svg></span>
          </button>
          <small>Tap to change photo (max 2MB)</small>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={handleAvatarSelect} />
          {avatarDraft && (
            <ProfilePhotoCropper
              file={avatarDraft}
              onCancel={() => setAvatarDraft(null)}
              onDone={(cropped) => { setAvatarDraft(null); applyCroppedAvatar(cropped); }}
            />
          )}
          <GallerySheet
            open={galleryOpen}
            only="image"
            onClose={() => setGalleryOpen(false)}
            onPick={(f, type) => { setGalleryOpen(false); if (type === 'image') setAvatarDraft(f); }}
            onBrowseFiles={() => { setGalleryOpen(false); fileRef.current?.click(); }}
          />
        </div>

        <div className="rv"><label className="fl"><span className="t">Full Name</span><div className="in"><input id="full_name" type="text" value={form.full_name} onChange={e => setForm(p => ({ ...p, full_name: e.target.value }))} placeholder="Your full name" maxLength={50} /></div></label></div>

        <div className="rv"><label className="fl"><span className="t">Username</span><div className="in"><span className="pre">@</span>
          <input id="username" type="text" value={form.username} onChange={e => setForm(p => ({ ...p, username: e.target.value.replace(/\s/g, '').toLowerCase() }))} placeholder="your_username" maxLength={30} autoCapitalize="none" spellCheck={false} />
          {usernameStatus === 'checking' && <Loader2 className="w-4 h-4 animate-spin" style={{ color: '#7b8099', fill: 'none' }} />}
          {usernameStatus === 'available' && <CheckCircle2 className="w-4 h-4" style={{ color: '#16b87a', fill: 'none' }} />}
          {(usernameStatus === 'taken' || usernameStatus === 'invalid') && <XCircle className="w-4 h-4" style={{ color: '#e5384f', fill: 'none' }} />}
        </div></label>
          {usernameStatus === 'taken' && <p className="hint" style={{ color: '#e5384f' }}>यह username पहले से लिया जा चुका है</p>}
          {usernameStatus === 'invalid' && <p className="hint" style={{ color: '#e5384f' }}>3-30 अक्षर, केवल a-z, 0-9, _ और . allowed</p>}
          {usernameStatus === 'available' && <p className="hint" style={{ color: '#16b87a' }}>Username available है!</p>}
        </div>

        <div className="rv"><label className="fl"><span className="t">Bio</span><div className="in ta"><textarea id="bio" maxLength={150} value={form.bio} onChange={e => setForm(p => ({ ...p, bio: e.target.value }))} placeholder="Tell something about yourself…" /></div></label>
          <div className={`cnt${form.bio.length >= 135 ? ' hot' : ''}`}><span key={bioLen}>{bioLen}</span>/150</div></div>

        <div className="rv"><div className="fl"><span className="t">Date of Birth</span>
          <button className={`in dob${dobOpen ? ' open' : ''}`} type="button" onClick={() => { setDobOpen(true); buzz(10); }}>
            <span className="v flip" key={form.dob}>{dobDate ? fmtDob(dobDate) : ''}</span><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
          </button></div></div>

        <button className="rowc rv" type="button" onClick={() => { handleOpenLinksModal(); buzz(10); }}>
          <span className="ri">{linkIco}</span>
          <span className="rt"><b>Add Links</b><span key={'s' + bump}>{activeLinksCount > 0 ? `${activeLinksCount} link${activeLinksCount > 1 ? 's' : ''} added (${linkNames.join(', ')})` : 'Website, YouTube, Instagram, Facebook'}</span></span>
          {activeLinksCount > 0 && <span className={`bdg${bump ? ' bump' : ''}`} key={'b' + bump}>{activeLinksCount}</span>}
          <svg className="chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" /></svg>
        </button>

        <div className="rowc rv"><span className="rt"><b>Private Account</b><span>Only approved followers can see your posts</span></span>
          <button className={`sw${form.is_private ? ' on' : ''}`} type="button" role="switch" aria-checked={form.is_private} aria-label="Private Account" onClick={e => toggleSw(e, 'is_private', ['🔒', '✨'])} /></div>
        <div className="rowc rv"><span className="rt"><b>Professional dashboard</b><span>Show views of your reels &amp; videos on profile.</span></span>
          <button className={`sw${form.show_pro_dashboard ? ' on' : ''}`} type="button" role="switch" aria-checked={form.show_pro_dashboard} aria-label="Professional dashboard" onClick={e => toggleSw(e, 'show_pro_dashboard', ['📈', '✨'])} /></div>

        <button ref={saveRef} className={`save rv${loading && !saveDone ? ' busy' : ''}${saveDone ? ' done' : ''}`} type="submit" disabled={loading || saveDone} onClick={() => buzz(14)}>
          <span className="lb">Save Changes</span><i className="spn" /><span className="ok"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>
        </button>
      </form>

      <div className={`ep-scr${sheetOpen ? ' on' : ''}`} onClick={() => { setShowLinksModal(false); setDobOpen(false); }} />

      <section className={`eps${showLinksModal ? ' on' : ''}`} aria-hidden={!showLinksModal}>
        <div className="grab" />
        <div className="sh-h"><span className="ri">{linkIco}</span>
          <span className="rt"><b>Add Links</b><span>YouTube, Instagram, Facebook &amp; Website URLs</span></span>
          <button className="xx" type="button" aria-label="Close" onClick={() => setShowLinksModal(false)}><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg></button></div>
        {linkFields.map((l, i) => (
          <div className="lk" key={l.key} style={{ ['--k' as any]: i }}>
            <div className="lh"><b>{l.lead}<span>{l.label}</span></b>
              <button className={`clr${modalLinks[l.key].trim() ? '' : ' hid'}`} type="button" onClick={e => clearLink(e, l.key)}><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" /></svg>Clear</button></div>
            <div className="lin">{l.fld}<input type={l.type || 'text'} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={l.ph} value={modalLinks[l.key]} onChange={e => setModalLinks(p => ({ ...p, [l.key]: e.target.value }))} /></div>
          </div>
        ))}
        <div className="tip lk" style={{ ['--k' as any]: 4 }}>💡 <b>Tip:</b> Kisi link ko profile se hatane ke liye uska box khali (delete) karke <b>Save Links</b> par click karein.</div>
        <div className="btns lk" style={{ ['--k' as any]: 5 }}>
          <button className="b1" type="button" onClick={() => setShowLinksModal(false)}>Cancel</button>
          <button className="b2" ref={saveLRef} type="button" disabled={linksSaving} onClick={handleSaveLinksModal}>{linksSaving ? <><Loader2 className="w-4 h-4 animate-spin" style={{ fill: 'none' }} />Saving…</> : 'Save Links'}</button>
        </div>
      </section>

      <DobPicker open={dobOpen} value={form.dob} onClose={() => setDobOpen(false)} onSet={v => {
        setForm(p => ({ ...p, dob: v }));
        if (v) { const b = document.querySelector('.ep .dob'); if (b) { const c = center(b); sparks(c.x, c.y, 285, 12); } }
      }} />
    </MobileLayout>
  );
};

export default EditProfilePage;
