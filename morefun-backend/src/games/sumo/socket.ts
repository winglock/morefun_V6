import { Server, Socket } from 'socket.io';
import { binanceService } from '../../services/binance';
import { calculatePhysics, tickTimer, getGameState } from './engine';
import { placeBet, getBets, clearBets, getWinningBets, getTotalPot } from './bets';
import { VaultService } from '../../services/vaultService';

let vaultService: VaultService | null = null;
let lastWinner: 'RED' | 'GREEN' | null = null;

export const initializeSumoVaultService = (service: VaultService) => {
  vaultService = service;
  console.log('[Sumo] VaultService initialized');
};

export const setupSumoSocket = (io: Server) => {
  const sumoNamespace = io.of('/sumo');

  // 1. [빠른 루프] 물리 엔진 업데이트 (100ms 마다) - 바이낸스 데이터 수신 시
  binanceService.subscribe((bids, asks) => {
    const state = calculatePhysics(bids, asks);
    sumoNamespace.volatile.emit('game_update', state);
  });

  // 2. [느린 루프] 타이머 및 상태 관리 (1초 마다)
  setInterval(() => {
    const state = tickTimer();
    sumoNamespace.emit('game_state', state);

    // 게임 종료 시 승자에게 보상 지급
    if (state.phase === 'RESULT' && state.winner && state.winner !== lastWinner) {
      lastWinner = state.winner;

      const winningBets = getWinningBets(state.winner);
      const totalPot = getTotalPot();
      const totalWinningAmount = winningBets.reduce((sum, bet) => sum + bet.amount, 0);

      if (winningBets.length > 0 && vaultService && totalWinningAmount > 0) {
        winningBets.forEach(async (bet) => {
          if (bet.walletAddress) {
            const share = (bet.amount / totalWinningAmount) * totalPot;
            const netProfit = share - bet.amount;

            if (netProfit > 0) {
              try {
                console.log(`[Sumo] Paying ${netProfit} M to ${bet.walletAddress}`);
                const txHash = await vaultService!.payWinnings(bet.walletAddress, netProfit);
                sumoNamespace.to(bet.playerId).emit('payment_sent', { amount: netProfit, txHash });
              } catch (error: any) {
                console.error(`[Sumo] Payment failed:`, error);
                sumoNamespace.to(bet.playerId).emit('payment_error', { error: error.message });
              }
            }
          }
        });
      }
    }

    // 베팅 초기화는 다음 라운드 시작 시 (RESULT에서 BETTING으로 전환될 때)

    // BETTING 단계로 돌아왔을 때 베팅 초기화
    if (state.phase === 'BETTING' && lastWinner) {
      clearBets();
      lastWinner = null;
    }
  }, 1000);

  sumoNamespace.on('connection', (socket: Socket) => {
    // 입장 시 현재 상태 전송
    socket.emit('game_state', getGameState());

    // 베팅
    socket.on('place_bet', (data: { side: 'RED' | 'GREEN', amount: number, walletAddress?: string }) => {
      placeBet(socket.id, data.side, data.amount, data.walletAddress);
      socket.emit('bet_confirmed', data);
    });
  });
};