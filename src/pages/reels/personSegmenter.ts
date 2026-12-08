import type { ImageSegmenter } from '@mediapipe/tasks-vision';

// Finds people in the camera frame so effects can blur only the background
// or brighten only skin. Loaded lazily the first time it is needed.
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL = `${import.meta.env.BASE_URL || '/'}models/selfie_segmenter.tflite`;

let segmenter: ImageSegmenter | null = null;
let loading: Promise<ImageSegmenter | null> | null = null;

export function loadPersonSegmenter(): Promise<ImageSegmenter | null> {
  if (segmenter) return Promise.resolve(segmenter);
  if (loading) return loading;
  loading = (async () => {
    try {
      const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
      const files = await FilesetResolver.forVisionTasks(WASM_URL);
      const make = (delegate: 'GPU' | 'CPU') => ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
      try { segmenter = await make('GPU'); } catch { segmenter = await make('CPU'); }
      return segmenter;
    } catch (error) {
      console.warn('Person segmentation unavailable', error);
      loading = null;
      return null;
    }
  })();
  return loading;
}

const input = typeof document !== 'undefined' ? document.createElement('canvas') : null;
const maskCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
let maskData: ImageData | null = null;
let hasMask = false;
let lastRun = 0;
let lastTimestamp = 0;

/** Returns the latest person mask (alpha = person), same aspect as the source frame. */
export function updatePersonMask(source: CanvasImageSource, sourceWidth: number, sourceHeight: number, now: number): HTMLCanvasElement | null {
  if (!input || !maskCanvas || !sourceWidth || !sourceHeight) return null;
  if (!segmenter) { void loadPersonSegmenter(); return hasMask ? maskCanvas : null; }
  if (now - lastRun < 45) return hasMask ? maskCanvas : null;
  lastRun = now;
  const iw = 192, ih = Math.max(2, Math.round(192 * sourceHeight / sourceWidth));
  if (input.width !== iw || input.height !== ih) { input.width = iw; input.height = ih; }
  const ic = input.getContext('2d');
  if (!ic) return null;
  ic.drawImage(source, 0, 0, iw, ih);
  lastTimestamp = Math.max(lastTimestamp + 1, Math.round(now));
  try {
    segmenter.segmentForVideo(input, lastTimestamp, (result) => {
      const mask = result.confidenceMasks?.[0];
      if (!mask) return;
      const values = mask.getAsFloat32Array();
      const mw = mask.width, mh = mask.height;
      if (maskCanvas.width !== mw || maskCanvas.height !== mh || !maskData) {
        maskCanvas.width = mw; maskCanvas.height = mh;
        maskData = new ImageData(mw, mh);
      }
      const d = maskData.data;
      for (let i = 0, p = 0; i < values.length; i++, p += 4) {
        d[p] = d[p + 1] = d[p + 2] = 255;
        // Firm up the edge so the person stays fully sharp
        const v = Math.min(1, Math.max(0, (values[i] - .25) / .5));
        d[p + 3] = v * 255;
      }
      maskCanvas.getContext('2d')?.putImageData(maskData, 0, 0);
      hasMask = true;
    });
  } catch (error) {
    console.warn('Segmentation frame failed', error);
  }
  return hasMask ? maskCanvas : null;
}

export function resetPersonMask() { hasMask = false; }
