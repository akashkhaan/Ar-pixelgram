type Heard = (text: string, final: boolean) => void;
type Handle = { remove: () => Promise<void> | void };
export interface NativeSpeech {
  addListener(ev: string, fn: (d: { matches?: string[]; status?: string }) => void): Promise<Handle>;
  start(o: { language: string; maxResults: number; partialResults: boolean; popup: boolean }): Promise<{ matches?: string[] } | void>;
  stop(): Promise<void>;
}
export const PAUSE_MS: number;
export const FINAL_WAIT_MS: number;
export const SILENCE_MS: number;
export function listenNativeOnce(SR: NativeSpeech, lang: string, onHeard: Heard, onDone: () => void): Promise<{ stop: () => void }>;
