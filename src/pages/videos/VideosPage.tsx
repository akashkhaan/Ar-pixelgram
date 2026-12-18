import { readScreenCache, writeScreenCache } from '@/lib/screenCache';
import StoryRing from '@/components/common/StoryRing';
import LazyVideoThumb from '@/components/videos/LazyVideoThumb';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import MobileLayout from '@/components/layouts/MobileLayout';
import GlassSearch from '@/components/common/GlassSearch';
import { Button } from '@/components/ui/button';
import { Mic, Loader2, Lock, Eye, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { useDebounce } from '@/hooks/useDebounce';
import InstagramShareSheet from '@/components/common/InstagramShareSheet';
import PullToRefresh from '@/components/common/PullToRefresh';
import {
  getVideosFeed,
  primeVideo,
  searchVideos,
  formatVideoViews,
  formatDuration,
  timeAgoHi,
  type AppVideo,
} from '@/services/videos';

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: (e: { results: { 0: { 0: { transcript: string } } } }) => void;
  onerror: () => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
}

/** वीडियो — apne users ke upload kiye gaye video (gaana, comedy, film) search + play. */
const VideosPage: React.FC = () => {
  const navigate = useNavigate();
  // List peeche bani rehti hai; video khula ho to time wali patti ke peeche mat jao.
  const onList = useLocation().pathname.replace(/\/+$/, '') === '/videos';
  const [searchParams] = useSearchParams();
  // Video ke title me #hashtag dabane par yahan wahi hashtag search hota hai.
  const [query, setQuery] = useState(() => searchParams.get('q') || '');
  const debounced = useDebounce(query, 300);
  // Pichhli baar ke video turant dikhao; naye peeche se aakar badal dete hain.
  const [videos, setVideos] = useState<AppVideo[]>(() => readScreenCache<AppVideo[]>('videos') ?? []);
  const [loading, setLoading] = useState(() => !readScreenCache<AppVideo[]>('videos'));
  const [listening, setListening] = useState(false);
  const [sharingVideo, setSharingVideo] = useState<AppVideo | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const load = useCallback(async (q: string) => {
    const searching = !!q.trim();
    const saved = searching ? null : readScreenCache<AppVideo[]>('videos');
    if (saved) setVideos(saved);
    setLoading(!saved);
    try {
      const rows = searching ? await searchVideos(q) : await getVideosFeed(40, 0);
      setVideos(rows);
      if (!searching) writeScreenCache('videos', rows);
    } catch (e) {
      console.error('videos load failed', e);
      if (!saved) setVideos([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(debounced);
  }, [debounced, load]);

  // Voice search — Hindi + English dono samajhta hai
  const startVoice = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      toast.error('Is browser me voice search support nahi hai');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const rec = new Ctor();
    recognitionRef.current = rec;
    rec.lang = 'hi-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const text = e.results[0][0].transcript;
      setQuery(text);
    };
    rec.onerror = () => {
      setListening(false);
      toast.error('Awaz samajh nahi aayi — dobara try karein');
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  return (
    <MobileLayout
      autoHideNav
      statusBarOverlay={onList}
      headerAction={
        <GlassSearch
          placeholder="गाना, film, comedy — कुछ भी खोजें…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          trailingAction={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onMouseDown={(e) => e.preventDefault()}
              onClick={startVoice}
              aria-label="Voice search"
              aria-pressed={listening}
              title={listening ? 'Stop voice search' : 'Voice search'}
              className={`w-8 h-8 rounded-full shrink-0 ${
                listening ? 'bg-destructive text-destructive-foreground animate-pulse hover:bg-destructive' : 'text-muted-foreground'
              }`}
            >
              <Mic className="w-4 h-4" />
            </Button>
          }
        />
      }
    >
      <PullToRefresh onRefresh={() => load(debounced)}>
      <div className="pgv min-h-screen pb-4 page-transition">
        {loading ? (
          <div className="flex items-center justify-center py-16 gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
            <span className="text-sm text-muted-foreground">लोड हो रहा है…</span>
          </div>
        ) : videos.length === 0 ? (
          <div className="text-center py-16">
            <p className="text-sm text-muted-foreground">
              {query.trim() ? `“${query}” के लिए कोई video नहीं मिला` : 'अभी कोई video upload नहीं हुआ'}
            </p>
          </div>
        ) : (
          <div>
            {videos.map((v) => (
              <div
                key={v.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  primeVideo(v);
                  navigate(`/videos/${v.id}`);
                }}
                className="pgv-lcard"
              >
                <div className="pgv-lthumb">
                  {v.thumbnail_url ? (
                    <img src={v.thumbnail_url} alt={v.title} loading="lazy" />
                  ) : (
                    <LazyVideoThumb url={v.video_url} alt={v.title} />
                  )}
                  {formatDuration(v.duration_sec) && <div className="pgv-dur">{formatDuration(v.duration_sec)}</div>}
                  {v.visibility === 'private' && (
                    <div className="pgv-priv">
                      <Lock className="w-3 h-3" /> Private
                    </div>
                  )}
                </div>
                <div className="pgv-linfo">
                  <StoryRing userId={v.user_id}>
                  <div className="pgv-av">
                    {v.profile?.avatar_url ? (
                      <img src={v.profile.avatar_url} alt="" />
                    ) : (
                      (v.profile?.username || '?').slice(0, 2).toUpperCase()
                    )}
                  </div>
                  </StoryRing>
                  <div className="pgv-txt">
                    <div className="t">{v.title}</div>
                    <div className="u">{v.profile?.username || 'user'}</div>
                    <div className="st">
                      <Eye className="w-4 h-4" />
                      {formatVideoViews(v.views_count)} views · {timeAgoHi(v.created_at)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSharingVideo(v);
                    }}
                    className="pgv-lshare"
                    title="Share video"
                    aria-label="Share video"
                  >
                    <Share2 className="w-5 h-5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Video Share Sheet */}
        {sharingVideo && (
          <InstagramShareSheet
            open={!!sharingVideo}
            onClose={() => setSharingVideo(null)}
            url={`${window.location.origin}/videos/${sharingVideo.id}`}
            title={`Video by @${sharingVideo.profile?.username || 'user'} on Pixelgram: ${sharingVideo.title}`}
            mediaType="video"
            thumbnailUrl={sharingVideo.thumbnail_url || undefined}
            contentId={sharingVideo.id}
            ownerId={sharingVideo.user_id}
            creatorUsername={sharingVideo.profile?.username}
            creatorAvatarUrl={sharingVideo.profile?.avatar_url || undefined}
            snippet={sharingVideo.title || null}
          />
        )}
      </div>
      </PullToRefresh>
    </MobileLayout>
  );
};

export default VideosPage;
