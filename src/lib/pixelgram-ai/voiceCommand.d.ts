export type VoiceCommand = { type: "gallery-close" | "download" | "ai-close" } | { type: "gallery-open"; instruction: string };
export function parseVoiceCommand(text: string, ctx?: { galleryOpen?: boolean; hasImage?: boolean }): VoiceCommand | null;
