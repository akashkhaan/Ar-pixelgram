// Backblaze B2 (private bucket) ke liye signed URL helpers.
// Keys sirf Render ke environment secrets se aati hain — code mein kabhi nahi likhni.
//   B2_KEY_ID, B2_APPLICATION_KEY, B2_ENDPOINT (e.g. s3.us-west-004.backblazeb2.com), B2_BUCKET_NAME
import { createHash, createHmac, randomBytes } from 'node:crypto';

const UPLOAD_TTL_SECONDS = 60 * 60;       // upload link 1 ghanta chalega (bade video ke liye)
const PLAY_TTL_SECONDS = 6 * 60 * 60;     // play link 6 ghante
const MAX_PLAY_KEYS = 60;
const KINDS = new Set(['reels', 'stories', 'posts', 'videos', 'chat', 'avatars']);
const KEY_PATTERN = /^[a-z]+\/[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}$/;

export function getB2Config(env = process.env) {
  const keyId = (env.B2_KEY_ID || '').trim();
  const secret = (env.B2_APPLICATION_KEY || '').trim();
  const bucket = (env.B2_BUCKET_NAME || '').trim();
  const endpoint = (env.B2_ENDPOINT || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!keyId || !secret || !bucket || !endpoint) return null;
  const region = (endpoint.match(/^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i) || [])[1] || 'us-east-1';
  return { keyId, secret, bucket, endpoint, region };
}

const sha256 = (v) => createHash('sha256').update(v).digest('hex');
const hmac = (k, v) => createHmac('sha256', k).update(v).digest();
const encode = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// AWS Signature V4 query-string presign (B2 ka S3-compatible API isi ko maanta hai).
export function presignB2Url(config, method, key, expiresIn, now = new Date()) {
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${config.region}/s3/aws4_request`;
  const path = `/${encode(config.bucket)}/${key.split('/').map(encode).join('/')}`;
  const params = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.keyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresIn),
    'X-Amz-SignedHeaders': 'host',
  };
  const query = Object.keys(params).sort().map((k) => `${encode(k)}=${encode(params[k])}`).join('&');
  const canonical = [method, path, query, `host:${config.endpoint}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  let signingKey = hmac(`AWS4${config.secret}`, day);
  for (const part of [config.region, 's3', 'aws4_request']) signingKey = hmac(signingKey, part);
  const signature = createHmac('sha256', signingKey).update(toSign).digest('hex');
  return `https://${config.endpoint}${path}?${query}&X-Amz-Signature=${signature}`;
}

function extFor(filename, contentType) {
  const fromName = String(filename || '').toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  if (fromName) return fromName[1];
  const sub = String(contentType || '').split('/')[1] || 'bin';
  return sub.replace('quicktime', 'mov').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
}

export function makeObjectKey(kind, userId, filename, contentType) {
  return `${kind}/${userId}/${Date.now()}-${randomBytes(6).toString('hex')}.${extFor(filename, contentType)}`;
}

export function isValidObjectKey(key) {
  return typeof key === 'string' && KEY_PATTERN.test(key) && KINDS.has(key.split('/')[0]);
}

// Logged-in Supabase user ko verify karo (app ka apna access token).
async function getSupabaseUser(fetchImpl, request, supabaseUrl, anonKey) {
  const auth = String(request.headers.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  try {
    const r = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!r.ok) return null;
    const user = await r.json();
    return user?.id ? user : null;
  } catch { return null; }
}

// Browser/APK se seedha B2 par upload ho sake, iske liye bucket par CORS chahiye.
// Agar bucket par koi CORS rule nahi hai to ek baar khud laga deta hai (key mein writeBuckets permission ho tab).
let corsPromise = null;
function ensureBucketCors(fetchImpl, config) {
  if (corsPromise) return corsPromise;
  corsPromise = (async () => {
    try {
      const basic = Buffer.from(`${config.keyId}:${config.secret}`).toString('base64');
      const a = await fetchImpl('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', { headers: { Authorization: `Basic ${basic}` } });
      if (!a.ok) return;
      const auth = await a.json();
      const apiUrl = auth?.apiInfo?.storageApi?.apiUrl;
      const accountId = auth?.accountId;
      const list = await fetchImpl(`${apiUrl}/b2api/v3/b2_list_buckets`, {
        method: 'POST', headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, bucketName: config.bucket }),
      });
      if (!list.ok) return;
      const bucket = (await list.json())?.buckets?.[0];
      if (!bucket || (bucket.corsRules || []).length) return;
      await fetchImpl(`${apiUrl}/b2api/v3/b2_update_bucket`, {
        method: 'POST', headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId, bucketId: bucket.bucketId,
          corsRules: [{
            corsRuleName: 'pixelgramApp',
            allowedOrigins: ['*'],
            allowedOperations: ['s3_put', 's3_get', 's3_head'],
            allowedHeaders: ['*'],
            exposeHeaders: ['ETag'],
            maxAgeSeconds: 86400,
          }],
        }),
      });
    } catch { /* CORS na lag paye to bhi signed URL banta rahega */ }
  })();
  return corsPromise;
}

/**
 * /api/b2/upload-url  POST { kind, filename, contentType } -> { uploadUrl, method, headers, key, expiresIn }
 * /api/b2/play-url    POST { keys: [...] } ya GET ?key=...  -> { urls: { key: signedUrl }, expiresIn }
 * Dono ke liye header: Authorization: Bearer <Supabase access token>
 */
export async function handleB2Route(fetchImpl, request, response, requestUrl, helpers) {
  const { sendJson, readBody, supabaseUrl, anonKey } = helpers;
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (request.method === 'OPTIONS') { response.statusCode = 204; response.end(); return; }

  const config = getB2Config();
  if (!config) { sendJson(response, 503, { error: 'Video storage is not configured' }); return; }

  const user = await getSupabaseUser(fetchImpl, request, supabaseUrl, anonKey);
  if (!user) { sendJson(response, 401, { error: 'Please sign in' }); return; }
  response.setHeader('Cache-Control', 'no-store');

  if (requestUrl.pathname === '/api/b2/upload-url') {
    if (request.method !== 'POST') { sendJson(response, 405, { error: 'Method not allowed' }); return; }
    let body;
    try { body = JSON.parse(await readBody(request)); } catch { sendJson(response, 400, { error: 'Bad request' }); return; }
    const kind = String(body?.kind || 'reels');
    const contentType = String(body?.contentType || '').toLowerCase();
    if (!KINDS.has(kind)) { sendJson(response, 400, { error: 'Unknown upload type' }); return; }
    if (!/^(video|image)\/[a-z0-9.+-]{1,40}$/.test(contentType)) { sendJson(response, 400, { error: 'Only photos and videos can be uploaded' }); return; }
    await ensureBucketCors(fetchImpl, config);
    const key = makeObjectKey(kind, user.id, body?.filename, contentType);
    sendJson(response, 200, {
      uploadUrl: presignB2Url(config, 'PUT', key, UPLOAD_TTL_SECONDS),
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      key,
      expiresIn: UPLOAD_TTL_SECONDS,
    });
    return;
  }

  if (requestUrl.pathname === '/api/b2/play-url') {
    let keys = [];
    if (request.method === 'GET') keys = requestUrl.searchParams.getAll('key');
    else if (request.method === 'POST') {
      try { const body = JSON.parse(await readBody(request, 50_000)); keys = Array.isArray(body?.keys) ? body.keys : [body?.key]; }
      catch { sendJson(response, 400, { error: 'Bad request' }); return; }
    } else { sendJson(response, 405, { error: 'Method not allowed' }); return; }
    keys = [...new Set(keys.filter(isValidObjectKey))].slice(0, MAX_PLAY_KEYS);
    if (!keys.length) { sendJson(response, 400, { error: 'No valid video key' }); return; }
    const urls = {};
    for (const key of keys) urls[key] = presignB2Url(config, 'GET', key, PLAY_TTL_SECONDS);
    sendJson(response, 200, { urls, expiresIn: PLAY_TTL_SECONDS });
    return;
  }

  sendJson(response, 404, { error: 'Not found' });
}
