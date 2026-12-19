import { createServer } from 'node:http';
import { createDecipheriv } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { handleB2Route, getB2Config, presignB2Url, isValidObjectKey } from './b2Storage.mjs';

const DEFAULT_FRONTEND_ORIGIN = 'https://pixelgram.cv';
// Share link hamesha isi domain par khulta aur dikhta hai, purane onrender par nahi.
const DEFAULT_SITE_ORIGIN = 'https://pixelgram.cv';
const SAAVN_SEARCH_URL = 'https://www.jiosaavn.com/api.php';
const DES_KEY = Buffer.from('38346581', 'utf8');

function decodeHtml(value = '') {
  return String(value)
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .trim();
}

function decryptSaavnMediaUrl(encryptedUrl) {
  if (!encryptedUrl) return '';
  try {
    // Triple DES with the same 8-byte key repeated three times is equivalent to DES.
    const tripleKey = Buffer.concat([DES_KEY, DES_KEY, DES_KEY]);
    const decipher = createDecipheriv('des-ede3-ecb', tripleKey, null);
    decipher.setAutoPadding(true);
    const url = Buffer.concat([
      decipher.update(Buffer.from(encryptedUrl, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    return url.startsWith('http') ? url.replace('_96.', '_320.') : '';
  } catch {
    return '';
  }
}

function extractArtwork(image) {
  if (Array.isArray(image)) {
    const chosen = image.find((item) => item.quality === '500x500') || image.at(-1);
    return chosen?.link || '';
  }
  return typeof image === 'string' ? image : '';
}

function extractAudioUrl(item) {
  if (item.encrypted_media_url) {
    return decryptSaavnMediaUrl(item.encrypted_media_url);
  }

  const downloadUrls = item.downloadUrl || item.url;
  if (Array.isArray(downloadUrls)) {
    const chosen =
      downloadUrls.find((entry) => entry.quality === '320kbps') ||
      downloadUrls.find((entry) => entry.quality === '160kbps') ||
      downloadUrls.find((entry) => entry.quality === '96kbps') ||
      downloadUrls.at(-1);
    return chosen?.link || '';
  }
  return typeof downloadUrls === 'string' ? downloadUrls : '';
}

export function mapSaavnResults(items) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  const tracks = [];

  for (const item of items) {
    if (!item) continue;
    const previewUrl = extractAudioUrl(item);
    if (!previewUrl) continue;

    const id = `saavn_${item.id || item.song || item.name}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const durationSeconds = Number.parseInt(item.duration, 10);
    tracks.push({
      id,
      title: decodeHtml(item.song || item.name || item.title || 'Untitled Track'),
      artist: decodeHtml(
        item.primary_artists || item.primaryArtists || item.artists || item.singers || 'Unknown Artist',
      ),
      album: decodeHtml(item.album?.name || item.album || ''),
      artwork: extractArtwork(item.image),
      previewUrl,
      durationMs: Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds * 1000 : 180_000,
      isFullSong: true,
    });
  }

  return tracks;
}

function sendJson(response, status, payload) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(payload));
}

function getAllowedOrigins() {
  return new Set([
    process.env.FRONTEND_ORIGIN || DEFAULT_FRONTEND_ORIGIN,
    DEFAULT_SITE_ORIGIN,
    'https://www.pixelgram.cv',
    'https://ar-pixelgram.onrender.com',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);
}

// ---------- Link previews (WhatsApp / Facebook / Telegram photo card) ----------
// Static website crawler ko photo nahi de sakti, isliye share link yahan aata hai:
// crawler ko og:image wala HTML milta hai, aur insaan turant app par pahunch jata hai.
const DEFAULT_SUPABASE_URL = 'https://ojctcqahhkdehtgffzvx.supabase.co';
// Public (anon) key — yahi key website ke andar bhi hoti hai.
const DEFAULT_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9qY3RjcWFoaGtkZWh0Z2ZmenZ4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQzODE0MjksImV4cCI6MjEwOTk1NzQyOX0.xsne2kKDrJzYqop_x6miW1AGKztlHMTt_aeSrycNvRY';
const SHARE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHARE_TYPES = new Set(['video', 'post', 'reel', 'profile', 'group']);
const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clip(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function isImageUrl(url) {
  if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
  return !/\.(mp4|mov|webm|m4v|3gp|mkv)(\?|$)/i.test(url);
}

// wsrv.nl Supabase ke b2-media function tak nahi pahunch pata (522), isliye share preview me
// B2 photo ka seedha signed link (7 din) dete hain — WhatsApp/Telegram ko photo dikh jaati hai.
export function directImageSource(url, env = process.env) {
  const m = String(url || '').match(/\/functions\/v1\/b2-media\/([^?#]+)/);
  if (!m) return url;
  let key;
  try { key = decodeURIComponent(m[1]); } catch { return url; }
  const config = getB2Config(env);
  if (!config || !isValidObjectKey(key)) return url;
  try { return presignB2Url(config, 'GET', key, 7 * 24 * 60 * 60); } catch { return url; }
}

// Free image converter (wsrv.nl): koi bhi photo -> 400x400 JPG (~30KB), jo WhatsApp turant dikhata hai.
export function whatsappSafeImage(url) {
  return `https://wsrv.nl/?url=${encodeURIComponent(directImageSource(url))}&w=400&h=400&fit=cover&output=jpg&q=82`;
}

// Telegram / Instagram ke liye: photo seedha 200 JPG (bina redirect, bina expire hone wale link), sahi size me.
export function previewImage(url, w, h) {
  return `https://wsrv.nl/?url=${encodeURIComponent(directImageSource(url))}&w=${w}&h=${h}&fit=cover&output=jpg&q=80`;
}

export function appPathForShare(type, id) {
  if (type === 'video') return `/videos/${id}`;
  if (type === 'post') return `/post/${id}`;
  if (type === 'reel') return `/reels?r=${id}`;
  if (type === 'group') return `/group/join/${encodeURIComponent(id)}`;
  return `/profile/${id}`;
}

async function fetchRow(fetchImpl, table, filter) {
  const base = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const key = process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
  const url = `${base}/rest/v1/${table}?${filter}&limit=1`;
  try {
    const res = await fetchImpl(url, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}

async function getProfile(fetchImpl, userId) {
  if (!userId) return null;
  return fetchRow(fetchImpl, 'profiles', `user_id=eq.${userId}&select=user_id,username,full_name,avatar_url,bio`);
}

export async function buildSharePreview(fetchImpl, type, id, frontendOrigin) {
  const fallbackImage = `${frontendOrigin}/icon-512.png`;
  const preview = {
    title: 'Pixelgram',
    description: 'Pixelgram - Short videos, reels, calls, and chats',
    image: fallbackImage,
    ogType: 'website',
  };
  const by = (profile) => (profile?.username ? `@${profile.username}` : profile?.full_name || 'Pixelgram user');

  if (type === 'video') {
    const row = await fetchRow(fetchImpl, 'videos', `id=eq.${id}&select=id,user_id,title,description,thumbnail_url`);
    const profile = await getProfile(fetchImpl, row?.user_id);
    if (row) {
      preview.title = clip(row.title || 'Video on Pixelgram', 90);
      preview.description = clip(row.description || `Video by ${by(profile)} on Pixelgram`, 180);
      const src = isImageUrl(row.thumbnail_url) ? row.thumbnail_url : (isImageUrl(profile?.avatar_url) ? profile.avatar_url : null);
      if (src) Object.assign(preview, { image: previewImage(src, 960, 540), imageWidth: 960, imageHeight: 540 });
      preview.ogType = 'video.other';
    }
  } else if (type === 'post') {
    const row = await fetchRow(fetchImpl, 'posts', `id=eq.${id}&select=id,user_id,image_url,caption`);
    const profile = await getProfile(fetchImpl, row?.user_id);
    if (row) {
      preview.title = `Post by ${by(profile)} on Pixelgram`;
      preview.description = clip(String(row.caption || '').replace(/<!--pixelgram_music:[\s\S]*?-->/g, '') || 'Pixelgram par ye post dekho', 180);
      const src = isImageUrl(row.image_url) ? row.image_url : (isImageUrl(profile?.avatar_url) ? profile.avatar_url : null);
      if (src) Object.assign(preview, { image: previewImage(src, 800, 800), imageWidth: 800, imageHeight: 800 });
      preview.ogType = 'article';
    }
  } else if (type === 'reel') {
    const row = await fetchRow(fetchImpl, 'reels', `id=eq.${id}&select=id,user_id,thumbnail_url,caption`);
    const profile = await getProfile(fetchImpl, row?.user_id);
    if (row) {
      preview.title = `Reel by ${by(profile)} on Pixelgram`;
      preview.description = clip(String(row.caption || '').replace(/<!--pixelgram_music:[\s\S]*?-->/g, '') || 'Pixelgram par ye reel dekho', 180);
      const src = isImageUrl(row.thumbnail_url) ? row.thumbnail_url : (isImageUrl(profile?.avatar_url) ? profile.avatar_url : null);
      if (src) Object.assign(preview, { image: previewImage(src, 800, 800), imageWidth: 800, imageHeight: 800 });
      preview.ogType = 'video.other';
    }
  } else if (type === 'group') {
    preview.title = 'Join my group on Pixelgram';
    preview.description = 'Tap to join this group chat on Pixelgram';
    const base = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
    const key = process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
    try {
      const res = await fetchImpl(`${base}/rest/v1/rpc/preview_group_by_invite`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ p_token: id }),
        signal: AbortSignal.timeout(4_000),
      });
      const rows = res.ok ? await res.json() : null;
      const g = Array.isArray(rows) ? rows[0] : rows;
      if (g && g.name) {
        preview.title = clip(`Join "${g.name}" on Pixelgram`, 90);
        const count = Number(g.member_count) || 0;
        preview.description = clip(g.description || `${count ? `${count} members · ` : ''}Tap to join this group`, 180);
        if (isImageUrl(g.avatar_url)) Object.assign(preview, { image: whatsappSafeImage(g.avatar_url), imageWidth: 400, imageHeight: 400 });
      }
    } catch {
      /* generic preview */
    }
  } else if (type === 'profile') {
    const profile = await getProfile(fetchImpl, id);
    if (profile) {
      const name = profile.full_name || profile.username || 'Pixelgram user';
      preview.title = profile.username ? `${name} (@${profile.username}) • Pixelgram` : `${name} • Pixelgram`;
      preview.description = clip(profile.bio || `${name} ki Pixelgram profile dekho`, 180);
      // WhatsApp .webp aur badi (1MB+) photo nahi dikhata, isliye DP ko chhoti JPG bana ke dete hain
      if (isImageUrl(profile.avatar_url)) Object.assign(preview, { image: whatsappSafeImage(profile.avatar_url), imageWidth: 400, imageHeight: 400 });
      preview.ogType = 'profile';
    }
  }
  return preview;
}

export function renderShareHtml(preview, targetUrl, shareUrl) {
  const t = escapeHtml(preview.title);
  const d = escapeHtml(preview.description);
  const img = escapeHtml(preview.image);
  const target = escapeHtml(targetUrl);
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t}</title>
<meta name="description" content="${d}">
<meta property="og:site_name" content="Pixelgram">
<meta property="og:type" content="${escapeHtml(preview.ogType)}">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:image" content="${img}">
<meta property="og:image:secure_url" content="${img}">
<meta property="og:image:type" content="image/${/\.png(\?|$)/i.test(preview.image) ? 'png' : 'jpeg'}">
${preview.imageWidth ? `<meta property="og:image:width" content="${preview.imageWidth}">
<meta property="og:image:height" content="${preview.imageHeight}">
` : ''}<meta property="og:image:alt" content="${t}">
<meta property="og:url" content="${escapeHtml(shareUrl)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${img}">
<link rel="canonical" href="${target}">
<meta http-equiv="refresh" content="0;url=${target}">
</head><body style="background:#0B0B0F;color:#fff;font-family:sans-serif;text-align:center;padding:40px">
<p>Opening Pixelgram…</p><p><a style="color:#e1306c" href="${target}">Tap here if it doesn't open</a></p>
<script>location.replace(${JSON.stringify(targetUrl).replace(/</g, '\\u003c')});</script>
</body></html>`;
}

async function handleShareRoute(fetchImpl, request, response, requestUrl) {
  const match = requestUrl.pathname.match(/^\/s\/([a-z]+)\/([^/]+)\/?$/i);
  if (!match) return false;
  const type = match[1].toLowerCase();
  const id = decodeURIComponent(match[2]);
  const idOk = type === 'group' ? INVITE_TOKEN_PATTERN.test(id) : SHARE_ID_PATTERN.test(id);
  if (!SHARE_TYPES.has(type) || !idOk) {
    response.statusCode = 404;
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.end('Not found');
    return true;
  }
  const frontendOrigin = (process.env.SITE_ORIGIN || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '');
  const targetUrl = `${frontendOrigin}${appPathForShare(type, id)}`;
  const shareUrl = `${frontendOrigin}${requestUrl.pathname}`;
  const preview = await buildSharePreview(fetchImpl, type, id, frontendOrigin);
  const html = renderShareHtml(preview, targetUrl, shareUrl);
  response.statusCode = 200;
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'public, max-age=300');
  response.end(request.method === 'HEAD' ? undefined : html);
  return true;
}


// ---------- Phone ka asli naam (OPPO A3x 5G, vivo V29 ...) ----------
// Google Play ki live "supported devices" list (har Play-certified Android phone,
// naye phone bhi) server roz ek baar download karta hai — koi fixed limit nahi.
export const SUPPORTED_DEVICES_URL = 'https://storage.googleapis.com/play_public/supported_devices.csv';
const DEVICE_LIST_TTL_MS = 24 * 60 * 60 * 1000;
const BRAND_FIX = { oppo: 'OPPO', vivo: 'vivo', iqoo: 'iQOO', oneplus: 'OnePlus', xiaomi: 'Xiaomi', redmi: 'Redmi', poco: 'POCO', realme: 'realme', samsung: 'Samsung', motorola: 'Motorola', nokia: 'Nokia', infinix: 'Infinix', tecno: 'TECNO', itel: 'itel', lava: 'Lava', google: 'Google', honor: 'HONOR', huawei: 'HUAWEI', nothing: 'Nothing' };

function parseCsvLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

export function buildDeviceNameMap(csvText) {
  const map = new Map();
  for (const raw of csvText.split(/\r?\n/).slice(1)) {
    if (!raw) continue;
    const [brandRaw = '', nameRaw = '', , modelRaw = ''] = parseCsvLine(raw);
    const model = modelRaw.trim().toUpperCase();
    const name = nameRaw.trim();
    if (!model) continue;
    const brand = BRAND_FIX[brandRaw.trim().toLowerCase()] || brandRaw.trim();
    const isReal = name && name.toUpperCase() !== model;
    const full = !name ? brand : name.toLowerCase().startsWith(brand.toLowerCase()) ? name : `${brand} ${name}`;
    const prev = map.get(model);
    // pehla asli marketing naam rakho (model code jaisa naam sirf fallback)
    if (!prev || (!prev.real && isReal)) map.set(model, { name: full, real: isReal });
  }
  return map;
}

function decodeDeviceCsv(buf) {
  const b = Buffer.from(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString('utf16le');
  if (b[1] === 0x00) return b.toString('utf16le');
  return b.toString('utf8');
}

function createDeviceNameResolver(fetchImpl) {
  let map = null; let loadedAt = 0; let loading = null;
  async function load() {
    const res = await fetchImpl(SUPPORTED_DEVICES_URL, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`device list ${res.status}`);
    map = buildDeviceNameMap(decodeDeviceCsv(await res.arrayBuffer()));
    loadedAt = Date.now();
  }
  async function ensure() {
    if (map && Date.now() - loadedAt < DEVICE_LIST_TTL_MS) return map;
    if (!loading) loading = load().catch((e) => { if (!map) throw e; }).finally(() => { loading = null; });
    if (map) return map; // purani list se jawab do, naya background me aa raha hai
    await loading;
    return map;
  }
  return async (models) => {
    const m = await ensure();
    const out = {};
    for (const model of models) { const hit = m.get(model.toUpperCase()); if (hit) out[model] = hit.name; }
    return out;
  };
}


// Pixelgram AI: Gemini se asli jawab. Key sirf server par (GEMINI_API_KEY), app me kabhi nahi.
// Thinking band/minimal rakho. Primary 2.5 sec se deri kare to backup model race karega.
const AI_MODELS = [
  { name: 'gemini-3.1-flash-lite', thinkingConfig: { thinkingBudget: 0 } },
  { name: 'gemini-3.5-flash-lite', thinkingConfig: { thinkingLevel: 'minimal' } },
];
export const AI_BACKUP_DELAY_MS = 2500;
const AI_SYSTEM = 'Tum "Pixelgram AI" ho, Pixelgram app ke andar ka dost jaisa voice assistant (Siri/Gemini ki tarah). ' +
  'User jis bhasha me bole (Hindi, Hinglish ya English) usi me jawab do. Har tarah ke sawaal ka sahi, seedha jawab do, ' +
  'baat-cheet natural rakho. Jawab bol kar sunaya jayega, isliye 1-3 chhote vakya, bina markdown, list ya emoji ke. ' +
  'User ki baat phone ke mic se text me badli jaati hai, isliye kuch shabd galat sunai de sakte hain (jaise "create" ki jagah "credit"). ' +
  'ChatGPT voice ki tarah samjho ki user asal me kya keh raha hai aur pichli baat-cheet ka context yaad rakho. ' +
  'Wahi jawab do jo poochha gaya hai; topic mat badlo, ulti ya bekaar baat mat karo. Agar sach me samajh na aaye to ek chhota sawaal poochh lo. ' +
  'Photo banana, gallery kholna aur photo download karna app khud karta hai — iske liye user se upload mat maango.';

function readBody(request, limit = 20_000) {
  return new Promise((ok, fail) => {
    let size = 0; const chunks = [];
    request.on('data', (c) => { size += c.length; if (size > limit) { fail(new Error('too big')); request.destroy(); } else chunks.push(c); });
    request.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    request.on('error', fail);
  });
}

async function requestGemini(fetchImpl, key, contents, model) {
  try {
    const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model.name}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: AI_SYSTEM }] },
        contents,
        generationConfig: { maxOutputTokens: 300, temperature: 0.7, thinkingConfig: model.thinkingConfig },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return null;
    const data = await r.json();
    return (data?.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('').trim() || null;
  } catch {
    return null;
  }
}

export async function askGemini(fetchImpl, messages) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { status: 503, error: 'GEMINI_API_KEY missing' };
  const contents = messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  let backupStarted = false;
  let resolveBackup;
  const backup = new Promise((resolve) => { resolveBackup = resolve; });
  const startBackup = () => {
    if (backupStarted) return;
    backupStarted = true;
    resolveBackup(requestGemini(fetchImpl, key, contents, AI_MODELS[1]));
  };
  const timer = setTimeout(startBackup, AI_BACKUP_DELAY_MS);
  const primary = requestGemini(fetchImpl, key, contents, AI_MODELS[0]);
  void primary.then((text) => {
    if (text) clearTimeout(timer);
    else startBackup(); // model busy/limit ho to 2.5 sec bhi intezaar nahi
  });
  const requireText = async (promise) => {
    const text = await promise;
    if (!text) throw new Error('No AI answer');
    return text;
  };
  try {
    const text = await Promise.any([requireText(primary), requireText(backup)]);
    clearTimeout(timer);
    return { status: 200, text };
  } catch {
    clearTimeout(timer);
    return { status: 502, error: 'AI busy' };
  }
}

// Pixelgram AI voice: user ki asli awaaz (WAV) Gemini sunta hai — ChatGPT voice jaisa.
// Phone ka offline engine Hindi galat sunta tha, isliye ab samajhna Gemini karta hai.
const VOICE_MODELS = [AI_MODELS[0], { name: 'gemini-2.5-flash', thinkingConfig: { thinkingBudget: 0 } }];
const VOICE_TASK = 'Is message me user ki awaaz (audio) hai. Pehle dhyan se suno ki user ne asal me kya kaha aur use "heard" me ' +
  'bilkul waise hi likho jaise bola (Hinglish roman ya Hindi). Phir "reply" me usi baat ka seedha, sahi jawab do. ' +
  'Agar audio me koi saaf baat nahi hai (sirf shor/chuppi) to heard aur reply dono khaali "" do.';

export async function askGeminiVoice(fetchImpl, audio, history, hint) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { status: 503, error: 'GEMINI_API_KEY missing' };
  const m = /^data:(audio\/(?:wav|x-wav|webm|ogg|mpeg|mp4|aac));base64,([A-Za-z0-9+/=]+)$/.exec(String(audio || ''));
  if (!m) return { status: 400, error: 'Bad audio' };
  const contents = history.map((x) => ({ role: x.role === 'assistant' ? 'model' : 'user', parts: [{ text: x.content }] }));
  const extra = hint ? ` (Phone ke offline engine ne kuch aisa suna, ho sakta hai galat ho: "${String(hint).slice(0, 300)}")` : '';
  contents.push({ role: 'user', parts: [{ inlineData: { mimeType: m[1] === 'audio/x-wav' ? 'audio/wav' : m[1], data: m[2] } }, { text: VOICE_TASK + extra }] });
  for (const model of VOICE_MODELS) {
    try {
      const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model.name}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: AI_SYSTEM }] },
          contents,
          generationConfig: {
            maxOutputTokens: 400, temperature: 0.5, thinkingConfig: model.thinkingConfig,
            responseMimeType: 'application/json',
            responseSchema: { type: 'OBJECT', properties: { heard: { type: 'STRING' }, reply: { type: 'STRING' } }, required: ['heard', 'reply'] },
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) continue;
      const data = await r.json();
      const raw = (data?.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('').trim();
      const j = JSON.parse(raw);
      return { status: 200, heard: String(j.heard || '').trim(), reply: String(j.reply || '').trim() };
    } catch { /* agla model */ }
  }
  return { status: 502, error: 'AI busy' };
}

// Pixelgram AI: Gemini se photo banana (APK ke liye). Wahi GEMINI_API_KEY.
// gemini-2.5-flash-image Oct 2026 me band ho gaya; ab Nano Banana 2 family.
const IMAGE_MODELS = (process.env.GEMINI_IMAGE_MODELS || 'gemini-3.1-flash-image,gemini-3.1-flash-lite-image,gemini-3-pro-image')
  .split(',').map((m) => m.trim()).filter(Boolean);
let lastImageError = '';
async function noteImageError(r, model) {
  let msg = '';
  try { msg = (await r.json())?.error?.message || ''; } catch { /* body nahi */ }
  lastImageError = `${model} ${r.status}: ${String(msg).slice(0, 240)}`;
  console.warn('[ai-image]', lastImageError);
}
export const MAX_AI_IMAGES = 10;

async function requestGeminiImage(fetchImpl, key, prompt, model) {
  try {
    const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) { await noteImageError(r, model); return null; }
    const data = await r.json();
    const part = (data?.candidates?.[0]?.content?.parts || []).find((p) => p?.inlineData?.data);
    return part ? `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}` : null;
  } catch {
    return null;
  }
}

export async function generateGeminiImages(fetchImpl, subject, count) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { status: 503, error: 'GEMINI_API_KEY missing' };
  const n = Math.min(Math.max(Number(count) || 1, 1), MAX_AI_IMAGES);
  const one = async (i) => {
    const prompt = `Generate a realistic, high quality photo of: ${subject}. Tasteful, fully clothed, adult, safe for work, portrait 4:5. Variation ${i + 1} — different pose, look and background.`;
    for (const model of IMAGE_MODELS) {
      const img = await requestGeminiImage(fetchImpl, key, prompt, model);
      if (img) return img;
    }
    return null;
  };
  const images = (await Promise.all(Array.from({ length: n }, (_, i) => one(i)))).filter(Boolean);
  return images.length ? { status: 200, images } : { status: 502, error: 'AI image busy', detail: lastImageError };
}

// Pixelgram AI: user ki apni photo edit (Gemini image). Chehra/pehchaan wahi rehti hai, kapde/safety bani rehti hai.
export async function editGeminiPhoto(fetchImpl, image, instruction) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { status: 503, error: 'GEMINI_API_KEY missing' };
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(image || ''));
  if (!m) return { status: 400, error: 'Bad image' };
  const prompt = `Edit this photo. User request (Hindi/Hinglish/English): "${String(instruction || '').slice(0, 300)}". ` +
    'If the request is vague, make a professional edit: better lighting, rich color grading, sharper details, natural skin retouch and a soft glow. ' +
    "Keep the same person, face, identity, pose and body shape. Keep it tasteful, fully clothed and safe for work; never make anyone nude or sexualised. Return only the edited image.";
  for (const model of IMAGE_MODELS) {
    try {
      const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ inlineData: { mimeType: m[1], data: m[2] } }, { text: prompt }] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
        }),
        signal: AbortSignal.timeout(75_000),
      });
      if (!r.ok) { await noteImageError(r, model); continue; }
      const data = await r.json();
      const part = (data?.candidates?.[0]?.content?.parts || []).find((p) => p?.inlineData?.data);
      if (part) return { status: 200, image: `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}` };
      lastImageError = `${model}: no image (${data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || 'empty'})`;
    } catch { /* agla model */ }
  }
  return { status: 502, error: 'AI edit busy', detail: lastImageError };
}

export function createMusicApiServer(fetchImpl = globalThis.fetch) {
  const resolveDeviceNames = createDeviceNameResolver(fetchImpl);
  return createServer(async (request, response) => {
    const requestUrl = new URL(request.url || '/', 'http://localhost');

    if ((request.method === 'GET' || request.method === 'HEAD') && requestUrl.pathname.startsWith('/s/')) {
      if (await handleShareRoute(fetchImpl, request, response, requestUrl)) return;
    }
    if (requestUrl.pathname.startsWith('/api/b2/')) {
      // Backblaze B2 private bucket: upload aur play ke liye signed URL (website + APK dono).
      await handleB2Route(fetchImpl, request, response, requestUrl, {
        sendJson,
        readBody,
        supabaseUrl: (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, ''),
        anonKey: process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY,
      });
      return;
    }
    if (requestUrl.pathname === '/api/ai-chat') {
      // Website aur APK dono se chalna chahiye.
      response.setHeader('Access-Control-Allow-Origin', '*');
      response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (request.method === 'OPTIONS') { response.statusCode = 204; response.end(); return; }
      if (request.method !== 'POST') { sendJson(response, 405, { error: 'Method not allowed' }); return; }
      let messages;
      try {
        const body = JSON.parse(await readBody(request));
        messages = (Array.isArray(body?.messages) ? body.messages : [])
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
          .slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
      } catch { sendJson(response, 400, { error: 'Bad request' }); return; }
      if (!messages.length || messages[messages.length - 1].role !== 'user') { sendJson(response, 400, { error: 'No question' }); return; }
      const out = await askGemini(fetchImpl, messages);
      sendJson(response, out.status, out.text ? { text: out.text } : { error: out.error });
      return;
    }
    if (requestUrl.pathname === '/api/ai-voice') {
      response.setHeader('Access-Control-Allow-Origin', '*');
      response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (request.method === 'OPTIONS') { response.statusCode = 204; response.end(); return; }
      if (request.method !== 'POST') { sendJson(response, 405, { error: 'Method not allowed' }); return; }
      let audio; let history; let hint;
      try {
        const body = JSON.parse(await readBody(request, 2_500_000));
        audio = body?.audio; hint = typeof body?.hint === 'string' ? body.hint : '';
        history = (Array.isArray(body?.messages) ? body.messages : [])
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
          .slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
      } catch { sendJson(response, 400, { error: 'Bad request' }); return; }
      const out = await askGeminiVoice(fetchImpl, audio, history, hint);
      sendJson(response, out.status, out.status === 200 ? { heard: out.heard, reply: out.reply } : { error: out.error });
      return;
    }
    if (requestUrl.pathname === '/api/ai-image') {
      response.setHeader('Access-Control-Allow-Origin', '*');
      response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (request.method === 'OPTIONS') { response.statusCode = 204; response.end(); return; }
      if (request.method !== 'POST') { sendJson(response, 405, { error: 'Method not allowed' }); return; }
      let subject; let count;
      try {
        const body = JSON.parse(await readBody(request));
        subject = String(body?.subject || '').trim().slice(0, 300);
        count = body?.count;
      } catch { sendJson(response, 400, { error: 'Bad request' }); return; }
      if (!subject) { sendJson(response, 400, { error: 'No subject' }); return; }
      const out = await generateGeminiImages(fetchImpl, subject, count);
      sendJson(response, out.status, out.images ? { images: out.images } : { error: out.error, detail: out.detail || '' });
      return;
    }
    if (requestUrl.pathname === '/api/ai-photo-edit') {
      response.setHeader('Access-Control-Allow-Origin', '*');
      response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (request.method === 'OPTIONS') { response.statusCode = 204; response.end(); return; }
      if (request.method !== 'POST') { sendJson(response, 405, { error: 'Method not allowed' }); return; }
      let image; let instruction;
      try {
        const body = JSON.parse(await readBody(request, 8_000_000));
        image = body?.image; instruction = body?.instruction;
      } catch { sendJson(response, 400, { error: 'Bad request' }); return; }
      const out = await editGeminiPhoto(fetchImpl, image, instruction);
      sendJson(response, out.status, out.image ? { image: out.image } : { error: out.error, detail: out.detail || '' });
      return;
    }
    if (requestUrl.pathname === '/api/device-name') {
      // Public info (phone model -> naam), website aur APK dono se chalna chahiye.
      response.setHeader('Access-Control-Allow-Origin', '*');
      if (request.method === 'OPTIONS') { response.statusCode = 204; response.end(); return; }
      const models = (requestUrl.searchParams.get('models') || '')
        .split(',').map((m) => m.trim()).filter((m) => /^[\w .+\-()/]{1,40}$/.test(m)).slice(0, 50);
      if (!models.length) { sendJson(response, 200, { names: {} }); return; }
      try {
        const names = await resolveDeviceNames(models);
        response.setHeader('Cache-Control', 'public, max-age=86400');
        sendJson(response, 200, { names });
      } catch {
        sendJson(response, 502, { error: 'Device list unavailable', names: {} });
      }
      return;
    }

    const origin = request.headers.origin;
    const allowedOrigins = getAllowedOrigins();

    response.setHeader('Vary', 'Origin');
    if (origin && !allowedOrigins.has(origin)) {
      sendJson(response, 403, { error: 'Origin not allowed' });
      return;
    }
    if (origin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }

    if (request.method === 'OPTIONS') {
      response.statusCode = 204;
      response.end();
      return;
    }

    if (requestUrl.pathname === '/healthz' && request.method === 'GET') {
      sendJson(response, 200, { ok: true });
      return;
    }

    if (requestUrl.pathname !== '/api/music-search') {
      sendJson(response, 404, { error: 'Not found' });
      return;
    }
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET, OPTIONS');
      sendJson(response, 405, { error: 'Method not allowed' });
      return;
    }

    const query = (requestUrl.searchParams.get('q') || requestUrl.searchParams.get('query') || '').trim();
    if (!query) {
      sendJson(response, 200, { results: [] });
      return;
    }
    if (query.length > 120) {
      sendJson(response, 400, { error: 'Search query is too long' });
      return;
    }

    const upstreamUrl = new URL(SAAVN_SEARCH_URL);
    upstreamUrl.search = new URLSearchParams({
      __call: 'search.getResults',
      _format: 'json',
      n: '35',
      p: '1',
      _marker: '0',
      ctx: 'android',
      q: query,
    }).toString();

    try {
      const upstream = await fetchImpl(upstreamUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        signal: AbortSignal.timeout(8_000),
      });
      if (!upstream.ok) {
        sendJson(response, 502, { error: 'Music search provider is unavailable', results: [] });
        return;
      }

      const data = await upstream.json();
      response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      sendJson(response, 200, { results: mapSaavnResults(data?.results) });
    } catch {
      sendJson(response, 502, { error: 'Music search provider is unavailable', results: [] });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3001;
  createMusicApiServer().listen(port, '0.0.0.0', () => {
    console.log(`Music API listening on port ${port}`);
  });
}
