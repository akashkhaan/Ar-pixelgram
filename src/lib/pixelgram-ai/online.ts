// Pixelgram AI — online jawab (kisi bhi sawaal ke liye) hamare Render server se.
import { getShareBase } from "@/lib/shareLinks";

export type ChatMsg = { role: "user" | "assistant"; content: string };

export async function askOnline(messages: ChatMsg[]): Promise<string | null> {
  try {
    const res = await fetch(`${getShareBase()}/api/ai-chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { text?: string };
    return data.text?.trim() || null;
  } catch {
    return null;
  }
}
