import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { getCachedPoster, posterFromUrl } from '@/lib/videoPoster';

/** Chat video: pehle video ka frame + play button, tap karte hi wahi chal jaye (WhatsApp jaisa). */
export function ChatVideo({ src, posterKey }: { src: string; posterKey?: string }) {
  const [poster, setPoster] = useState<string | null>(() => getCachedPoster(posterKey || src));
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (poster) return;
    let alive = true;
    void posterFromUrl(src).then(p => { if (alive && p) setPoster(p); });
    return () => { alive = false; };
  }, [src, poster]);

  if (playing) {
    return (
      <video
        src={src}
        poster={poster || undefined}
        controls
        autoPlay
        playsInline
        className="w-full h-auto max-h-80 object-cover"
      />
    );
  }

  return (
    <button type="button" onClick={() => setPlaying(true)} className="relative block w-full" aria-label="Play video">
      {poster ? (
        <img src={poster} alt="" className="w-full h-auto max-h-80 object-cover" />
      ) : (
        <video src={`${src}#t=0.1`} muted playsInline preload="metadata" className="w-full h-auto max-h-80 object-cover pointer-events-none" />
      )}
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="w-14 h-14 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center shadow-lg">
          <Play className="w-6 h-6 text-white fill-white ml-0.5" />
        </span>
      </span>
    </button>
  );
}
