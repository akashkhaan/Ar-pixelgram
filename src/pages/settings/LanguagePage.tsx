import React, { useEffect, useRef, useState } from 'react';
import GlassSearch from '@/components/common/GlassSearch';
import { useLanguage, LANGUAGES, type LangCode } from '@/contexts/LanguageContext';

const LANG_PAGE_VERSION = '4';   // 'By country' + 135 languages

const LanguagePage: React.FC = () => {
  const { lang, setLang } = useLanguage();

  const frameRef = useRef<HTMLIFrameElement>(null);
  const [initialLang] = useState(lang);
  const [query, setQuery] = useState('');
  const [rect, setRect] = useState<{ top: number; right: number; h: number } | null>(null);

  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage({ type: 'filter', q: query }, '*');
  }, [query]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      const d = e.data;
      if (d?.type === 'search-rect') {
        setRect(r => (r && r.top === d.top && r.right === d.right ? r : { top: d.top, right: d.right, h: d.h }));
        return;
      }
      if (d?.type === 'lang-select' && LANGUAGES.some(l => l.code === d.code)) {
        setLang(d.code as LangCode);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [setLang]);

  return (
    <>
    <iframe
      ref={frameRef}
      title="Language"
      src={`/language.html?lang=${initialLang}&v=${LANG_PAGE_VERSION}`}
      className="fixed inset-0 z-50 w-full h-[100dvh] border-0 block"
    />
    {rect && (
      <div
        className="fixed z-[60] flex justify-end pointer-events-none"
        style={{ top: rect.top + rect.h / 2 - 20, left: 12, right: `calc(100vw - ${rect.right}px)` }}
      >
        <div className="pointer-events-auto w-full flex justify-end">
          <GlassSearch value={query} onChange={e => setQuery(e.target.value)} placeholder="Search language..." />
        </div>
      </div>
    )}
    </>
  );
};

export default LanguagePage;
