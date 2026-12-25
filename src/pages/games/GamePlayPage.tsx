import React, { useCallback, useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import MobileLayout from '@/components/layouts/MobileLayout';
import { useAuth } from '@/contexts/AuthContext';
import useGoBack from '@/hooks/use-go-back';
import { getWallet } from '@/services/games';
import { GAME_BY_ID } from './catalog';
import { CoinPill, GameTopBar, type PlayProps } from './common';
import LotteryGamePage from './Lottery';
import AviatorGame from './Aviator';
import {
  AndarBaharGame, ChickenRoadGame, DiceGame, DragonTigerGame, LimboGame, PlinkoGame, SlotGame, VortexGame,
} from './Instant';
import { Mines, Spin } from './legacy';

const LegacyWrap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-full bg-background p-4 space-y-5">{children}</div>
);

const GamePlayPage: React.FC = () => {
  const { gameId = '' } = useParams();
  const { user } = useAuth();
  const goBack = useGoBack('/games');
  const [coins, setCoins] = useState<number | null>(null);
  const info = GAME_BY_ID[gameId];

  useEffect(() => {
    if (!user) return;
    getWallet().then(w => setCoins(w.coins)).catch(e => toast.error((e as Error).message));
  }, [user]);

  const onCoins = useCallback((c: number) => setCoins(c), []);
  const onRound = useCallback(() => {}, []);

  if (!info) return <Navigate to="/games" replace />;
  const props: PlayProps = { coins: coins ?? 0, onCoins, onRound };

  let body: React.ReactNode;
  switch (gameId) {
    case 'wingo': case 'k3': case 'd5': case 'moto':
      body = <LotteryGamePage key={gameId} game={gameId} {...props} />; break;
    case 'aviator': body = <AviatorGame {...props} />; break;
    case 'chicken': body = <ChickenRoadGame {...props} />; break;
    case 'dice': body = <DiceGame {...props} />; break;
    case 'limbo': body = <LimboGame {...props} />; break;
    case 'plinko': body = <PlinkoGame {...props} />; break;
    case 'dragontiger': body = <DragonTigerGame {...props} />; break;
    case 'andarbahar': body = <AndarBaharGame {...props} />; break;
    case 'moneycoming': body = <SlotGame {...props} />; break;
    case 'vortex': body = <VortexGame {...props} />; break;
    case 'mines': body = <LegacyWrap><Mines {...props} /></LegacyWrap>; break;
    case 'spin': body = <LegacyWrap><Spin {...props} /></LegacyWrap>; break;
    default: body = null;
  }

  return (
    <MobileLayout hideHeader hideNav>
      <div className="min-h-screen flex flex-col bg-black">
        <GameTopBar title={info.name} onBack={goBack}
          right={gameId === 'aviator' || ['wingo', 'k3', 'd5', 'moto'].includes(gameId) ? undefined : <CoinPill coins={coins} className="absolute right-3" />} />
        <div className="flex-1 flex flex-col [&>*]:flex-1">{body}</div>
      </div>
    </MobileLayout>
  );
};

export default GamePlayPage;
