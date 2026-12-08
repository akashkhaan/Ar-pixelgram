export interface AccountReplyData {
  fullName: string;
  username: string;
  followers: number;
  following: number;
  posts: number;
  reels: number;
  videos: number;
}
export function isOwnAccountRequest(text: string): boolean;
export function accountReply(account: AccountReplyData, lang?: "en" | "hi" | "hinglish"): string;
