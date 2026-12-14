import React, { useEffect, useState } from 'react';
import { getUploadJobs, subscribeToUploads, type UploadJob } from '@/services/uploadManager';
import { nextStoryUploadPercent } from './storyUploadProgress';

function StoryUploadBubble({ job }: { job: UploadJob }) {
  const [percent, setPercent] = useState(1);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setPercent((current) => nextStoryUploadPercent(current, job.progress, job.status));
    }, 25);
    return () => window.clearInterval(timer);
  }, [job.progress, job.status]);
  useEffect(() => {
    if (job.status !== 'complete' || percent !== 100) return;
    const timer = window.setTimeout(() => setHidden(true), 600);
    return () => window.clearTimeout(timer);
  }, [job.status, percent]);
  if (hidden) return null;
  const circumference = 2 * Math.PI * 26;
  const failed = job.status === 'error';
  return (
    <div className="pgf-ns own" role="status" aria-label={failed ? 'Story upload failed' : `Story uploading ${percent}%`}>
      <div className="relative w-[50px] h-[50px] flex-none rounded-full overflow-visible">
        <div className="absolute inset-0 rounded-full overflow-hidden bg-muted">
          {job.thumbnailUrl ? (job.thumbnailType === 'video' ? (
            <video src={job.thumbnailUrl} muted playsInline preload="metadata" className="w-full h-full object-cover" />
          ) : <img src={job.thumbnailUrl} alt="" className="w-full h-full object-cover" />) : null}
          <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
            <span className="text-white text-[11px] font-bold tabular-nums">{failed ? '!' : `${percent}%`}</span>
          </div>
        </div>
        <svg viewBox="0 0 56 56" className="absolute -inset-[3px] w-[56px] h-[56px] -rotate-90 pointer-events-none">
          <circle cx="28" cy="28" r="26" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
          <circle cx="28" cy="28" r="26" fill="none" stroke="var(--g1, #7c3aed)" strokeWidth="2.5" strokeLinecap="round"
            strokeDasharray={circumference} strokeDashoffset={circumference * (1 - percent / 100)} />
        </svg>
      </div>
      <span>{failed ? 'Upload failed' : percent === 100 ? 'Uploaded' : percent === 99 ? 'Processing…' : 'Uploading…'}</span>
    </div>
  );
}

export default function StoryUploadBubbles() {
  const [jobs, setJobs] = useState<UploadJob[]>(() => getUploadJobs().filter((job) => job.kind === 'story'));
  useEffect(() => subscribeToUploads((current) => setJobs(current.filter((job) => job.kind === 'story'))), []);
  return <>{jobs.map((job) => <StoryUploadBubble key={job.id} job={job} />)}</>;
}
