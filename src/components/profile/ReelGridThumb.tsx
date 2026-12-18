import React, { useEffect, useRef, useState } from 'react';
import { captureVideoCover, isDarkSource } from '@/lib/videoCover';
import { uploadToB2 } from '@/services/b2Upload';
import { supabase } from '@/db/supabase';
import { cn } from '@/lib/utils';
import { firstFrameSrc } from '@/lib/mediaUrl';

/**
 * Profile ke Reels grid ka thumbnail.
 * Purane reels ka cover kaala (black) save ho gaya tha. Kaala ya missing cover
 * mile to video ke asli frame se naya cover banta hai; reel apni ho to wahi
 * cover save bhi ho jata hai, taaki sabko (dusre users ko bhi) photo dikhe.
 */
const healed = new Map<string, string>();
const working = new Set<string>();
let running = 0;
const queue: Array<() => void> = [];

function schedule<T>(job: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      running += 1;
      job().then(resolve, reject).finally(() => {
        running -= 1;
        queue.shift()?.();
      });
    };
    if (running < 2) run();
    else queue.push(run);
  });
}

interface Props {
  reelId: string;
  thumbnailUrl?: string | null;
  videoUrl: string;
  ownerId: string;
  canSave: boolean;
  className?: string;
}

const ReelGridThumb: React.FC<Props> = ({ reelId, thumbnailUrl, videoUrl, ownerId, canSave, className }) => {
  const [src, setSrc] = useState<string | null>(() => healed.get(reelId) || thumbnailUrl || null);
  const alive = useRef(true);

  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    setSrc(healed.get(reelId) || thumbnailUrl || null);
  }, [reelId, thumbnailUrl]);

  const regenerate = () => {
    if (healed.has(reelId)) { setSrc(healed.get(reelId)!); return; }
    if (working.has(reelId) || !videoUrl) return;
    working.add(reelId);
    void schedule(() => captureVideoCover(videoUrl, true)).then(async (blob) => {
      if (!blob) return;
      const local = URL.createObjectURL(blob);
      healed.set(reelId, local);
      if (alive.current) setSrc(local);
      if (!canSave) return;
      try {
        const file = new File([blob], `cover_${reelId}_${Date.now()}.jpg`, { type: 'image/jpeg' });
        const url = await uploadToB2('posts', file, ownerId);
        await supabase.from('reels').update({ thumbnail_url: url }).eq('id', reelId).eq('user_id', ownerId);
      } catch {
        // save na ho paye to bhi is screen par sahi photo dikh rahi hai
      }
    }).finally(() => working.delete(reelId));
  };

  useEffect(() => {
    if (!src) regenerate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // Cover abhi nahi hai: video ka pehla frame khud video element dikhata hai (canvas wala kaala frame nahi).
  if (!src) return <video src={firstFrameSrc(videoUrl)} muted playsInline preload="metadata" className={cn('pointer-events-none w-full h-full object-cover bg-black', className)} />;

  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      crossOrigin={src.startsWith('blob:') ? undefined : 'anonymous'}
      className={cn('w-full h-full object-cover', className)}
      onLoad={(e) => {
        if (src.startsWith('blob:')) return;
        const el = e.currentTarget;
        if (isDarkSource(el, el.naturalWidth, el.naturalHeight)) regenerate();
      }}
      onError={() => regenerate()}
    />
  );
};

export default ReelGridThumb;
