// Step 1: Generate official Meta (Facebook) OAuth URL with HMAC-signed CSRF state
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

const DEFAULT_REDIRECTS = new Set([
  "https://pixelgram.cv/settings/facebook-token",
  "http://localhost:5173/settings/facebook-token",
  "http://localhost:3000/settings/facebook-token",
]);

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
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

    const body = await req.json().catch(() => ({}));
    const configuredRedirect = Deno.env.get("META_REDIRECT_URI")?.trim();
    const requestedRedirect = typeof body?.redirectUri === "string" ? body.redirectUri.trim() : "";

    const allowed = new Set(DEFAULT_REDIRECTS);
    if (configuredRedirect) allowed.add(configuredRedirect);

    const redirectUri = requestedRedirect && allowed.has(requestedRedirect)
      ? requestedRedirect
      : configuredRedirect || "https://pixelgram.cv/settings/facebook-token";

    if (!allowed.has(redirectUri)) {
      return json({ error: "redirect_not_allowed" }, 400);
    }

    const nonceBytes = crypto.getRandomValues(new Uint8Array(16));
    const nonce = toBase64Url(nonceBytes);
    const payloadObj = {
      uid: user.id,
      nonce,
      redirectUri,
      exp: Date.now() + 10 * 60 * 1000, // 10 minutes
    };
    const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payloadObj)));
    const sig = await signState(payloadB64, appSecret);
    const state = `${payloadB64}.${sig}`;

    const scope = Deno.env.get("META_OAUTH_SCOPES")?.trim() || "public_profile";
    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      state,
      scope,
      response_type: "code",
    });

    const url = `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`;
    return json({ url });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
