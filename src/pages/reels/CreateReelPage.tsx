import { startNativeBackgroundUpload, supportsNativeBackgroundUpload } from '@/services/nativeBackgroundUpload';
import useGoBack from '@/hooks/use-go-back';
import { NO_EFFECT, renderEffect, createEffectRecordingStream, recordingFileExtension, type CameraEffect } from './cameraEffects';
import { EffectsBrowser } from '@/components/reels/EffectsBrowser';
import './createReel.css';
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  X,
  Loader2,
  ArrowLeft,
  Music2,
  Image as ImageIcon,
  Play,
  Pause,
  ChevronRight,
  Sparkles,
  Wand2,
  Check,
  Camera,
  RotateCw,
  Scissors,
  ImagePlus,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { createReel, createPost, createStory, uploadImage, type ReelMusic } from '@/services/api';
import { createVideo, uploadVideoFile, uploadVideoThumbnail } from '@/services/videos';
import type { MusicTrack } from '@/services/music';
import MusicPickerSheet from '@/components/reels/MusicPickerSheet';
import MusicTrimmer from '@/components/reels/MusicTrimmer';
import GallerySheet from '@/components/reels/GallerySheet';
import { canUseInAppGallery, hasGalleryAccess, loadGallery, loadThumb } from '@/services/deviceGallery';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { uploadMediaWithProgress } from '@/services/mediaUpload';
import { savePersistentJob, deletePersistentJob, updatePersistentJobProgress, markJobActive, unmarkJobActive, markUploadActiveInSession, clearUploadActiveInSession } from '@/services/persistentUploadQueue';
import { doneUrlFor, finishUpload, startUpload, updateUpload, runBackgroundUpload, requestUploadNotifications } from '@/services/uploadManager';
import {
  sendBrowserPushNotification,
  requestNotificationPermission,
} from '@/lib/browserPushNotification';

type Mode = 'post' | 'story' | 'reel' | 'video';
type Step = 'camera' | 'edit' | 'details';

const CreateReelPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const goBack = useGoBack('/reels');
  const location = useLocation();
  const [searchParams] = useSearchParams();

  // Mode: Post | Story | Reel | Video
  const initialMode = (searchParams.get('mode') as Mode) || 'reel';
  const [activeMode, setActiveMode] = useState<Mode>(initialMode);
  const [step, setStep] = useState<Step>('camera');

  // Camera & recording states
  const videoStreamRef = useRef<HTMLVideoElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [frontCamera, setFrontCamera] = useState(true);

  // Camera effects (opened from the top-right effects button)
  const [selectedEffect, setSelectedEffect] = useState<CameraEffect>(NO_EFFECT);
  const [showEffectsSearchModal, setShowEffectsSearchModal] = useState(false);
  const [searchEffectsInitially, setSearchEffectsInitially] = useState(false);
  const [savedEffects, setSavedEffects] = useState<string[]>([]);
  const effectCanvasRef = useRef<HTMLCanvasElement>(null);
  const recordingCaptureRef = useRef<MediaStream | null>(null);
  const toggleSavedEffect = (id: string) => setSavedEffects((ids) => ids.includes(id) ? ids.filter((saved) => saved !== id) : [...ids, id]);
  const openEffects = (search = false) => { setSearchEffectsInitially(search); setShowEffectsSearchModal(true); };

  // Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recordDuration, setRecordDuration] = useState(0);
  const maxRecordDuration = 60; // seconds per hold-to-record clip
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isHoldingShutterRef = useRef(false);
  const recordStartedAtRef = useRef(0);

  // Hold-and-slide-up zoom (hardware zoom when the camera supports it, otherwise digital)
  const [zoomMode, setZoomMode] = useState<'unknown' | 'hardware' | 'digital'>('unknown');
  const [zoomLevel, setZoomLevel] = useState(1);
  const zoomRef = useRef(1);
  const hwZoomRangeRef = useRef<{ min: number; max: number } | null>(null);
  const zoomFrameRef = useRef(0);
  const holdStartYRef = useRef(0);
  const MAX_ZOOM = 5;

  // Smooth camera flip: freeze the last frame while the other camera opens
  const [flipping, setFlipping] = useState(false);
  const [flipSnapshot, setFlipSnapshot] = useState<string | null>(null);

  // Gallery inputs
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryThumb, setGalleryThumb] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  // Selected media
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<'image' | 'video'>('video');

  // Video trimming
  const editVideoRef = useRef<HTMLVideoElement>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [isPlayingPreview, setIsPlayingPreview] = useState(true);

  // Music state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [trimTrack, setTrimTrack] = useState<MusicTrack | null>(null);
  const [track, setTrack] = useState<MusicTrack | null>(null);
  const [startMs, setStartMs] = useState(0);
  const [muteOriginal, setMuteOriginal] = useState(true);
  const audioPreviewRef = useRef<HTMLAudioElement>(null);

  // Details / share fields
  const [caption, setCaption] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDescription, setVideoDescription] = useState('');
  const [videoVisibility, setVideoVisibility] = useState<'public' | 'private'>('public');

  // Cover / thumbnail
  const [coverBlob, setCoverBlob] = useState<Blob | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);

  // Upload progress
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);

  // Cleanup previews
  useEffect(() => {
    return () => {
      if (mediaPreview) URL.revokeObjectURL(mediaPreview);
      if (coverPreview) URL.revokeObjectURL(coverPreview);
      stopCamera();
    };
  }, []);

  // Request browser push notification permission proactively
  useEffect(() => {
    void requestNotificationPermission();
  }, []);

  // Pre-load the in-app gallery so it opens instantly (only when access was already given)
  useEffect(() => {
    if (step !== 'camera' || !canUseInAppGallery()) return;
    let alive = true;
    void hasGalleryAccess().then(async (granted) => {
      if (!granted || !alive) return;
      const items = await loadGallery().catch(() => []);
      if (items[0] && alive) {
        items.slice(0, 18).forEach((it) => void loadThumb(it).catch(() => {}));
        const thumb = await loadThumb(items[0]).catch(() => null);
        if (alive && thumb) setGalleryThumb(thumb);
      }
    });
    return () => { alive = false; };
  }, [step]);

  // Audio passed from Song page
  useEffect(() => {
    const passed = (location.state as { track?: MusicTrack } | null)?.track;
    if (passed?.previewUrl) {
      setTrack(passed);
      setStartMs(0);
    }
  }, [location.state]);

  // Start Camera Stream with pure device facingMode (fastest negotiation)
  const startCamera = useCallback(async () => {
    setCameraReady(false);
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: frontCamera ? 'user' : 'environment',
          },
          audio: false,
        });
      } catch (err1) {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }
      streamRef.current = stream;
      setHasCameraPermission(true);

      // Zoom support: real camera zoom if available, else digital (canvas) zoom
      zoomRef.current = 1;
      setZoomLevel(1);
      try {
        const videoTrack = stream.getVideoTracks()[0];
        const caps = (videoTrack?.getCapabilities?.() || {}) as { zoom?: { min: number; max: number } };
        if (caps.zoom && caps.zoom.max > caps.zoom.min) {
          hwZoomRangeRef.current = { min: caps.zoom.min, max: caps.zoom.max };
          setZoomMode('hardware');
        } else {
          hwZoomRangeRef.current = null;
          setZoomMode('digital');
        }
      } catch {
        hwZoomRangeRef.current = null;
        setZoomMode('digital');
      }

      // Pre-warm the mic so hold-to-record starts instantly
      navigator.mediaDevices.getUserMedia({ audio: true }).then((audioStream) => {
        if (streamRef.current === stream && stream.getAudioTracks().length === 0) {
          audioStream.getAudioTracks().forEach((t) => stream.addTrack(t));
        } else {
          audioStream.getTracks().forEach((t) => t.stop());
        }
      }).catch(() => {
        // Audio optional
      });

      const v = videoStreamRef.current;
      if (v) {
        v.muted = true;
        v.playsInline = true;
        v.setAttribute('playsinline', 'true');
        v.setAttribute('webkit-playsinline', 'true');
        v.srcObject = stream;
        v.play().catch(() => {});
      }
    } catch (err) {
      console.warn('Camera permission denied or camera not found:', err);
      setHasCameraPermission(false);
      setCameraReady(false);
    }
  }, [frontCamera]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoStreamRef.current) {
      videoStreamRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  // Continuous stream sync to video element
  useEffect(() => {
    const v = videoStreamRef.current;
    const s = streamRef.current;
    if (v && s && v.srcObject !== s) {
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', 'true');
      v.setAttribute('webkit-playsinline', 'true');
      v.srcObject = s;
      v.play().catch(() => {});
    }
  });

  // Camera management on step changes
  useEffect(() => {
    if (step === 'camera') {
      startCamera();
    } else {
      stopCamera();
    }
  }, [step, frontCamera, startCamera, stopCamera]);

  // Canvas is used for effects, and for digital zoom when the camera has no real zoom.
  const useCanvas = (selectedEffect && selectedEffect.id !== 'none') || zoomMode === 'digital';

  // The visible canvas is also the recorder source: effects are baked into the video.
  useEffect(() => {
    if (step !== 'camera' || hasCameraPermission !== true || !useCanvas) return;
    let frame = 0;
    const draw = (time: number) => {
      const video = videoStreamRef.current;
      const canvas = effectCanvasRef.current;
      if (video && canvas && video.readyState >= 2) {
        const rect = canvas.getBoundingClientRect();
        const width = Math.max(2, Math.round(Math.min(720, rect.width * 2)));
        const height = Math.max(2, Math.round(width * rect.height / Math.max(1, rect.width)));
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        const context = canvas.getContext('2d');
        const digitalZoom = zoomMode === 'digital' ? zoomRef.current : 1;
        const frameEffect = digitalZoom > 1 ? { ...selectedEffect, zoom: selectedEffect.zoom * digitalZoom } : selectedEffect;
        if (context) renderEffect(context, video, video.videoWidth, video.videoHeight, frameEffect, time, frontCamera);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [step, hasCameraPermission, selectedEffect, frontCamera, useCanvas, zoomMode]);

  useEffect(() => () => {
    recordingCaptureRef.current?.getVideoTracks().forEach((track) => track.stop());
  }, []);

  // Handle Recording start / stop
  const startRecording = async () => {
    if (!streamRef.current || isRecording) return;
    recordedChunksRef.current = [];
    try {
      if (streamRef.current.getAudioTracks().length === 0) {
        const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioStream.getAudioTracks().forEach((t) => streamRef.current?.addTrack(t));
      }
    } catch {
      // Audio optional
    }
    // Finger already lifted while the mic was opening
    if (!isHoldingShutterRef.current) return;

    let mimeType = 'video/webm;codecs=vp8,opus';
    if (!MediaRecorder.isTypeSupported(mimeType)) {
      mimeType = 'video/mp4';
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = '';
      }
    }

    try {
      const options = mimeType ? { mimeType } : undefined;
      const camera = streamRef.current;
      if (!camera) throw new Error('Camera is not ready.');
      let capture: MediaStream;
      if (useCanvas && effectCanvasRef.current) {
        capture = createEffectRecordingStream(effectCanvasRef.current, camera);
      } else {
        capture = camera;
      }
      recordingCaptureRef.current = capture;
      const recorder = new MediaRecorder(capture, options);

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        recordingCaptureRef.current?.getVideoTracks().forEach((track) => track.stop());
        recordingCaptureRef.current = null;
        const recordedMimeType = recorder.mimeType || mimeType || 'video/webm';
        const blob = new Blob(recordedChunksRef.current, { type: recordedMimeType });
        if (blob.size === 0 || Date.now() - recordStartedAtRef.current < 400) {
          toast.info('Record karne ke liye button daba ke rakhein');
          return;
        }
        const file = new File([blob], `recording_${Date.now()}.${recordingFileExtension(recordedMimeType)}`, { type: recordedMimeType });
        handleMediaLoaded(file, 'video');
      };

      mediaRecorderRef.current = recorder;
      recorder.start(100);
      // Play the selected song while recording, from the chosen start point
      const song = audioPreviewRef.current;
      if (song && track?.previewUrl) {
        song.currentTime = startMs / 1000;
        void song.play().catch(() => {});
      }
      recordStartedAtRef.current = Date.now();
      setIsRecording(true);
      setRecordDuration(0);

      const startTimestamp = Date.now();
      recordTimerRef.current = setInterval(() => {
        const elapsed = (Date.now() - startTimestamp) / 1000;
        setRecordDuration(elapsed);
        if (elapsed >= maxRecordDuration) {
          stopRecording();
        }
      }, 100);
    } catch (err) {
      recordingCaptureRef.current?.getVideoTracks().forEach((track) => track.stop());
      recordingCaptureRef.current = null;
      console.error('Failed to start MediaRecorder:', err);
      toast.error('Recording shuru nahi ho paayi. Gallery se select karein.');
    }
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    audioPreviewRef.current?.pause();
    setIsRecording(false);
  };

  // Flip camera — freeze the current frame with a quick flip animation while the other camera opens
  const toggleCameraFlip = () => {
    if (isRecording || flipping) return;
    const v = videoStreamRef.current;
    const fxCanvas = effectCanvasRef.current;
    try {
      const snap = document.createElement('canvas');
      snap.width = 180;
      snap.height = 320;
      const ctx = snap.getContext('2d');
      const src: CanvasImageSource | null = fxCanvas && useCanvas ? fxCanvas : v && v.readyState >= 2 ? v : null;
      if (ctx && src) {
        const sw = src instanceof HTMLVideoElement ? src.videoWidth : (src as HTMLCanvasElement).width;
        const sh = src instanceof HTMLVideoElement ? src.videoHeight : (src as HTMLCanvasElement).height;
        const ratio = Math.max(snap.width / sw, snap.height / sh);
        const cw = snap.width / ratio, ch = snap.height / ratio;
        if (frontCamera && src instanceof HTMLVideoElement) { ctx.translate(snap.width, 0); ctx.scale(-1, 1); }
        ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, snap.width, snap.height);
        setFlipSnapshot(snap.toDataURL('image/jpeg', 0.6));
      }
    } catch {
      setFlipSnapshot(null);
    }
    setFlipping(true);
    setFrontCamera((prev) => !prev);
  };

  // Hide the frozen frame as soon as the new camera is showing frames
  useEffect(() => {
    if (!flipping || !cameraReady) return;
    const t = setTimeout(() => { setFlipping(false); setFlipSnapshot(null); }, 120);
    return () => clearTimeout(t);
  }, [flipping, cameraReady]);

  // Safety: never keep the frozen frame forever
  useEffect(() => {
    if (!flipping) return;
    const t = setTimeout(() => { setFlipping(false); setFlipSnapshot(null); }, 2500);
    return () => clearTimeout(t);
  }, [flipping]);

  // Apply a zoom factor (1 = normal). Throttled to one update per frame.
  const applyZoom = (factor: number) => {
    const z = Math.min(MAX_ZOOM, Math.max(1, factor));
    zoomRef.current = z;
    if (zoomFrameRef.current) return;
    zoomFrameRef.current = requestAnimationFrame(() => {
      zoomFrameRef.current = 0;
      const current = zoomRef.current;
      setZoomLevel(current);
      const range = hwZoomRangeRef.current;
      const track = streamRef.current?.getVideoTracks()[0];
      if (zoomMode === 'hardware' && range && track) {
        const target = Math.min(range.max, Math.max(range.min, range.min * current));
        track.applyConstraints({ advanced: [{ zoom: target } as MediaTrackConstraintSet] }).catch(() => {});
      }
    });
  };

  // Shutter: press and hold to record, slide finger up to zoom, release to stop
  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activeMode === 'video') return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    holdStartYRef.current = e.clientY;
    isHoldingShutterRef.current = true;
    if (navigator.vibrate) navigator.vibrate(15);
    void startRecording();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isHoldingShutterRef.current) return;
    const travel = holdStartYRef.current - e.clientY; // up = positive
    const range = Math.max(220, window.innerHeight * 0.55);
    applyZoom(1 + (Math.max(0, travel) / range) * (MAX_ZOOM - 1));
  };

  const handlePointerUp = () => {
    if (!isHoldingShutterRef.current) return;
    isHoldingShutterRef.current = false;
    stopRecording();
    applyZoom(1);
  };

  const handleShutterClick = () => {
    if (activeMode === 'video') {
      galleryInputRef.current?.click();
    }
  };

  // Media loaded from Camera or Gallery
  const handleMediaLoaded = (file: File, type: 'image' | 'video') => {
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setMediaFile(file);
    setMediaType(type);
    const url = URL.createObjectURL(file);
    setMediaPreview(url);

    if (type === 'video') {
      const tempV = document.createElement('video');
      tempV.src = url;
      tempV.onloadedmetadata = () => {
        const d = tempV.duration || 15;
        setVideoDuration(d);
        setTrimStart(0);
        setTrimEnd(d);
        captureCoverFromTime(tempV, Math.min(0.5, d));
      };
      setStep('edit');
    } else {
      setStep('edit');
    }
  };

  // Gallery Picker (Instant 0ms trigger)
  const handleGalleryClick = () => {
    stopCamera();
    if (!galleryInputRef.current) return;
    galleryInputRef.current.click();
  };

  const handleGalleryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isVid = file.type.startsWith('video/') || /\.(mp4|mov|webm|avi|m4v)$/i.test(file.name);
    if (activeMode === 'reel' || activeMode === 'video') {
      if (!isVid) {
        toast.error('Kripya video file select karein');
        return;
      }
    }

    if (isVid && file.size > 150 * 1024 * 1024) {
      toast.error('Video 150MB se chhota hona chahiye');
      return;
    }

    handleMediaLoaded(file, isVid ? 'video' : 'image');
    e.target.value = '';
  };

  // Video preview looping between trimStart and trimEnd
  useEffect(() => {
    const v = editVideoRef.current;
    if (!v || mediaType !== 'video') return;

    const handleTimeUpdate = () => {
      if (trimEnd > 0 && v.currentTime >= trimEnd) {
        v.currentTime = trimStart;
        if (isPlayingPreview) void v.play().catch(() => {});
      }
    };

    v.addEventListener('timeupdate', handleTimeUpdate);
    return () => v.removeEventListener('timeupdate', handleTimeUpdate);
  }, [trimStart, trimEnd, isPlayingPreview, mediaType]);

  // Sync background music with video preview
  useEffect(() => {
    const a = audioPreviewRef.current;
    if (!a || !track?.previewUrl) return;

    a.currentTime = startMs / 1000;
    if (isPlayingPreview && step === 'edit') {
      void a.play().catch(() => {});
    } else {
      a.pause();
    }
  }, [track, startMs, isPlayingPreview, step]);

  // Capture cover image from video at specified time
  const captureCoverFromTime = (videoEl: HTMLVideoElement, timeSec: number) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = videoEl.videoWidth || 720;
      canvas.height = videoEl.videoHeight || 1280;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          if (coverPreview) URL.revokeObjectURL(coverPreview);
          setCoverBlob(blob);
          setCoverPreview(URL.createObjectURL(blob));
        },
        'image/jpeg',
        0.85
      );
    } catch (e) {
      console.warn('Cover capture error:', e);
    }
  };

  const handleCustomCoverPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith('image/')) {
      toast.error('Photo select karein');
      return;
    }
    if (coverPreview) URL.revokeObjectURL(coverPreview);
    setCoverBlob(f);
    setCoverPreview(URL.createObjectURL(f));
  };

  // Music handlers
  const handleTrackSelect = (selected: MusicTrack) => {
    setPickerOpen(false);
    if (!mediaPreview) {
      // On the camera: use the song right away so it plays while recording
      setTrack(selected);
      setStartMs(0);
      setMuteOriginal(true);
      toast.success(`Music added: ${selected.title}`);
      return;
    }
    setTrimTrack(selected);
  };

  const openGallery = () => {
    if (canUseInAppGallery()) {
      setGalleryOpen(true);
      return;
    }
    galleryInputRef.current?.click();
  };

  const handleGalleryPick = (file: File, type: 'image' | 'video') => {
    if ((activeMode === 'reel' || activeMode === 'video') && type !== 'video') {
      toast.error('Kripya video select karein');
      return;
    }
    setGalleryOpen(false);
    handleMediaLoaded(file, type);
  };

  const handleDoneTrim = ({
    startMs: chosenStart,
    muteOriginal: nextMuteOriginal,
  }: {
    startMs: number;
    muteOriginal: boolean;
  }) => {
    if (trimTrack) {
      setTrack(trimTrack);
      setStartMs(chosenStart);
      setMuteOriginal(nextMuteOriginal);
      toast.success(`Music added: ${trimTrack.title}`);
    }
    setTrimTrack(null);
  };

  // Upload and Share (Background resilient upload)
  const handlePublish = async () => {
    if (!user) {
      toast.error('Pehle login karein');
      return;
    }
    if (!mediaFile) {
      toast.error('Media select karein');
      return;
    }

    if (activeMode === 'video' && !videoTitle.trim()) {
      toast.error('Video ka title likhein');
      return;
    }

    // Proactively request browser push notifications on user tap
    void requestUploadNotifications();

    const modeLabel = activeMode.toUpperCase();
    const currentMode = activeMode;
    const currentFile = mediaFile;
    const currentCoverBlob = coverBlob;
    const currentCaption = caption;
    const currentTitle = videoTitle;
    const currentDesc = videoDescription;
    const currentVis = videoVisibility;
    const currentDur = videoDuration;
    const currentTrack = track;
    const currentStartMs = startMs;
    const currentMute = muteOriginal;
    const currentUserId = user.id;

    const musicPayload: ReelMusic | null = currentTrack
      ? {
          track_id: currentTrack.id,
          title: currentTrack.title,
          artist: currentTrack.artist,
          artwork_url: currentTrack.artwork,
          preview_url: currentTrack.previewUrl,
          start_ms: currentStartMs,
          duration_ms: currentTrack.durationMs,
          mute_original: currentMute,
        }
      : null;

    const persistentJobId = `upload_${currentMode}_${Date.now()}`;
    const extension = (currentFile.name.split('.').pop() || (currentMode === 'reel' || currentMode === 'video' ? 'mp4' : 'jpg')).toLowerCase();
    const storagePath = `${currentUserId}/${currentMode}_${persistentJobId}.${extension}`;
    markJobActive(persistentJobId);
    markUploadActiveInSession(persistentJobId);
    const persistentJob = {
      id: persistentJobId,
      kind: currentMode,
      label: `${modeLabel} Upload`,
      fileBlob: currentFile,
      fileName: currentFile.name,
      fileType: currentFile.type,
      storagePath,
      coverBlob: currentCoverBlob,
      userId: currentUserId,
      caption: currentCaption,
      videoTitle: currentTitle,
      videoDescription: currentDesc,
      videoVisibility: currentVis,
      videoDuration: currentDur,
      musicPayload,
      progress: 0,
      status: 'uploading',
      createdAt: Date.now(),
    } satisfies import("@/services/persistentUploadQueue").PersistentUploadJob;
    await savePersistentJob(persistentJob);

    toast.success(`${modeLabel} upload shuru ho gaya... (1 se 100% count upar dekhein) 🚀`);
    navigate(currentMode === 'video' ? '/videos' : currentMode === 'reel' ? '/reels' : '/stories');

    if (supportsNativeBackgroundUpload()) {
      try {
        await startNativeBackgroundUpload(persistentJob);
        toast.success(`${modeLabel} successfully upload ho gaya! 🎉`);
      } catch (error) {
        await deletePersistentJob(persistentJobId);
        toast.error(error instanceof Error ? error.message : 'Upload fail ho gaya');
      } finally {
        unmarkJobActive(persistentJobId);
        clearUploadActiveInSession(persistentJobId);
      }
      return;
    }

    runBackgroundUpload({
      kind: currentMode,
      label: `${modeLabel} Upload`,
      thumbnailUrl: coverPreview || mediaPreview || undefined,
      thumbnailType: coverPreview ? 'image' : 'video',
      task: async (updateProgress) => {
        if (currentMode === 'reel') {
          const videoUrl = await uploadMediaWithProgress('reels', currentFile, currentUserId, (p) => {
            setUploadPercent(p);
            updateProgress(p);
            void updatePersistentJobProgress(persistentJobId, p);
          }, storagePath);

          let coverUrl: string | null = null;
          if (currentCoverBlob) {
            try {
              const coverFile = new File([currentCoverBlob], `cover_${Date.now()}.jpg`, { type: 'image/jpeg' });
              coverUrl = await uploadImage('posts', coverFile, currentUserId);
            } catch {
              coverUrl = null;
            }
          }

          const reelId = await createReel(currentUserId, videoUrl, currentCaption.trim() || '', coverUrl || undefined, musicPayload);
          return doneUrlFor('reel', reelId);
        } else if (currentMode === 'story') {
          const mediaUrl = await uploadMediaWithProgress('stories', currentFile, currentUserId, (p) => {
            setUploadPercent(p);
            updateProgress(p);
            void updatePersistentJobProgress(persistentJobId, p);
          }, storagePath);
          await createStory(mediaUrl, currentCaption.trim() || null, musicPayload);
        } else if (currentMode === 'post') {
          const mediaUrl = await uploadMediaWithProgress('posts', currentFile, currentUserId, (p) => {
            setUploadPercent(p);
            updateProgress(p);
            void updatePersistentJobProgress(persistentJobId, p);
          }, storagePath);
          const postId = await createPost(mediaUrl, currentCaption.trim() || null, musicPayload);
          return doneUrlFor('post', postId);
        } else if (currentMode === 'video') {
          const videoUrl = await uploadVideoFile(currentFile, currentUserId, (p) => {
            setUploadPercent(p);
            updateProgress(p);
            void updatePersistentJobProgress(persistentJobId, p);
          }, storagePath);

          let thumbUrl: string | null = null;
          if (currentCoverBlob) {
            try {
              thumbUrl = await uploadVideoThumbnail(currentCoverBlob, currentUserId);
            } catch {
              thumbUrl = null;
            }
          }

          const createdVideo = await createVideo({
            userId: currentUserId,
            title: currentTitle.trim(),
            description: currentDesc.trim() || undefined,
            videoUrl,
            thumbnailUrl: thumbUrl,
            durationSec: currentDur ? Math.round(currentDur) : null,
            visibility: currentVis,
          });
          return doneUrlFor('video', createdVideo?.id);
        }
      },
      onSuccess: () => {
        unmarkJobActive(persistentJobId);
        clearUploadActiveInSession(persistentJobId);
        void deletePersistentJob(persistentJobId);
        toast.success(`${modeLabel} successfully upload ho gaya! 🎉`);
      },
      onError: (err) => {
        unmarkJobActive(persistentJobId);
        clearUploadActiveInSession(persistentJobId);
        void deletePersistentJob(persistentJobId);
        toast.error(err instanceof Error ? err.message : 'Upload fail ho gaya. Kripya dobara try karein.');
      },
    });
  };

  return (
    <div className="fixed inset-0 bg-black text-white select-none overflow-hidden flex flex-col z-[100]">
      {/* ========================================================================= */}
      {/* 1. CAMERA VIEW (Authentic Instagram Reels Camera Layout) */}
      {/* ========================================================================= */}
      {step === 'camera' && (
        <div className="relative w-full h-full flex flex-col justify-between overflow-hidden bg-black">
          {/* Live Viewfinder */}
          <div className="absolute inset-0 bg-black flex items-center justify-center overflow-hidden">
            {hasCameraPermission === false ? (
              <div className="flex flex-col items-center justify-center p-6 text-center space-y-4 max-w-xs z-10">
                <div className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center text-white/80">
                  <Camera className="w-8 h-8" />
                </div>
                <p className="text-sm font-semibold text-white">Camera access nahi mila ya band hai</p>
                <p className="text-xs text-white/60">Aap device gallery se video/photo select karke direct upload kar sakte hain.</p>
                <div className="flex flex-col gap-2 w-full pt-1">
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="px-5 py-2.5 rounded-full bg-gradient-to-r from-fuchsia-600 via-pink-500 to-amber-400 text-white text-xs font-bold shadow-lg active:scale-95 transition-all"
                  >
                    Retry Camera
                  </button>
                  <button
                    type="button"
                    onClick={openGallery}
                    className="px-5 py-2.5 rounded-full bg-white/10 text-white text-xs font-bold shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
                  >
                    <ImageIcon className="w-4 h-4" />
                    <span>Gallery se select karein</span>
                  </button>
                </div>
              </div>
            ) : (
              <video
                ref={videoStreamRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={(e) => {
                  const target = e.currentTarget;
                  target.muted = true;
                  target.play().catch(() => {});
                  setCameraReady(true);
                }}
                onCanPlay={(e) => {
                  const target = e.currentTarget;
                  target.muted = true;
                  target.play().catch(() => {});
                  setCameraReady(true);
                }}
                onPlay={() => {
                  setCameraReady(true);
                  setHasCameraPermission(true);
                }}
                className={`w-full h-full object-cover transition-opacity duration-200 ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
                style={{
                  transform: frontCamera ? 'scaleX(-1)' : 'none',
                }}
              />
            )}

            {/* Frozen frame during camera flip (smooth, no black flash) */}
            {flipping && flipSnapshot && (
              <img src={flipSnapshot} alt="" className="cam-flip-freeze" />
            )}

            {!cameraReady && !flipping && hasCameraPermission !== false && (
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-10 bg-gradient-to-b from-fuchsia-950/40 via-black to-black">
                <span className="cam-open-orb" />
                <span className="text-[11px] text-white/60 mt-4 font-semibold tracking-[0.2em] uppercase">Camera</span>
              </div>
            )}

            {hasCameraPermission === true && useCanvas && (
              <canvas ref={effectCanvasRef} className="camera-effect-output" aria-label="Live camera with selected effect" />
            )}

            {/* Recording glow frame */}
            {isRecording && <div className="cam-rec-frame" />}

            {/* Zoom indicator */}
            {zoomLevel > 1.05 && (
              <div className="absolute left-1/2 -translate-x-1/2 bottom-[230px] z-40 px-3 py-1 rounded-full bg-black/55 backdrop-blur-xl border border-white/15 text-[12px] font-bold text-white tabular-nums pointer-events-none">
                {zoomLevel.toFixed(1)}x
              </div>
            )}
          </div>

          {/* TOP BAR: Close, Audio pill, Effects */}
          <div
            className="relative z-30 flex items-center justify-between px-4 pb-10 bg-gradient-to-b from-black/70 via-black/25 to-transparent"
            style={{ paddingTop: 'calc(var(--pg-status-bar, 0px) + 14px)' }}
          >
            {/* Close / Back button */}
            <button
              type="button"
              onClick={goBack}
              className="cam-glass-btn"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Add Audio Pill */}
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="cam-audio-pill"
            >
              <span className="cam-audio-pill-inner">
                <span className="w-6 h-6 rounded-full bg-gradient-to-tr from-fuchsia-500 via-pink-500 to-amber-400 flex items-center justify-center shadow-[0_0_14px_rgba(236,72,153,0.6)]">
                  <Music2 className={`w-3.5 h-3.5 text-white ${track ? 'animate-spin [animation-duration:3s]' : ''}`} />
                </span>
                <span className="truncate max-w-[130px] font-semibold tracking-tight">
                  {track ? track.title : 'Add audio'}
                </span>
              </span>
            </button>

            {/* Effects button (opens effects search) */}
            <button
              type="button"
              onClick={() => openEffects(false)}
              className={`cam-glass-btn ${selectedEffect.id !== 'none' ? 'cam-glass-btn-active' : ''}`}
              aria-label="Effects"
              title="Effects"
            >
              <Sparkles className="w-5 h-5" />
            </button>
          </div>

          {/* Selected effect chip */}
          {selectedEffect.id !== 'none' && (
            <div className="relative z-30 flex justify-center -mt-6">
              <button
                type="button"
                onClick={() => setSelectedEffect(NO_EFFECT)}
                className="flex items-center gap-1.5 px-3 h-8 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 text-[11px] font-semibold text-white active:scale-95 transition-transform"
              >
                <Sparkles className="w-3.5 h-3.5 text-pink-300" />
                <span className="truncate max-w-[140px]">{selectedEffect.name}</span>
                <X className="w-3.5 h-3.5 text-white/70" />
              </button>
            </div>
          )}

          <div className="flex-1" />

          {/* BOTTOM CONTROLS & SHUTTER DOCK */}
          <div
            className="relative z-30 flex flex-col items-center pt-16 bg-gradient-to-t from-black via-black/70 to-transparent space-y-4"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}
          >
            {/* SHUTTER ROW: Gallery left, Shutter center, Flip right */}
            <div className="w-full max-w-sm px-8 flex items-center justify-between">
              {/* Gallery Button */}
              <button
                type="button"
                onClick={openGallery}
                className={`cam-side-btn cam-gallery-btn rounded-2xl transition-opacity duration-200 ${isRecording ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
                title="Open Gallery"
                aria-label="Open Gallery"
              >
                {galleryThumb ? <img src={galleryThumb} alt="" className="cam-gallery-thumb" /> : <ImageIcon className="w-5 h-5 text-white" />}
              </button>

              {/* Shutter Button: hold to record, slide up to zoom */}
              <div className="relative flex items-center justify-center w-[96px] h-[96px]">
                {/* Progress ring while recording */}
                <svg
                  className={`absolute inset-0 w-[96px] h-[96px] -rotate-90 pointer-events-none transition-opacity duration-200 ${isRecording ? 'opacity-100' : 'opacity-0'}`}
                >
                  <defs>
                    <linearGradient id="reelProgressGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#ff2d55" />
                      <stop offset="60%" stopColor="#ff375f" />
                      <stop offset="100%" stopColor="#ff9f0a" />
                    </linearGradient>
                  </defs>
                  <circle cx="48" cy="48" r="45" stroke="rgba(255,255,255,0.18)" strokeWidth="4" fill="none" />
                  <circle
                    cx="48"
                    cy="48"
                    r="45"
                    stroke="url(#reelProgressGrad)"
                    strokeWidth="4"
                    strokeLinecap="round"
                    fill="none"
                    strokeDasharray={2 * Math.PI * 45}
                    strokeDashoffset={2 * Math.PI * 45 * (1 - Math.min(1, recordDuration / maxRecordDuration))}
                  />
                </svg>

                <button
                  type="button"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onClick={handleShutterClick}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`cam-shutter ${isRecording ? 'cam-shutter-rec' : ''}`}
                  style={{ touchAction: 'none' }}
                  aria-label={isRecording ? 'Recording' : 'Hold to record'}
                >
                  <span className="cam-shutter-core" />
                </button>
              </div>

              {/* Flip Camera Button */}
              <button
                type="button"
                onClick={toggleCameraFlip}
                className={`cam-side-btn rounded-full transition-opacity duration-200 ${isRecording ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
                title="Flip Camera"
              >
                <RotateCw className={`w-5 h-5 text-white transition-transform duration-500 ${frontCamera ? 'rotate-0' : 'rotate-180'}`} />
              </button>
            </div>

            {/* Recording duration indicator */}
            {isRecording ? (
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-red-600/90 backdrop-blur-xl text-white text-xs font-bold shadow-[0_0_20px_rgba(220,38,38,0.6)]">
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <span className="tabular-nums">{recordDuration.toFixed(1)}s</span>
              </div>
            ) : (
              <p className="text-[11px] text-white/60 tracking-tight">
                {activeMode === 'video' ? 'Tap karke gallery se video chunein' : 'Daba ke rakhein record ke liye · upar slide = zoom'}
              </p>
            )}

            {/* MODES SWITCHER: POST | STORY | REELS | VIDEO */}
            <div className={`w-full flex items-center justify-center pt-1 transition-opacity duration-200 ${isRecording ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
              <div className="cam-modes">
                <span
                  className="cam-modes-pill"
                  style={{ transform: `translateX(${(['post', 'story', 'reel', 'video'] as Mode[]).indexOf(activeMode) * 100}%)` }}
                />
                {(['post', 'story', 'reel', 'video'] as Mode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setActiveMode(m)}
                    className={`cam-mode ${activeMode === m ? 'cam-mode-on' : ''}`}
                  >
                    {m === 'reel' ? 'REELS' : m.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </div>

      <EffectsBrowser open={showEffectsSearchModal} searchInitially={searchEffectsInitially}
        onClose={() => setShowEffectsSearchModal(false)} selected={selectedEffect}
        onSelect={(effect) => { setSelectedEffect(effect); setShowEffectsSearchModal(false); }}
        video={videoStreamRef} saved={savedEffects} onSave={toggleSavedEffect} />

      {/* Hidden File Input for Gallery */}
          <input
            id="creator-gallery-input"
            ref={galleryInputRef}
            type="file"
            accept={activeMode === 'reel' || activeMode === 'video' ? 'video/*' : 'image/*,video/*'}
            className="hidden"
            onChange={handleGalleryChange}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. EDIT / TRIM & MUSIC STEP */}
      {/* ========================================================================= */}
      {step === 'edit' && (
        <div className="relative w-full h-full flex flex-col justify-between bg-black">
          {/* Top Bar: Back, Add Music, Continue/Next */}
          <div className="relative z-20 flex items-center justify-between p-4 bg-gradient-to-b from-black/80 to-transparent">
            <button
              type="button"
              onClick={() => setStep('camera')}
              className="w-10 h-10 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white active:scale-90 transition-transform"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            {/* Music Button */}
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="px-4 py-2 rounded-full bg-black/60 backdrop-blur-md border border-white/20 flex items-center gap-1.5 text-xs font-bold text-white hover:bg-black/80 active:scale-95 transition-transform"
            >
              <Music2 className="w-3.5 h-3.5 text-primary" />
              <span className="truncate max-w-[140px]">{track ? track.title : 'Add Music'}</span>
            </button>

            {/* Next / Continue */}
            <button
              type="button"
              onClick={() => setStep('details')}
              className="px-5 py-2 rounded-full bg-primary text-white text-xs font-bold flex items-center gap-1 shadow-lg active:scale-95 transition-transform"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Media Center Preview */}
          <div className="flex-1 relative flex items-center justify-center overflow-hidden px-2">
            {mediaType === 'video' && mediaPreview ? (
              <div className="relative max-h-[68vh] aspect-[9/16] h-full">
              <video
                ref={editVideoRef}
                src={mediaPreview}
                className="h-full w-full object-cover rounded-2xl shadow-2xl bg-black"
                autoPlay
                playsInline
                loop
                muted={track ? true : false}
                onClick={() => {
                  const v = editVideoRef.current;
                  if (!v) return;
                  if (v.paused) {
                    void v.play();
                    setIsPlayingPreview(true);
                  } else {
                    v.pause();
                    setIsPlayingPreview(false);
                  }
                }}
              />
              {/* Play / pause indicator: tap video to play and hear it */}
              {!isPlayingPreview && (
                <div className="reel-preview-play">
                  <span><Play className="w-8 h-8 text-white ml-1" fill="currentColor" /></span>
                </div>
              )}
              {/* Add music to the recorded video */}
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="reel-music-fab"
                aria-label={track ? 'Change music' : 'Add music'}
                title={track ? 'Change music' : 'Add music'}
              >
                <Music2 className={`w-6 h-6 ${track ? 'animate-spin [animation-duration:3s]' : ''}`} />
              </button>
              </div>
            ) : mediaPreview ? (
              <img
                src={mediaPreview}
                alt="Preview"
                className="max-h-[68vh] w-auto aspect-square object-cover rounded-2xl shadow-2xl"
              />
            ) : null}
          </div>

          {/* Video Trimmer & Controls */}
          <div className="p-4 bg-zinc-950 border-t border-zinc-800 space-y-3">
            {mediaType === 'video' && videoDuration > 0 && (
              <div className="space-y-1.5 bg-zinc-900 p-3.5 rounded-2xl border border-zinc-800">
                <div className="flex items-center justify-between text-xs font-semibold text-zinc-300">
                  <span className="flex items-center gap-1.5">
                    <Scissors className="w-3.5 h-3.5 text-primary" />
                    <span>Trim / Chhota karein</span>
                  </span>
                  <span className="text-zinc-400">
                    {(trimEnd - trimStart).toFixed(1)}s / {videoDuration.toFixed(1)}s
                  </span>
                </div>

                {/* Range Sliders for Start & End Time */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="text-[10px] text-zinc-400">Start: {trimStart.toFixed(1)}s</label>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, trimEnd - 1)}
                      step={0.5}
                      value={trimStart}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setTrimStart(val);
                        if (editVideoRef.current) editVideoRef.current.currentTime = val;
                      }}
                      className="w-full accent-primary h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-400">End: {trimEnd.toFixed(1)}s</label>
                    <input
                      type="range"
                      min={trimStart + 1}
                      max={videoDuration}
                      step={0.5}
                      value={trimEnd}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setTrimEnd(val);
                        if (editVideoRef.current) editVideoRef.current.currentTime = val;
                      }}
                      className="w-full accent-primary h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Music Preview Pill */}
            {track && (
              <div className="flex items-center justify-between bg-zinc-900 px-3.5 py-2.5 rounded-xl border border-zinc-800 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  {track.artwork ? (
                    <img src={track.artwork} alt="" className="w-8 h-8 rounded-lg object-cover" />
                  ) : (
                    <Music2 className="w-4 h-4 text-primary" />
                  )}
                  <span className="font-semibold truncate max-w-[150px]">{track.title}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setTrimTrack(track)}
                  className="text-primary font-bold hover:underline"
                >
                  Edit audio
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. DETAILS & SHARE STEP */}
      {/* ========================================================================= */}
      {step === 'details' && (
        <div className="relative w-full h-full flex flex-col justify-between bg-zinc-950 overflow-y-auto">
          {/* Header */}
          <div className="sticky top-0 z-20 flex items-center justify-between p-4 bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800">
            <button
              type="button"
              onClick={() => {
                if (uploading) {
                  toast.info('Upload background me jari hai 🚀 (Neeche progress bar dekhein)');
                  navigate(activeMode === 'video' ? '/videos' : activeMode === 'reel' ? '/reels' : '/stories');
                } else {
                  setStep('edit');
                }
              }}
              className="w-9 h-9 rounded-full bg-zinc-900 flex items-center justify-center text-white active:scale-90 transition-transform"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-sm font-bold uppercase tracking-wider">
              Share to {activeMode}
            </h2>
            <div className="w-9" />
          </div>

          {/* Form Content */}
          <div className="p-4 space-y-5 flex-1 max-w-lg mx-auto w-full">
            {/* VIDEO MODE: Title, Description, Visibility */}
            {activeMode === 'video' ? (
              <div className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-zinc-300">Video Title *</label>
                  <Input
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    placeholder="Enter video title…"
                    className="bg-zinc-900 border-zinc-800 text-white mt-1 h-11 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-zinc-300">Description</label>
                  <Textarea
                    value={videoDescription}
                    onChange={(e) => setVideoDescription(e.target.value)}
                    placeholder="Tell viewers about your video…"
                    rows={3}
                    className="bg-zinc-900 border-zinc-800 text-white mt-1 rounded-xl resize-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-zinc-300">Visibility</label>
                  <div className="grid grid-cols-2 gap-2 mt-1">
                    <button
                      type="button"
                      onClick={() => setVideoVisibility('public')}
                      className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        videoVisibility === 'public'
                          ? 'bg-primary/20 border-primary text-primary'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      <span>Public</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideoVisibility('private')}
                      className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                        videoVisibility === 'private'
                          ? 'bg-primary/20 border-primary text-primary'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      <span>Private</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* REEL / STORY / POST: Caption */
              <div>
                <label className="text-xs font-bold text-zinc-300">Write a caption…</label>
                <Textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder={`Write about your ${activeMode}… #pixelgram`}
                  rows={3}
                  className="bg-zinc-900 border-zinc-800 text-white mt-1 rounded-xl resize-none"
                />
              </div>
            )}

            {/* Thumbnail / Cover Selection (for Reel or Video) */}
            {(activeMode === 'reel' || activeMode === 'video') && (
              <div className="bg-zinc-900 p-3.5 rounded-2xl border border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-zinc-200">Thumbnail / Cover</span>
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>Upload photo</span>
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-16 h-24 rounded-xl overflow-hidden bg-black border border-zinc-700 shrink-0 flex items-center justify-center">
                    {coverPreview ? (
                      <img src={coverPreview} alt="Cover" className="w-full h-full object-cover" />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-zinc-500" />
                    )}
                  </div>
                  <div className="flex-1 text-xs text-zinc-400 space-y-1">
                    <p className="font-semibold text-zinc-300">Frame captured</p>
                    <p className="text-[11px]">Aap gallery se custom thumbnail photo bhi upload kar sakte hain.</p>
                  </div>
                </div>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleCustomCoverPick}
                />
              </div>
            )}
          </div>

          

          {/* Bottom Share Button */}
          <div className="p-4 bg-zinc-950 border-t border-zinc-800 max-w-lg mx-auto w-full">
            <Button
              onClick={handlePublish}
              disabled={uploading}
              className="w-full h-12 rounded-2xl font-bold text-sm text-white shadow-xl active:scale-95 transition-all"
              style={{ background: 'linear-gradient(135deg, hsl(var(--p1)), hsl(var(--p2)))' }}
            >
              {uploading ? (
                <div className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Uploading {uploadPercent}%…</span>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Send className="w-4 h-4" />
                  <span>Share {activeMode.toUpperCase()}</span>
                </div>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* Hidden Audio element for preview */}
      {track && (
        <audio
          ref={audioPreviewRef}
          src={track.previewUrl}
          loop
        />
      )}

      {/* Music Picker Sheet */}
      <GallerySheet
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        only={activeMode === 'reel' || activeMode === 'video' ? 'video' : undefined}
        onPick={handleGalleryPick}
        onBrowseFiles={() => { setGalleryOpen(false); galleryInputRef.current?.click(); }}
      />

      <MusicPickerSheet
        open={pickerOpen}
        preload={step === 'camera'}
        onClose={() => setPickerOpen(false)}
        onSelect={handleTrackSelect}
      />

      {/* Music Trimmer Modal */}
      {trimTrack && mediaPreview && (
        <MusicTrimmer
          track={trimTrack}
          videoUrl={mediaPreview}
          mediaType={mediaType}
          initialStartMs={startMs}
          initialMuteOriginal={muteOriginal}
          onBack={() => setTrimTrack(null)}
          onDone={handleDoneTrim}
        />
      )}
    </div>
  );
};

export default CreateReelPage;
