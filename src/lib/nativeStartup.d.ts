export function signalAfterPaint(signal: () => void, requestFrame: (callback: FrameRequestCallback) => number, cancelFrame: (id: number) => void): () => void;
