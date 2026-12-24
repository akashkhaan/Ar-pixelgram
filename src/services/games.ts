import { supabase } from '@/db/supabase';
import { createNotification } from '@/services/api';

// Pixelgram Games: sirf coins. Koi real paisa na lagta hai na nikalta hai.
// Sab result server (Supabase RPC) par banta hai, app sirf dikhata hai.

export const BLUE_TICK_COINS = 5000;

export interface GameWallet {
  coins: number;
  total_earned: number;
  daily_ready: boolean;
  next_daily_at: string | null;
  tick_cost: number;
  tick_pending: boolean;
}

export type InstantGame = 'wingo' | 'k3' | 'spin' | 'aviator';

export interface PlayResult {
  win: boolean;
  payout: number;
  multiplier: number;
  coins: number;
  bet: number;
  [key: string]: any;
}

function errMsg(error: any): string {
  const m = String(error?.message || error || 'Kuch galat ho gaya');
  return m.replace(/^.*?ERROR:\s*/i, '');
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name as any, args as any);
  if (error) throw new Error(errMsg(error));
  return data as T;
}

export const getWallet = () => rpc<GameWallet>('game_get_wallet');
export const claimDaily = () => rpc<{ coins: number; bonus: number }>('game_claim_daily');
export const playGame = (game: InstantGame, bet: number, choice: string) =>
  rpc<PlayResult>('game_play', { p_game: game, p_bet: bet, p_choice: choice });
export const minesStart = (bet: number, mines: number) =>
  rpc<{ round_id: string; coins: number; mines_count: number; next_multiplier: number }>('game_mines_start', { p_bet: bet, p_mines: mines });
export const minesReveal = (roundId: string, cell: number) =>
  rpc<any>('game_mines_reveal', { p_round: roundId, p_cell: cell });
export const minesCashout = (roundId: string) => rpc<any>('game_mines_cashout', { p_round: roundId });
export const getGameHistory = (limit = 20) =>
  rpc<Array<{ id: string; game: string; bet: number; choice: string; payout: number; created_at: string }>>('game_history', { p_limit: limit });

// ---------- Coins se Blue Tick ----------
export interface CoinVerificationRequest {
  id: string;
  user_id: string;
  coins_spent: number;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_at: string | null;
  created_at: string;
  profile?: { user_id: string; username: string; avatar_url: string | null; is_verified: boolean } | null;
}

export const requestBlueTickWithCoins = () => rpc<{ request_id: string; coins: number }>('request_blue_tick_with_coins');

export async function getMyLatestCoinRequest(userId: string): Promise<CoinVerificationRequest | null> {
  const { data } = await supabase
    .from('coin_verification_requests' as any)
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as any) || null;
}

export async function getAllCoinVerificationRequests(status?: string): Promise<CoinVerificationRequest[]> {
  let query = supabase
    .from('coin_verification_requests' as any)
    .select('id, user_id, coins_spent, status, reviewed_at, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (status) query = query.eq('status', status);
  const { data } = await query;
  const rows = (Array.isArray(data) ? data : []) as any[];
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.map(r => r.user_id))];
  const { data: profiles } = await supabase
    .from('profiles')
    .select('user_id, username, avatar_url, is_verified')
    .in('user_id', ids);
  const map: Record<string, any> = {};
  (profiles || []).forEach((p: any) => { map[p.user_id] = p; });
  return rows.map(r => ({ ...r, profile: map[r.user_id] || null }));
}

export async function reviewCoinVerification(req: CoinVerificationRequest, approve: boolean): Promise<void> {
  await rpc('admin_review_coin_verification', { p_request: req.id, p_approve: approve });
  try {
    await createNotification(
      req.user_id,
      'verified',
      undefined,
      undefined,
      undefined,
      approve
        ? 'Congratulations! 5000 coins se aapka Blue Tick mil gaya. 🎉'
        : 'Aapki coins wali Blue Tick request reject hui. 5000 coins wapas aapke wallet me aa gaye.',
    );
  } catch { /* notification optional */ }
}
