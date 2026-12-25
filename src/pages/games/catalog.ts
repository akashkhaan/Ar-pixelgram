// Daman jaisa game list (sirf coins). id = /games/:id
export type GameCategory = 'lottery' | 'original' | 'casino' | 'slots';
export interface GameInfo {
  id: string; name: string; category: GameCategory; art: string; grad: string; rtp: string; popular?: boolean; desc: string;
}
export const GAME_LIST: GameInfo[] = [
  { id: 'aviator', name: 'Aviator', category: 'original', art: '✈️', grad: 'from-rose-700 via-red-600 to-neutral-900', rtp: '97.00%', popular: true, desc: 'Live round, plane udne se pehle cash out' },
  { id: 'wingo', name: 'Win Go', category: 'lottery', art: '🎱', grad: 'from-emerald-500 via-violet-500 to-rose-500', rtp: '98.00%', popular: true, desc: '30s · 1 · 3 · 5 min colour & number' },
  { id: 'vortex', name: 'Vortex', category: 'slots', art: '🌀', grad: 'from-indigo-700 via-fuchsia-600 to-orange-500', rtp: '97.50%', popular: true, desc: 'Wheel ghumao, multiplier jeeto' },
  { id: 'chicken', name: 'Chicken Road', category: 'original', art: '🐔', grad: 'from-amber-400 via-orange-500 to-rose-600', rtp: '97.00%', popular: true, desc: 'Lane cross karo, kabhi bhi cash out' },
  { id: 'moneycoming', name: 'Money Coming', category: 'slots', art: '💰', grad: 'from-green-600 via-emerald-500 to-lime-400', rtp: '94.50%', popular: true, desc: '3 reel slot' },
  { id: 'mines', name: 'Mines', category: 'original', art: '💎', grad: 'from-sky-600 via-blue-700 to-indigo-900', rtp: '97.00%', popular: true, desc: 'Diamond kholo, mine se bacho' },
  { id: 'k3', name: 'K3', category: 'lottery', art: '🎲', grad: 'from-rose-400 to-rose-600', rtp: '96.00%', desc: '3 dice · 1 · 3 · 5 · 10 min' },
  { id: 'd5', name: '5D', category: 'lottery', art: '🔢', grad: 'from-rose-400 to-red-600', rtp: '98.00%', desc: '5 number A B C D E · Sum' },
  { id: 'moto', name: 'MotoRace', category: 'lottery', art: '🏍️', grad: 'from-rose-400 to-orange-500', rtp: '96.00%', desc: '10 bikes race, winner choose karo' },
  { id: 'plinko', name: 'Plinko', category: 'original', art: '🔴', grad: 'from-pink-500 via-fuchsia-600 to-purple-800', rtp: '99.00%', desc: 'Ball girao, multiplier jeeto' },
  { id: 'dice', name: 'Dice', category: 'original', art: '🎯', grad: 'from-cyan-500 via-sky-600 to-blue-800', rtp: '97.00%', desc: 'Under / Over' },
  { id: 'limbo', name: 'Limbo', category: 'original', art: '🚀', grad: 'from-violet-600 via-purple-700 to-slate-900', rtp: '97.00%', desc: 'Target multiplier set karo' },
  { id: 'dragontiger', name: 'Dragon Tiger', category: 'casino', art: '🐉', grad: 'from-red-700 via-amber-600 to-yellow-500', rtp: '96.00%', desc: 'Dragon ya Tiger, badi card jeete' },
  { id: 'andarbahar', name: 'Andar Bahar', category: 'casino', art: '🃏', grad: 'from-emerald-700 via-teal-600 to-cyan-600', rtp: '96.00%', desc: 'Joker ka match kidhar aayega' },
  { id: 'spin', name: 'Lucky Spin', category: 'slots', art: '🎡', grad: 'from-fuchsia-500 to-pink-500', rtp: '95.00%', desc: 'Wheel ghumao' },
];
export const GAME_BY_ID: Record<string, GameInfo> = Object.fromEntries(GAME_LIST.map(g => [g.id, g]));
export const CATEGORIES: { id: 'popular' | GameCategory; label: string; icon: string }[] = [
  { id: 'popular', label: 'Popular', icon: '🔥' },
  { id: 'lottery', label: 'Lottery', icon: '🎱' },
  { id: 'original', label: 'Original', icon: '✈️' },
  { id: 'casino', label: 'Casino', icon: '🃏' },
  { id: 'slots', label: 'Slots', icon: '🎰' },
];
