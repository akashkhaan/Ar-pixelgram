import { createClient } from "@supabase/supabase-js";

const defaultUrl = "https://ojctcqahhkdehtgffzvx.supabase.co";
const defaultKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9qY3RjcWFoaGtkZWh0Z2ZmenZ4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQzODE0MjksImV4cCI6MjEwOTk1NzQyOX0.xsne2kKDrJzYqop_x6miW1AGKztlHMTt_aeSrycNvRY";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || defaultUrl;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || defaultKey;

// Media (reels/posts/stories/videos/chat) ab Cloudflare cache se aata hai: ek file B2 se
// sirf ek baar aati hai, phir sab users ko Cloudflare se milti hai. Database me purana
// link hi save rehta hai; yahan padhte waqt use media.pixelgram.cv par badal dete hain.
const B2_FUNCTION_PREFIX = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/b2-media/`;
const MEDIA_CDN_PREFIX = "https://media.pixelgram.cv/";

const mediaCdnFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  try {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const type = response.headers.get("content-type") || "";
    if (!url.includes("/rest/v1/") || !type.includes("json") || response.status !== 200 && response.status !== 201 && response.status !== 206) return response;
    const text = await response.clone().text();
    if (!text.includes(B2_FUNCTION_PREFIX)) return response;
    const body = text.split(B2_FUNCTION_PREFIX).join(MEDIA_CDN_PREFIX);
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch {
    return response;
  }
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: mediaCdnFetch },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: typeof window !== "undefined" ? window.localStorage : undefined,
  },
});
