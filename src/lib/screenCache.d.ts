export function readScreenCache<T>(key: string | null | undefined): T | null;
export function writeScreenCache<T>(key: string | null | undefined, value: T, persisted?: unknown): void;
export function clearScreenCache(): void;
