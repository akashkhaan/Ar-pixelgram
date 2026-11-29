import React, { useEffect, useRef, useState } from 'react';
import { useLanguage, LANGUAGES, type LangCode } from '@/contexts/LanguageContext';

const LANG_PAGE_VERSION = '2';

const LanguagePage: React.FC = () => {
  const { lang, setLang } = useLanguage();

  const frameRef = useRef<HTMLIFrameElement>(null);
  const [initialLang] = useState(lang);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      const d = e.data;
      if (d?.type === 'lang-select' && LANGUAGES.some(l => l.code === d.code)) {
        setLang(d.code as LangCode);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [setLang]);

  return (
    <iframe
      ref={frameRef}
      title="Language"
      src={`/language.html?lang=${initialLang}&v=${LANG_PAGE_VERSION}`}
      className="fixed inset-0 z-50 w-full h-[100dvh] border-0 block"
    />
  );
};

export default LanguagePage;
