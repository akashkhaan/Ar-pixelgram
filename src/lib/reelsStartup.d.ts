export function publishReelsFirst<T>(rows: T[], publish: ((rows: T[]) => void) | undefined, decorate: (rows: T[]) => Promise<T[]>): Promise<T[]>;
export function reelPreload(active: boolean, next: boolean): 'auto' | 'metadata';
