import { FileText, RotateCw } from 'lucide-react';
import { notifyPhone } from '@/lib/notifyPhone';

/** Gallery se bheji photo/video jo abhi upload ho rahi hai (WhatsApp jaisa 1-100% count). */
export interface PendingMedia {
  id: string;
  file: File;
  previewUrl: string;
  kind: 'photo' | 'video' | 'file';
  progress: number;
  status: 'uploading' | 'failed';
}

export function createPendingMedia(file: File): PendingMedia {
  const kind = file.type.startsWith('image/') ? 'photo' : file.type.startsWith('video/') ? 'video' : 'file';
  return {
    id: `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    file,
    previewUrl: kind === 'file' ? '' : URL.createObjectURL(file),
    kind,
    progress: 0,
    status: 'uploading',
  };
}

const lastNotified = new Map<string, number>();

/** Phone notification me bhi sending % dikhe (Android app). */
export function notifySendingProgress(item: PendingMedia, progress: number, state: 'uploading' | 'complete' | 'error') {
  const prev = lastNotified.get(item.id) ?? -10;
  if (state === 'uploading' && progress - prev < 5 && prev >= 0) return;
  lastNotified.set(item.id, progress);
  if (state !== 'uploading') lastNotified.delete(item.id);
  const what = item.kind === 'video' ? 'video' : item.kind === 'photo' ? 'photo' : 'file';
  try {
    notifyPhone({
      title:
        state === 'complete'
          ? `Pixelgram • ${what === 'video' ? 'Video' : what === 'photo' ? 'Photo' : 'File'} sent ✅`
          : state === 'error'
            ? 'Pixelgram • Sending failed ⚠️'
            : `Pixelgram • Sending ${what} (${progress}%)`,
      body:
        state === 'complete'
          ? `Aapka ${what} chat me bhej diya gaya`
          : state === 'error'
            ? `${what} nahi gaya — chat me tap karke dobara bhejein`
            : `${progress}% bheja gaya`,
      tag: `chat_upload_${item.id}`,
      url: typeof window !== 'undefined' ? window.location.pathname : '/messages',
      progress: state === 'complete' ? 100 : progress,
      uploadState: state,
      isOngoing: state === 'uploading',
    });
  } catch {
    // Notification unavailable
  }
}

function Ring({ progress }: { progress: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative w-14 h-14 flex items-center justify-center">
      <svg className="absolute inset-0 -rotate-90" viewBox="0 0 56 56">
        <circle cx="28" cy="28" r={r} fill="rgba(0,0,0,0.45)" stroke="rgba(255,255,255,0.25)" strokeWidth="4" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke="#fff"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (c * Math.max(1, progress)) / 100}
          style={{ transition: 'stroke-dashoffset 180ms linear' }}
        />
      </svg>
      <span className="relative text-white text-[13px] font-bold tabular-nums">{Math.max(1, progress)}%</span>
    </div>
  );
}

export function PendingMediaBubble({ item, onRetry }: { item: PendingMedia; onRetry: (item: PendingMedia) => void }) {
  const failed = item.status === 'failed';
  return (
    <div className="pg-message-row flex items-end gap-1.5 w-full justify-end animate-in fade-in slide-in-from-bottom-2 duration-150">
      <div className="flex flex-col items-end max-w-[78%] sm:max-w-[70%]">
        <div className="relative overflow-hidden rounded-2xl bg-black/80 shadow-sm">
          {item.kind === 'photo' ? (
            <img src={item.previewUrl} alt="" className="block max-h-72 w-auto max-w-[240px] object-cover opacity-80" />
          ) : item.kind === 'video' ? (
            <video src={item.previewUrl} muted playsInline preload="metadata" className="block max-h-72 w-auto max-w-[240px] object-cover opacity-80" />
          ) : (
            <div className="flex items-center gap-2 px-4 py-6 w-[220px] text-white">
              <FileText className="w-6 h-6 shrink-0" />
              <span className="truncate text-sm">{item.file.name}</span>
            </div>
          )}
          <button
            type="button"
            disabled={!failed}
            onClick={() => failed && onRetry(item)}
            className="absolute inset-0 flex items-center justify-center bg-black/25"
            aria-label={failed ? 'Retry' : `Sending ${item.progress}%`}
          >
            {failed ? (
              <span className="flex flex-col items-center gap-1 text-white text-xs font-semibold">
                <span className="w-12 h-12 rounded-full bg-black/55 flex items-center justify-center">
                  <RotateCw className="w-5 h-5" />
                </span>
                Tap to retry
              </span>
            ) : (
              <Ring progress={item.progress} />
            )}
          </button>
        </div>
        <div className="text-[11px] text-muted-foreground/80 font-medium pr-1 pt-0.5 select-none">
          {failed ? 'Not sent' : `Sending… ${Math.max(1, item.progress)}%`}
        </div>
      </div>
    </div>
  );
}
