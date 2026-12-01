export declare function parseWake(transcript: string): string | null;
export declare function parseAiWake(transcript: string): { rest: string } | null;
export declare function isWake(transcript: string): boolean;
export declare function isVoskWake(input: string | { word: string; conf?: number }[], minConf?: number): boolean;
