// Step 2: Verify CSRF state, exchange code for Facebook access token server-side, return to app
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function signState(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return toBase64Url(new Uint8Array(sig));
}

async function userFromAuth(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "").trim();
  if (!jwt) return null;
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const { data } = await admin.auth.getUser(jwt);
  return data.user ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  try {
    const user = await userFromAuth(req);
    if (!user) return json({ error: "unauthorized" }, 401);

    const appId = Deno.env.get("META_APP_ID")?.trim();
    const appSecret = Deno.env.get("META_APP_SECRET")?.trim();
    if (!appId || !appSecret) {
      return json({ error: "not_configured" }, 503);
    }

    const { code, state } = await req.json().catch(() => ({}));
    if (typeof code !== "string" || !code.trim()) {
      return json({ error: "missing_code" }, 400);
    }
    if (typeof state !== "string" || !state.includes(".")) {
      return json({ error: "invalid_state" }, 400);
    }

    const [payloadB64, sig] = state.split(".");
    const expectedSig = await signState(payloadB64, appSecret);
    if (!sig || !constantTimeEqual(sig, expectedSig)) {
      return json({ error: "invalid_state" }, 400);
    }

    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64)));
    if (!payload || payload.uid !== user.id || typeof payload.exp !== "number" || Date.now() > payload.exp) {
      return json({ error: "invalid_state" }, 400);
    }

    const redirectUri = String(payload.redirectUri || "https://pixelgram.cv/settings/facebook-token");

    // 1) Exchange authorization code for short-lived token
    const tokenParams = new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: redirectUri,
      code: code.trim(),
    });
    const tokenRes = await fetch(`https://graph.facebook.com/v21.0/oauth/access_token?${tokenParams.toString()}`);
    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson?.access_token) {
      return json({ error: "oauth_exchange_failed", detail: tokenJson?.error?.message ?? null }, 400);
    }

    let accessToken: string = tokenJson.access_token;
    let tokenType: string = tokenJson.token_type || "bearer";
    let expiresIn: number | null = typeof tokenJson.expires_in === "number" ? tokenJson.expires_in : null;

    // 2) Best-effort upgrade to long-lived token (typically ~60 days)
    try {
      const longParams = new URLSearchParams({
        grant_type: "fb_exchange_token",
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: accessToken,
      });
      const longRes = await fetch(`https://graph.facebook.com/v21.0/oauth/access_token?${longParams.toString()}`);
      const longJson = await longRes.json();
      if (longRes.ok && longJson?.access_token) {
        accessToken = longJson.access_token;
        tokenType = longJson.token_type || tokenType;
        if (typeof longJson.expires_in === "number") expiresIn = longJson.expires_in;
      }
    } catch {
      // Keep short-lived token if long-lived exchange fails
    }

    // 3) Fetch basic Facebook profile info so the user can see which account connected
    let facebookUser: { id: string; name?: string | null } | null = null;
    try {
      const meRes = await fetch(
        `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(accessToken)}`,
      );
      const meJson = await meRes.json();
      if (meRes.ok && meJson?.id) {
        facebookUser = { id: String(meJson.id), name: meJson.name ?? null };
      }
    } catch {
      // Optional display metadata
    }

    const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;
    return json({ accessToken, tokenType, expiresAt, facebookUser });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
