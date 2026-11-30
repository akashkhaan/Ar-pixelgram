export const VOICE_LIMIT_SECONDS = 120;
export function nextVoiceSpeed(current: number): number {
  return current === 1 ? 1.5 : current === 1.5 ? 2 : 1;
}
export function voiceSeconds(text = ''): number {
  const match = /^(\d+):(\d{2})$/.exec(text);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}
export function clampVoiceSeek(time: number, duration: number): number {
  return Number.isFinite(time) && Number.isFinite(duration) ? Math.max(0, Math.min(duration, time)) : 0;
}
export function formatVoiceTime(time: number): string {
  const seconds = Math.max(0, Math.floor(Number.isFinite(time) ? time : 0));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
