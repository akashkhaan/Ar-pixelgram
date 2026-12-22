// ICE servers for WebRTC calls (STUN + TURN relay from the get-ice-servers
// edge function). Fetched once and cached, so starting / answering a call
// never waits on the network more than a moment.
import { supabase } from '@/db/supabase';

const DEFAULT_ICE: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
];
const KEY = 'pg_ice_servers_v1';

let current: RTCIceServer[] = DEFAULT_ICE;
let until = 0;
let inflight: Promise<RTCIceServer[]> | null = null;

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (saved && Array.isArray(saved.servers) && saved.until > Date.now()) {
    current = saved.servers; until = saved.until;
  }
} catch { /* noop */ }

/** Best list we have right now (never blocks). */
export const getIceServers = (): RTCIceServer[] => current;

/** Refresh from the server if stale; resolves within `maxWaitMs` either way. */
export const loadIceServers = (maxWaitMs = 1500): Promise<RTCIceServer[]> => {
  if (until > Date.now()) return Promise.resolve(current);
  if (!inflight) {
    inflight = (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('get-ice-servers', { method: 'POST', body: {} });
        if (!error && data && Array.isArray(data.iceServers) && data.iceServers.length) {
          current = data.iceServers as RTCIceServer[];
          until = Date.now() + Math.max(60, Number(data.ttl) || 600) * 1000;
          try { localStorage.setItem(KEY, JSON.stringify({ servers: current, until })); } catch { /* noop */ }
        }
      } catch { /* keep previous list */ }
      inflight = null;
      return current;
    })();
  }
  return Promise.race([
    inflight,
    new Promise<RTCIceServer[]>(res => window.setTimeout(() => res(current), maxWaitMs)),
  ]);
};
