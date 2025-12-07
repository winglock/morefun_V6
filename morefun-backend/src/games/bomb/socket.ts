import { Server, Socket } from 'socket.io';
import { addPlayer, removePlayer, startGame, passBomb, updateBombLoop, settleSurvivors } from './logic';
import { VaultService } from '../../services/vaultService';

let vaultService: VaultService | null = null;

export const initializeBombVaultService = (service: VaultService) => {
  vaultService = service;
  console.log('[Bomb] VaultService initialized');
};

const ENTRY_FEE = 10; // 10 M per player

export const setupBombSocket = (io: Server) => {
  const bombNamespace = io.of('/bomb');

  // 1초마다 게임 상태 업데이트 (Game Loop)
  setInterval(() => {
    const result = updateBombLoop();

    // 봇이 패스했으면 이벤트 전송
    if (result.bombPassed) {
      bombNamespace.emit('bomb_passed', { from: 'bot' });
    }

    if (result.exploded) {
      // 폭발 발생!
      bombNamespace.emit('game_exploded', {
        victimId: result.victimId,
        players: result.players
      });

      // 생존자 정산 및 블록체인 결제
      settleSurvivors();

      // 실제 플레이어 중 생존자에게 보상 지급
      const survivors = Object.values(result.players).filter(p => !p.isDead && !p.isBot && p.walletAddress);
      const totalPlayers = Object.keys(result.players).length;
      const totalPot = totalPlayers * ENTRY_FEE;

      if (survivors.length > 0 && vaultService) {
        const prizePerSurvivor = totalPot / survivors.length;

        survivors.forEach(async (survivor) => {
          const netProfit = prizePerSurvivor - ENTRY_FEE;
          if (netProfit > 0) {
            try {
              console.log(`[Bomb] Paying ${netProfit} M to ${survivor.walletAddress}`);
              const txHash = await vaultService!.payWinnings(survivor.walletAddress!, netProfit);
              bombNamespace.to(survivor.id).emit('payment_sent', {
                amount: netProfit,
                txHash
              });
            } catch (error: any) {
              console.error(`[Bomb] Payment failed for ${survivor.id}:`, error);
              bombNamespace.to(survivor.id).emit('payment_error', {
                error: error.message
              });
            }
          }
        });
      }

      setTimeout(() => {
        bombNamespace.emit('game_update', { players: result.players, isActive: false });
      }, 3000);

    } else {
      // 일반 진행 상태 전송
      bombNamespace.volatile.emit('game_update', {
        players: result.players
      });
    }
  }, 1000);

  bombNamespace.on('connection', (socket: Socket) => {
    console.log(`[Bomb] User Connected: ${socket.id}`);

    socket.on('join_game', (data: { walletAddress?: string }) => {
      addPlayer(socket.id, data.walletAddress);
      bombNamespace.emit('game_update', { players: updateBombLoop().players });
    });

    // 입장 시 즉시 업데이트 (기존 플레이어용)
    addPlayer(socket.id);
    bombNamespace.emit('game_update', { players: updateBombLoop().players });

    socket.on('start_game', () => {
      const success = startGame();
      if (success) {
        bombNamespace.emit('game_start_announce');
      } else {
        socket.emit('error_msg', 'Not enough players (Need 2+)');
      }
    });

    socket.on('pass_bomb', () => {
      const success = passBomb(socket.id);
      if (success) {
        bombNamespace.emit('bomb_passed', { from: socket.id });
      }
    });

    socket.on('disconnect', () => {
      removePlayer(socket.id);
    });
  });
};