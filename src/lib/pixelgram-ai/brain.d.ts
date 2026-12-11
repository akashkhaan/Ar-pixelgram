export type ReplyLang = "en" | "hinglish" | "hi";
export interface BrainReply {
  lang: ReplyLang;
  text: string;
  topics: string[];
  showOwner: boolean;
  suggestions: string[];
  /** true jab offline brain ko jawab nahi pata (tab online AI se poochte hain) */
  unknown?: boolean;
  /** password/OTP share karne se rokne wala jawab — online nahi bhejte */
  secret?: boolean;
}
export declare function detectLang(text: string): ReplyLang;
export declare function answer(question: string): BrainReply;
export declare function defaultSuggestions(lang: ReplyLang): string[];
export declare function speakableText(result: BrainReply): string;
