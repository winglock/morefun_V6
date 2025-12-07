import { Server, Socket } from 'socket.io';
import { startGame, makeGuess, cashOut, sanitizeSession } from './logic';
import { VaultService } from '../../services/vaultService';

// Initialize VaultService (will be configured via environment variables)
let vaultService: VaultService | null = null;

export const initializeVaultService = (rpcUrl: string, privateKey: string, vaultAddress: string) => {
  vaultService = new VaultService(rpcUrl, privateKey, vaultAddress);
  console.log('[DeathFun] VaultService initialized with admin address:', vaultService.getAdminAddress());
};

export const setupDeathFunSocket = (io: Server) => {
  const dfNamespace = io.of('/deathfun');

  dfNamespace.on('connection', (socket: Socket) => {
    // 게임 시작 (walletAddress 수신)
    socket.on('start_game', (data: { betAmount: number, isDemo?: boolean, walletAddress?: string }) => {
      const bet = data.betAmount || 100;
      const isDemo = data.isDemo || false;
      const walletAddress = data.walletAddress;

      console.log(`[DeathFun] Game started - User: ${socket.id}, Bet: ${bet}, Demo: ${isDemo}, Wallet: ${walletAddress}`);

      const session = startGame(socket.id, bet, isDemo, walletAddress);
      socket.emit('game_update', sanitizeSession(session));
    });

    socket.on('select_tile', async (colIndex: number) => {
      const session = makeGuess(socket.id, colIndex);
      if (session) {
        socket.emit('game_update', sanitizeSession(session));

        if (session.status !== 'PLAYING') {
          // 게임 종료 - 승리 또는 패배
          const isWin = session.status === 'WON' || session.status === 'CASHED_OUT';
          const netProfit = session.profit - session.betAmount; // 순수익 (profit - 원금)

          // 실전 모드이고 승리했으며 순수익이 있는 경우 지급
          if (!session.isDemo && isWin && netProfit > 0 && session.walletAddress && vaultService) {
            try {
              console.log(`[DeathFun] Paying ${netProfit} M to ${session.walletAddress}`);
              const txHash = await vaultService.payWinnings(session.walletAddress, netProfit);

              socket.emit('game_over', {
                result: session.status,
                profit: session.profit,
                netProfit: netProfit,
                isDemo: session.isDemo,
                paymentTxHash: txHash
              });
            } catch (error: any) {
              console.error('[DeathFun] Payment failed:', error);
              socket.emit('game_over', {
                result: session.status,
                profit: session.profit,
                netProfit: netProfit,
                isDemo: session.isDemo,
                paymentError: error.message
              });
            }
          } else {
            socket.emit('game_over', {
              result: session.status,
              profit: session.profit,
              netProfit: netProfit,
              isDemo: session.isDemo
            });
          }
        }
      }
    });

    socket.on('cash_out', async () => {
      const session = cashOut(socket.id);
      if (session) {
        socket.emit('game_update', sanitizeSession(session));

        const netProfit = session.profit - session.betAmount;

        // 실전 모드이고 순수익이 있는 경우 지급
        if (!session.isDemo && netProfit > 0 && session.walletAddress && vaultService) {
          try {
            console.log(`[DeathFun] Cash out - Paying ${netProfit} M to ${session.walletAddress}`);
            const txHash = await vaultService.payWinnings(session.walletAddress, netProfit);

            socket.emit('game_over', {
              result: 'CASHED_OUT',
              profit: session.profit,
              netProfit: netProfit,
              isDemo: session.isDemo,
              paymentTxHash: txHash
            });
          } catch (error: any) {
            console.error('[DeathFun] Cash out payment failed:', error);
            socket.emit('game_over', {
              result: 'CASHED_OUT',
              profit: session.profit,
              netProfit: netProfit,
              isDemo: session.isDemo,
              paymentError: error.message
            });
          }
        } else {
          socket.emit('game_over', {
            result: 'CASHED_OUT',
            profit: session.profit,
            netProfit: netProfit,
            isDemo: session.isDemo
          });
        }
      }
    });
  });
};