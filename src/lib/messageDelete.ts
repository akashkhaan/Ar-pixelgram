/**
 * Messenger jaisa message delete:
 * - "Delete for everyone": sender message ko `[UNSENT]:<time>` se badal deta hai → dono taraf "unsent" dikhe.
 * - "Delete for you": sirf is phone par chhupta hai (localStorage), dusre ke paas message rehta hai.
 */
export const UNSENT_PREFIX = '[UNSENT]:';

export function makeUnsentContent(at = new Date()) {
  return `${UNSENT_PREFIX}${at.toISOString()}`;
}

export function isUnsentContent(content?: string | null): boolean {
  return !!content && content.startsWith(UNSENT_PREFIX);
}

export function unsentAt(content?: string | null): string | null {
  if (!isUnsentContent(content)) return null;
  return content!.slice(UNSENT_PREFIX.length) || null;
}

const key = (userId: string) => `pg_deleted_for_me_${userId}`;

export function getDeletedForMe(userId: string): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(key(userId)) || '{}') || {};
  } catch {
    return {};
  }
}

export function markDeletedForMe(userId: string, messageId: string, at = new Date()): Record<string, string> {
  const map = { ...getDeletedForMe(userId), [messageId]: at.toISOString() };
  try { localStorage.setItem(key(userId), JSON.stringify(map)); } catch {}
  return map;
}
