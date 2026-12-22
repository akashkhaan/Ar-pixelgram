// Returns WebRTC ICE servers (STUN + TURN relay) for 1:1 and group calls.
//
// STUN alone fails on many mobile networks (Jio/Airtel CGNAT, strict Wi-Fi):
// the call then sits on "Connecting…". A TURN relay fixes that. Credentials
// stay on the server; the app only gets short-lived ones.
//
// Supported (first one configured wins), set as Supabase secrets:
//   CF_TURN_KEY_ID + CF_TURN_KEY_API_TOKEN   Cloudflare Realtime TURN (free 1000 GB/month)
//   METERED_TURN_DOMAIN + METERED_TURN_API_KEY  Metered.ca TURN
//   TURN_URLS (comma separated) + TURN_USERNAME + TURN_CREDENTIAL  any static TURN
// With nothing configured it returns STUN only (calls still work on most networks).
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

type Ice = { urls: string | string[]; username?: string; credential?: string };

const STUN: Ice[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
];

let cache: { servers: Ice[]; ttl: number; until: number } | null = null;

async function cloudflare(): Promise<Ice[] | null> {
  const id = Deno.env.get('CF_TURN_KEY_ID');
  const token = Deno.env.get('CF_TURN_KEY_API_TOKEN');
  if (!id || !token) return null;
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: 86400 }),
  });
  if (!r.ok) { console.error('cloudflare turn', r.status, await r.text()); return null; }
  const j = await r.json();
  return Array.isArray(j.iceServers) ? j.iceServers : (j.iceServers ? [j.iceServers] : null);
}

async function metered(): Promise<Ice[] | null> {
  const domain = Deno.env.get('METERED_TURN_DOMAIN');
  const key = Deno.env.get('METERED_TURN_API_KEY');
  if (!domain || !key) return null;
  const r = await fetch(`https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(key)}`);
  if (!r.ok) { console.error('metered turn', r.status); return null; }
  const j = await r.json();
  return Array.isArray(j) ? j : null;
}

function staticTurn(): Ice[] | null {
  const urls = (Deno.env.get('TURN_URLS') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!urls.length) return null;
  return [{ urls, username: Deno.env.get('TURN_USERNAME') ?? '', credential: Deno.env.get('TURN_CREDENTIAL') ?? '' }];
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  // Only signed-in app users get relay credentials.
  if (!(req.headers.get('authorization') ?? '').startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { ...cors, 'Content-Type': 'application/json' } });
  }
  const now = Date.now();
  if (!cache || cache.until < now) {
    let turn: Ice[] | null = null;
    try { turn = (await cloudflare()) ?? (await metered()) ?? staticTurn(); } catch (e) { console.error(e); }
    // Credentials last 24h; hand them out for 12h so phones never hold an expired one.
    cache = { servers: [...STUN, ...(turn ?? [])], ttl: turn ? 43200 : 600, until: now + (turn ? 6 : 0.1) * 3600_000 };
  }
  return new Response(JSON.stringify({ iceServers: cache.servers, ttl: cache.ttl, relay: cache.servers.length > STUN.length }), {
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
});
