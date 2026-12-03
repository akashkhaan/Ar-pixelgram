export declare const MAX_IMAGES: number;
export declare function parseImageRequest(text: string): { count: number; subject: string } | null;
export declare function imageUrls(req: { count: number; subject: string }, seedBase?: number): string[];
