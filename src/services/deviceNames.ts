const GENERIC_NAME = /^(?:(?:Android|iOS|iPadOS|Windows|macOS|ChromeOS|Linux|Unknown)\b.*\b(?:Phone|Tablet|Laptop|PC)|(?:Chrome|Edge|Firefox|Safari|Browser) on .+|K|wv|Mobile device|Computer)$/i;

export function describeDevice(ua: string, platform?: string | null, savedName?: string | null) {
  const isApp = platform === 'app';
  let os = 'Unknown';
  let kind: 'phone' | 'tablet' | 'laptop' | 'pc' = 'pc';
  let model = '';
  const android = ua.match(/Android\s([\d.]+);\s*([^;)]+)/i);
  if (android) {
    os = `Android ${android[1]}`;
    model = android[2].replace(/Build\/.*/i, '').trim();
    if (/^(K|wv)$/i.test(model)) model = '';
    kind = /Mobile/i.test(ua) ? 'phone' : 'tablet';
  } else if (/iPhone/i.test(ua)) { os = 'iOS'; model = 'iPhone'; kind = 'phone'; }
  else if (/iPad/i.test(ua)) { os = 'iPadOS'; model = 'iPad'; kind = 'tablet'; }
  else if (/Windows/i.test(ua)) { os = 'Windows'; kind = 'pc'; }
  else if (/Macintosh|Mac OS/i.test(ua)) { os = 'macOS'; kind = 'laptop'; }
  else if (/CrOS/i.test(ua)) { os = 'ChromeOS'; kind = 'laptop'; }
  else if (/Linux/i.test(ua)) { os = 'Linux'; kind = 'pc'; }

  const browser = /EdgA?\//i.test(ua) ? 'Microsoft Edge'
    : /OPR\/|Opera/i.test(ua) ? 'Opera'
    : /SamsungBrowser/i.test(ua) ? 'Samsung Internet'
    : /UCBrowser/i.test(ua) ? 'UC Browser'
    : /Firefox|FxiOS/i.test(ua) ? 'Firefox'
    : /CriOS|Chrome/i.test(ua) ? 'Chrome'
    : /Safari/i.test(ua) ? 'Safari' : 'Browser';

  // Chrome jaise browser UA me model chhupa dete hain ("K") — tab register ke waqt
  // bheja hua asli model (device_name) use karo.
  if (!model && (/Android/i.test(ua) || (!ua && !!savedName && !!brandFromModel(savedName))) && savedName && !GENERIC_NAME.test(savedName)) {
    model = savedName.trim();
    if (!ua) { kind = 'phone'; os = 'Android'; }
  }
  const kindLabel = kind === 'phone' ? 'Phone' : kind === 'tablet' ? 'Tablet' : kind === 'laptop' ? 'Laptop' : 'PC';
  const title = model ? model : `${os} ${kindLabel}`;
  const via = isApp ? 'Pixelgram App' : browser;
  return { title, os, kind, kindLabel, via, isApp, model };
}

/** Asli model code: UA se, warna Chrome ke hidden "model" field se. */
export async function getDeviceModel(): Promise<string> {
  const ua = navigator.userAgent;
  const m = ua.match(/Android\s[\d.]+;\s*([^;)]+)/i);
  const fromUa = m ? m[1].replace(/Build\/.*/i, '').trim() : '';
  if (fromUa && !/^(K|wv)$/i.test(fromUa)) return fromUa;
  try {
    const hv = await (navigator as any).userAgentData?.getHighEntropyValues?.(['model']);
    if (hv?.model) return String(hv.model).trim();
  } catch { /* ignore */ }
  return '';
}

// Agar kisi model ka naam list me na mile tab bhi company ka naam dikhe.
const BRAND_PREFIXES: [RegExp, string][] = [
  [/^CPH|^PH[A-Z]\d|^OPPO/i, 'OPPO'], [/^RMX|^realme/i, 'realme'], [/^V2\d{3}|^vivo|^I2\d{3}/i, 'vivo'],
  [/^SM-|^GT-|^Galaxy/i, 'Samsung'], [/^(M|2\d)\d{3,}[A-Z]|^Redmi|^POCO|^Mi\s|^Xiaomi/i, 'Xiaomi'],
  [/^(IN|LE|KB|NE|PJ|CPH25|AC)\d{4}|^ONEPLUS/i, 'OnePlus'], [/^moto|^XT\d/i, 'Motorola'], [/^Pixel/i, 'Google'],
  [/^Infinix|^X6\d{2}/i, 'Infinix'], [/^TECNO|^[A-Z]{2}\d[a-z]?$/i, 'TECNO'], [/^Nokia|^TA-\d/i, 'Nokia'],
  [/^A0\d{2}$|^Nothing/i, 'Nothing'], [/^LAVA|^LXX/i, 'Lava'], [/^itel/i, 'itel'],
  [/^(ANY|CMA|ELN|LGE|RBN|VNE|ALI|CRT|RMO)-/i, 'HONOR'],
];
export function brandFromModel(model: string): string {
  const hit = BRAND_PREFIXES.find(([re]) => re.test(model));
  return hit ? hit[1] : '';
}

const NAME_CACHE = 'arpg_phone_names_v1';

/** Model code -> "OPPO A3x 5G". Google ki live list (server) se, sab phones ke liye. */
export async function resolvePhoneNames(models: string[]): Promise<Record<string, string>> {
  let cache: Record<string, string> = {};
  try { cache = JSON.parse(localStorage.getItem(NAME_CACHE) || '{}'); } catch { /* ignore */ }
  const need = [...new Set(models.filter(m => m && !cache[m]))];
  const base = (import.meta.env.VITE_MUSIC_API_URL || 'https://ar-pixelgram-music-api.onrender.com').replace(/\/+$/, '');
  if (need.length) {
    // Server accepts 50 models per request; cover every row, not just the first 50.
    for (let offset = 0; offset < need.length; offset += 50) {
      try {
        const batch = need.slice(offset, offset + 50);
        const res = await fetch(`${base}/api/device-name?models=${encodeURIComponent(batch.join(','))}`, { signal: AbortSignal.timeout(45_000) });
        if (!res.ok) continue;
        const { names } = await res.json();
        if (names && typeof names === 'object') {
          cache = { ...cache, ...names };
          try { localStorage.setItem(NAME_CACHE, JSON.stringify(cache)); } catch { /* storage unavailable */ }
        }
      } catch { /* server so raha ho to brand fallback */ }
    }
  }
  const out: Record<string, string> = {};
  for (const m of models) {
    if (!m) continue;
    const brand = brandFromModel(m);
    out[m] = cache[m] || (brand && !m.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${m}` : m);
  }
  return out;
}

/** Same phone title and model detail on all device screens. */
export function displayDevice(ua: string | null | undefined, savedName: string | null | undefined, names: Record<string, string> = {}) {
  const d = describeDevice(ua || '', /;\s*wv\)/i.test(ua || '') ? 'app' : 'web', savedName);
  const brand = brandFromModel(d.model);
  const fallback = brand && !d.model.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${d.model}` : d.title;
  return { ...d, title: names[d.model] || (d.model ? fallback : savedName && !GENERIC_NAME.test(savedName) ? savedName : d.title) };
}
