// Backblaze B2 (private bucket) media gateway.
// Account/login data Supabase mein rehta hai; reels, posts, stories, videos aur chat media B2 par.
//
//   GET  /b2-media/<key>           -> 302 redirect to a short-lived signed B2 URL (photo/video play)
//   POST /b2-media {action:"single",   key, contentType}          -> { url }  (small file: one signed PUT)
//   POST /b2-media {action:"create",   key, contentType}          -> { uploadId }  (big file: multipart)
//   POST /b2-media {action:"sign",     key, uploadId, parts:[n]}  -> { urls: { n: signedPutUrl } }
//   POST /b2-media {action:"complete", key, uploadId, parts:[{n,etag}]}
//   POST /b2-media {action:"abort",    key, uploadId}
//   POST /b2-media {action:"rendition", key}  (service role only: server-made quality copies)
//   POST /b2-media {action:"delete",   keys:[...]}   (B2_CLEANUP_TOKEN only, used by the cleanup cron)
//
// Secrets (Supabase function secrets, never in code): B2_KEY_ID, B2_APPLICATION_KEY, B2_ENDPOINT, B2_BUCKET_NAME, B2_CLEANUP_TOKEN.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, range',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const KEY_ID = (Deno.env.get('B2_KEY_ID') ?? '').trim();
const SECRET = (Deno.env.get('B2_APPLICATION_KEY') ?? '').trim();
const BUCKET = (Deno.env.get('B2_BUCKET_NAME') ?? '').trim();
const ENDPOINT = (Deno.env.get('B2_ENDPOINT') ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
const REGION = (ENDPOINT.match(/^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i) || [])[1] || 'us-east-1';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_ROLE = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
const CLEANUP_TOKEN = (Deno.env.get('B2_CLEANUP_TOKEN') ?? '').trim();
// Cloudflare media cache (media.pixelgram.cv). Sirf ye Worker (secret header ke saath) signed B2 link pata hai;
// baaki sab (purane APK, web, link previews) ko Cloudflare par bhej dete hain, taaki B2 ki daily limit na khatam ho.
const EDGE_TOKEN = (Deno.env.get('MEDIA_EDGE_TOKEN') ?? '').trim();
const MEDIA_CDN = 'https://media.pixelgram.cv/';

const PLAY_TTL = 6 * 60 * 60;
const UPLOAD_TTL = 6 * 60 * 60;
const KINDS = ['reels', 'posts', 'stories', 'videos', 'chat'];
const KEY_RE = /^(reels|posts|stories|videos|chat)\/[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,180}$/;

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function hmac(key: ArrayBuffer | Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(msg));
}
const uri = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** AWS SigV4 query presign (B2 S3-compatible API). */
async function presign(method: string, key: string, expires: number, extra: Record<string, string> = {}) {
  const amzDate = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${REGION}/s3/aws4_request`;
  const path = `/${uri(BUCKET)}/${key.split('/').map(uri).join('/')}`;
  const params: Record<string, string> = {
    ...extra,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${KEY_ID}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
  };
  const query = Object.keys(params).sort().map((k) => `${uri(k)}=${uri(params[k])}`).join('&');
  const canonical = [method, path, query, `host:${ENDPOINT}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(canonical)].join('\n');
  let k: ArrayBuffer = await hmac(enc.encode(`AWS4${SECRET}`), day);
  for (const p of [REGION, 's3', 'aws4_request']) k = await hmac(k, p);
  return `https://${ENDPOINT}${path}?${query}&X-Amz-Signature=${hex(await hmac(k, toSign))}`;
}

async function userId(req: Request): Promise<string | null> {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const u = await r.json();
    return typeof u?.id === 'string' ? u.id : null;
  } catch { return null; }
}

const ownKey = (key: unknown, uid: string): key is string =>
  typeof key === 'string' && KEY_RE.test(key) && key.split('/')[1] === uid;
const cleanType = (t: unknown) => {
  const v = String(t || '').toLowerCase();
  return /^(video|image|audio)\/[a-z0-9.+-]{1,40}$/.test(v) ? v : 'application/octet-stream';
};
const xmlTag = (xml: string, tag: string) => (xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1] || '';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (!KEY_ID || !SECRET || !BUCKET || !ENDPOINT) return json({ error: 'Media storage is not configured' }, 503);
  const url = new URL(req.url);
  const rest = url.pathname.replace(/^.*?\/b2-media\/?/, '');

  // Playback: stable app URL -> fresh signed link. Browser caches the redirect for a few hours.
  if ((req.method === 'GET' || req.method === 'HEAD') && rest) {
    const key = decodeURIComponent(rest);
    if (!KEY_RE.test(key)) return json({ error: 'Not found' }, 404);
    const fromEdge = EDGE_TOKEN.length >= 32 && req.headers.get('x-pixelgram-edge') === EDGE_TOKEN;
    if (!fromEdge && EDGE_TOKEN.length >= 32) {
      return new Response(null, {
        status: 302,
        headers: { ...cors, Location: MEDIA_CDN + key, 'Cache-Control': 'public, max-age=86400' },
      });
    }
    return new Response(null, {
      status: 302,
      headers: { ...cors, Location: await presign('GET', key, PLAY_TTL), 'Cache-Control': 'public, max-age=18000' },
    });
  }
  if (req.method !== 'POST') return json({ error: 'Not found' }, 404);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const action = String(body?.action || '');

  // Server-side reel cover repair (black/missing thumbnails): service role only, cover JPGs only.
  if (action === 'thumb') {
    const auth = req.headers.get('authorization') || '';
    if (SERVICE_ROLE.length < 32 || auth !== `Bearer ${SERVICE_ROLE}`) return json({ error: 'Forbidden' }, 403);
    const k = String(body?.key || '');
    if (!/^posts\/[0-9a-f-]{36}\/cover_[A-Za-z0-9_-]{1,120}\.jpg$/.test(k)) return json({ error: 'Invalid media key' }, 400);
    return json({ url: await presign('PUT', k, 600), publicUrl: `${SUPABASE_URL}/functions/v1/b2-media/${k}` });
  }

  // Server-side video quality copies (360p/480p/720p...): service role only, quality MP4s only.
  if (action === 'rendition') {
    const auth = req.headers.get('authorization') || '';
    if (SERVICE_ROLE.length < 32 || auth !== `Bearer ${SERVICE_ROLE}`) return json({ error: 'Forbidden' }, 403);
    const k = String(body?.key || '');
    if (!/^videos\/[0-9a-f-]{36}\/q(144|240|360|480|720|1080|1440)_[A-Za-z0-9._-]{1,150}\.mp4$/.test(k)) return json({ error: 'Invalid media key' }, 400);
    return json({ url: await presign('PUT', k, 3600), publicUrl: `${SUPABASE_URL}/functions/v1/b2-media/${k}` });
  }

  if (action === 'delete') {
    const auth = req.headers.get('authorization') || '';
    if (CLEANUP_TOKEN.length < 32 || auth !== `Bearer ${CLEANUP_TOKEN}`) return json({ error: 'Forbidden' }, 403);
    const keys = (Array.isArray(body.keys) ? body.keys : []).filter((k: unknown) => typeof k === 'string' && KEY_RE.test(k)).slice(0, 200);
    const results: Record<string, number> = {};
    for (const key of keys) {
      const r = await fetch(await presign('DELETE', key, 300), { method: 'DELETE' });
      results[key] = r.status;
      await r.body?.cancel();
    }
    return json({ results });
  }

  const uid = await userId(req);
  if (!uid) return json({ error: 'Please sign in' }, 401);
  const key = body?.key;
  if (!ownKey(key, uid)) return json({ error: 'Invalid media key' }, 400);
  const publicUrl = `${SUPABASE_URL}/functions/v1/b2-media/${key}`;

  if (action === 'single') {
    return json({ url: await presign('PUT', key, UPLOAD_TTL), publicUrl });
  }
  if (action === 'create') {
    const r = await fetch(await presign('POST', key, 300, { uploads: '' }), {
      method: 'POST', headers: { 'Content-Type': cleanType(body.contentType) },
    });
    const text = await r.text();
    const uploadId = xmlTag(text, 'UploadId');
    if (!r.ok || !uploadId) return json({ error: `Storage create failed (${r.status})`, detail: xmlTag(text, 'Message') }, 502);
    return json({ uploadId, publicUrl });
  }
  const uploadId = String(body?.uploadId || '');
  if (!uploadId) return json({ error: 'Missing uploadId' }, 400);
  if (action === 'sign') {
    const parts = (Array.isArray(body.parts) ? body.parts : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 10000).slice(0, 50);
    const urls: Record<string, string> = {};
    for (const n of parts) urls[n] = await presign('PUT', key, UPLOAD_TTL, { partNumber: String(n), uploadId });
    return json({ urls });
  }
  if (action === 'complete') {
    const parts = (Array.isArray(body.parts) ? body.parts : [])
      .map((p: any) => ({ n: Number(p?.n), etag: String(p?.etag || '').replace(/"/g, '') }))
      .filter((p: any) => Number.isInteger(p.n) && p.n >= 1 && /^[A-Za-z0-9_-]{1,200}$/.test(p.etag))
      .sort((a: any, b: any) => a.n - b.n);
    if (!parts.length) return json({ error: 'No parts' }, 400);
    const xml = `<CompleteMultipartUpload>${parts.map((p: any) => `<Part><PartNumber>${p.n}</PartNumber><ETag>"${p.etag}"</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
    const r = await fetch(await presign('POST', key, 300, { uploadId }), { method: 'POST', headers: { 'Content-Type': 'application/xml' }, body: xml });
    const text = await r.text();
    if (!r.ok || text.includes('<Error>')) {
      return json({ error: `Storage complete failed (${r.status})`, code: xmlTag(text, 'Code'), detail: xmlTag(text, 'Message') }, 502);
    }
    return json({ publicUrl });
  }
  if (action === 'abort') {
    const r = await fetch(await presign('DELETE', key, 300, { uploadId }), { method: 'DELETE' });
    await r.body?.cancel();
    return json({ ok: true });
  }
  return json({ error: 'Unknown action', kinds: KINDS }, 400);
});
