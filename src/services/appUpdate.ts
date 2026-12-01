import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/**
 * In-app update. Har successful APK build GitHub Actions se public
 * "pixelgram-updates" repo me version.json + APK daalta hai
 * (scripts/publish-update.mjs). App sirf wahi public file padhta hai, isliye
 * main repo private ho ya public — update aata rahega.
 */
export const UPDATES_REPO = 'akashkhaan/pixelgram-updates';
const MANIFEST_API = `https://api.github.com/repos/${UPDATES_REPO}/contents/version.json?ref=main`;
const MANIFEST_RAW = `https://raw.githubusercontent.com/${UPDATES_REPO}/main/version.json`;
export const APK_URL_PREFIX = `https://raw.githubusercontent.com/${UPDATES_REPO}/`;
export const VERSION_CODE_OFFSET = 100;

export interface InstalledInfo { versionCode: number; versionName: string; commit: string }
export interface ReleaseNotes { versionCode: number; versionName: string; date?: string; notes: string[] }
export interface UpdateManifest {
  versionCode: number;
  versionName: string;
  commit: string;
  date?: string;
  apkUrl: string;
  sha256?: string;
  notes: string[];
  history: ReleaseNotes[];
}

interface AppUpdatePluginApi {
  getInfo(): Promise<InstalledInfo>;
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  downloadAndInstall(data: { versionCode: number; url: string; sha256?: string }): Promise<void>;
  addListener(event: 'progress', cb: (p: { percent: number; downloaded: number; total: number }) => void): Promise<PluginListenerHandle>;
}

export const AppUpdate = registerPlugin<AppUpdatePluginApi>('AppUpdate');

export function supportsInAppUpdate(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('AppUpdate');
}

export function versionForBuild(build: number) {
  return { versionCode: VERSION_CODE_OFFSET + build, versionName: `1.4.${build}` };
}

export function versionForRun(build: number) {
  return versionForBuild(build);
}

const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => String(x).trim()).slice(0, 30) : [];

/** version.json ko check karke saaf manifest. Galat / dusri jagah ka APK => null. */
export function parseManifest(data: any): UpdateManifest | null {
  const code = Number(data?.versionCode);
  const url = typeof data?.apkUrl === 'string' ? data.apkUrl : '';
  if (!Number.isInteger(code) || code <= 0 || !url.startsWith(APK_URL_PREFIX) || !url.endsWith('.apk')) return null;
  const history: ReleaseNotes[] = (Array.isArray(data?.history) ? data.history : [])
    .map((h: any) => ({
      versionCode: Number(h?.versionCode),
      versionName: String(h?.versionName || ''),
      date: typeof h?.date === 'string' ? h.date : undefined,
      notes: strList(h?.notes),
    }))
    .filter((h: ReleaseNotes) => Number.isInteger(h.versionCode) && h.versionCode > 0);
  return {
    versionCode: code,
    versionName: String(data?.versionName || code),
    commit: String(data?.commit || ''),
    date: typeof data?.date === 'string' ? data.date : undefined,
    apkUrl: url,
    sha256: typeof data?.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(data.sha256) ? data.sha256.toLowerCase() : undefined,
    notes: strList(data?.notes),
    history,
  };
}

export function isNewer(latest: UpdateManifest | null, installedCode: number): boolean {
  return !!latest && latest.versionCode > installedCode;
}

/**
 * User ne jitne versions chhode hain un sab ka "kya naya hai" (naya pehle).
 * History me na ho to latest ke notes.
 */
export function whatsNewSince(m: UpdateManifest, installedCode: number): ReleaseNotes[] {
  const missed = m.history
    .filter((h) => h.versionCode > installedCode && h.versionCode <= m.versionCode && h.notes.length)
    .sort((a, b) => b.versionCode - a.versionCode)
    .slice(0, 15);
  if (missed.length) return missed;
  return [{ versionCode: m.versionCode, versionName: m.versionName, date: m.date, notes: m.notes.length ? m.notes : ['Bug fixes aur improvements'] }];
}

async function fetchJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  const res = await fetch(url, { headers, cache: 'no-store' });
  if (!res.ok) throw new Error(`Update check ${res.status}`);
  return res.json();
}

let manifestEtag = '';
let manifestCache: UpdateManifest | null = null;

/** Pehle GitHub API (ETag ke sath turant fresh), na chale to raw file. */
export async function fetchManifest(): Promise<UpdateManifest | null> {
  try {
    const headers: Record<string, string> = { Accept: 'application/vnd.github.raw+json' };
    if (manifestEtag) headers['If-None-Match'] = manifestEtag;
    const res = await fetch(MANIFEST_API, { headers, cache: 'no-store' });
    if (res.status === 304 && manifestCache) return manifestCache;
    if (res.ok) {
      const parsed = parseManifest(await res.json());
      if (parsed) {
        manifestEtag = res.headers.get('ETag') || '';
        manifestCache = parsed;
        return parsed;
      }
    }
  } catch { /* neeche raw */ }
  return parseManifest(await fetchJson(`${MANIFEST_RAW}?t=${Date.now()}`));
}

/**
 * Purana tarika (sirf jab updates repo na mile): main repo ke latest successful
 * build se. Main repo private ho to ye nahi chalta, isliye sirf backup hai.
 * apkUrl khaali => native plugin purane "latest" release se APK leta hai.
 */
export function parseLegacyRun(data: any): UpdateManifest | null {
  const run = data?.workflow_runs?.[0];
  if (!run || typeof run.run_number !== 'number' || run.conclusion !== 'success') return null;
  const v = versionForRun(run.run_number);
  const headline = String(run.head_commit?.message || '').split('\n')[0].trim();
  const notes = headline && !/^Merge (pull request|branch)/i.test(headline) ? [headline] : [];
  return { ...v, commit: String(run.head_sha || ''), date: run.updated_at, apkUrl: '', notes, history: [] };
}

export async function fetchUpdate(): Promise<UpdateManifest | null> {
  try {
    const m = await fetchManifest();
    if (m) return m;
  } catch { /* neeche backup */ }
  try {
    return parseLegacyRun(await fetchJson(
      'https://api.github.com/repos/akashkhaan/Ar-pixelgram/actions/workflows/android-apk.yml/runs?branch=main&status=success&per_page=1',
      { Accept: 'application/vnd.github+json' },
    ));
  } catch {
    return null;
  }
}
