import useGoBack from '@/hooks/use-go-back';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MobileLayout from '@/components/layouts/MobileLayout';
import { useLanguage, LANGUAGES, type LangCode } from '@/contexts/LanguageContext';
import { ArrowLeft } from 'lucide-react';
import GlassSearch from '@/components/common/GlassSearch';

const LanguagePage: React.FC = () => {
  const navigate = useNavigate();
  const goBack = useGoBack("/settings");
  const { lang, setLang } = useLanguage();
  const [query, setQuery] = useState('');

  const frameRef = useRef<HTMLIFrameElement>(null);
  const [initialLang] = useState(lang);

  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage({ type: 'filter', q: query }, '*');
  }, [query]);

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
    <MobileLayout>
      <div className="page-transition">
        <div className="sticky top-0 z-10 bg-background/90 backdrop-blur border-b border-border px-3 py-3">
          <div className="flex items-center gap-2">
            <button
              onClick={goBack}
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-muted/60"
            >
              <ArrowLeft className="w-5 h-5 text-foreground" />
            </button>
            <h2 className="text-base font-bold text-foreground">Language / भाषा</h2>
          </div>
          <div className="relative mt-3">
            <GlassSearch
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search language..."
            />
          </div>
        </div>

        <iframe
          ref={frameRef}
          title="Language"
          src={`/language.html?lang=${initialLang}`}
          onLoad={() => frameRef.current?.contentWindow?.postMessage({ type: 'filter', q: query }, '*')}
          className="w-full border-0 block"
          style={{ height: 'calc(100dvh - 120px)' }}
        />
      </div>
    </MobileLayout>
  );
};

export default LanguagePage;
