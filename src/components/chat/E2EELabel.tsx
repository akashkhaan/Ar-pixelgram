import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, KeyRound, Lock, MessageSquareLock, Phone, UserPlus, X } from 'lucide-react';

type InfoKind = 'direct' | 'group';

interface Props {
  className?: string;
  /** Diya ho to label par tap karte hi neeche se "kya safe hai" wala pop khulta hai */
  info?: InfoKind;
  /** Direct chat me samne wale ka naam */
  name?: string;
}

function E2EESheet({ kind, name, onClose }: { kind: InfoKind; name?: string; onClose: () => void }) {
  const [shown, setShown] = useState(false);
  const closedByPop = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Phone ka back button pop band kare (page na badle)
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    window.history.pushState({ ...(window.history.state || {}), pgE2EESheet: true }, '');
    const onPop = () => { closedByPop.current = true; onCloseRef.current(); };
    window.addEventListener('popstate', onPop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('popstate', onPop);
      if (!closedByPop.current && window.history.state?.pgE2EESheet) window.history.back();
    };
  }, []);

  const who = name?.trim() || 'samne wala';
  const rows = kind === 'direct'
    ? [
        { icon: MessageSquareLock, title: 'Aapke text messages', text: `Message aapke phone par hi lock hota hai. Sirf aap aur ${who} ke phone use khol sakte hain — Pixelgram ka server bhi ise nahi padh sakta.` },
        { icon: ImageIcon, title: 'Photos, videos, voice notes aur files', text: 'Bhejne se pehle aapke phone par hi lock hote hain. Server par sirf locked file rehti hai, jise sirf is chat ke phone khol sakte hain.' },
        { icon: Phone, title: 'Audio aur video calls', text: `Call seedha aapke aur ${who} ke phone ke beech encrypted chalti hai.` },
        { icon: KeyRound, title: 'Aapki secret key', text: 'Har phone ki apni secret key hoti hai jo kabhi phone se bahar nahi jaati.' },
      ]
    : [
        { icon: MessageSquareLock, title: 'Group ke text messages', text: 'Message sirf is group ke members ke phone khol sakte hain. Jo group me nahi hai, wo — aur Pixelgram ka server bhi — inhe nahi padh sakta.' },
        { icon: ImageIcon, title: 'Photos, videos, voice notes aur files', text: 'Group me bhejne se pehle phone par hi lock hote hain. Sirf group ke members ke phone inhe khol sakte hain.' },
        { icon: UserPlus, title: 'Naye members', text: 'Jo baad me group me judta hai, wo uske judne se pehle ke locked messages nahi padh sakta.' },
        { icon: Phone, title: 'Group calls', text: 'Group call me har member ke phone ke beech awaaz aur video encrypted chalti hai.' },
        { icon: KeyRound, title: 'Har member ki secret key', text: 'Har member ke phone ki apni secret key hoti hai jo kabhi phone se bahar nahi jaati.' },
      ];
  const note = kind === 'direct'
    ? `Koi bhi message bina lock ke nahi jaata. Agar ${who} naye phone par ya app dobara install karke aaye, to purana message thodi der "Waiting for this message" dikha sakta hai — jaise hi aap me se kisi ka phone app kholta hai, key aa jaati hai. Is update se pehle bheje gaye kuch purane messages bina lock ke the.`
    : 'Group me koi bhi message bina lock ke nahi jaata. Jo member naye phone par aaye, use purane message thodi der "Waiting for this message" dikh sakte hain jab tak group ka koi aur phone app na khole. Is update se pehle bheje gaye group messages bina lock ke the.';

  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="End-to-end encryption">
      <button
        type="button"
        aria-label="Close"
        className={`absolute inset-0 bg-black/50 transition-opacity duration-200 ${shown ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <section
        className={`relative w-full max-w-lg rounded-t-[28px] bg-background text-foreground px-5 pt-3 shadow-2xl transition-transform duration-300 ease-out ${shown ? 'translate-y-0' : 'translate-y-full'}`}
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)', maxHeight: '85vh', overflowY: 'auto' }}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted-foreground/30" />
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-muted">
          <X className="h-4 w-4" />
        </button>
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#FF3D7F] to-[#7C5CFF] text-white">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="text-center text-lg font-bold">End-to-end encrypted</h2>
        <p className="mt-1 text-center text-sm text-muted-foreground">
          {kind === 'direct' ? `${who} ke saath aapki chat me kya safe hai` : 'Is group me kya safe hai'}
        </p>
        <div className="mt-5 space-y-4">
          {rows.map(({ icon: Icon, title, text }) => (
            <div key={title} className="flex gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-[#7C5CFF]">
                <Icon className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[15px] font-semibold">{title}</div>
                <div className="text-[13px] leading-snug text-muted-foreground">{text}</div>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-5 rounded-2xl bg-muted px-4 py-3 text-[12.5px] leading-snug text-muted-foreground">{note}</p>
      </section>
    </div>,
    document.body,
  );
}

/** Chhota "End-to-end encrypted" label — info screens aur call screens par. */
export default function E2EELabel({ className = '', info, name }: Props) {
  const [open, setOpen] = useState(false);
  const content = (
    <>
      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
      End-to-end encrypted
    </>
  );
  if (!info) {
    return (
      <span className={`inline-flex items-center justify-center gap-1 text-[11px] font-medium opacity-75 ${className}`}>{content}</span>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className={`inline-flex items-center justify-center gap-1 text-[11px] font-medium opacity-75 active:opacity-50 ${className}`}
      >
        {content}
      </button>
      {open && <E2EESheet kind={info} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}
