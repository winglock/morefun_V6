import { Server, Socket } from 'socket.io';
import { binanceService } from '../../services/binance';
import { addPlayer, removePlayer, updateGameLoop, openPosition, closePosition, PositionType, resetPlayer } from './logic';
import { placeBet, getBet, getAllBets, removeBet, clearBets, getTotalPot, getParticipantCount } from './bets';
import { VaultService } from '../../services/vaultService';

let globalCurrentPrice = 0;
let vaultService: VaultService | null = null;

// Game state management
type GamePhase = 'WAITING' | 'RACING' | 'ENDED';
let gamePhase: GamePhase = 'WAITING';
let gameTimer: NodeJS.Timeout | null = null;
let timeRemaining = 60;

const calculateMidPrice = (bids: string[][], asks: string[][]): number => {
  if (!bids.length || !asks.length) return 0;
  return (parseFloat(bids[0][0]) + parseFloat(asks[0][0])) / 2;
};

export const initializeRektVaultService = (service: VaultService) => {
  vaultService = service;
  console.log('[RektRace] VaultService initialized');
};

export const setupRektSocket = (io: Server) => {
  const rektNamespace = io.of('/rektrace');

  const broadcastGameState = () => {
    const leaderboard = updateGameLoop(globalCurrentPrice);
    rektNamespace.emit('game_update', {
      price: globalCurrentPrice,
      leaderboard,
      gamePhase,
      timeRemaining,
      totalPot: getTotalPot(),
      participantCount: getParticipantCount()
    });
  };

  const endGame = async () => {
    if (gameTimer) {
      clearInterval(gameTimer);
      gameTimer = null;
    }

    gamePhase = 'ENDED';

    const leaderboard = updateGameLoop(globalCurrentPrice);
    const bets = getAllBets();

    // Find winner (lowest ROI = most losses = winner in Rekt Race)
    const participants = leaderboard.filter(p => bets.some(b => b.playerId === p.id));

    if (participants.length > 0) {
      // Sort by ROI ascending - lowest ROI wins
      participants.sort((a, b) => a.roi - b.roi);
      const winner = participants[0];
      const winnerBet = bets.find(b => b.playerId === winner.id);
      const totalPot = getTotalPot();

      console.log(`[RektRace] Game ended! Winner: ${winner.id} with ROI: ${winner.roi}%`);
      console.log(`[RektRace] Total pot: ${totalPot} M`);

      // Emit game result to all
      rektNamespace.emit('game_result', {
        winner: {
          id: winner.id,
          roi: winner.roi,
          walletAddress: winnerBet?.walletAddress
        },
        totalPot,
        leaderboard: participants
      });

      // Pay winner via VaultService
      if (winnerBet?.walletAddress && vaultService && totalPot > 0) {
        try {
          console.log(`[RektRace] Paying ${totalPot} M to ${winnerBet.walletAddress}`);
          const txHash = await vaultService.payWinnings(winnerBet.walletAddress, totalPot);
          rektNamespace.to(winner.id).emit('payment_sent', {
            amount: totalPot,
            txHash
          });
        } catch (error: any) {
          console.error(`[RektRace] Payment failed:`, error);
          rektNamespace.to(winner.id).emit('payment_error', {
            error: error.message
          });
        }
      }
    }

    // Reset for next game after 10 seconds
    setTimeout(() => {
      clearBets();
      gamePhase = 'WAITING';
      timeRemaining = 60;
      broadcastGameState();
    }, 10000);
  };

  const startRace = () => {
    if (gamePhase !== 'WAITING') return;
    if (getParticipantCount() < 1) return; // Need at least 1 player to start

    gamePhase = 'RACING';
    timeRemaining = 60;

    console.log(`[RektRace] Race started with ${getParticipantCount()} participants!`);

    // Reset all players' trading state
    getAllBets().forEach(bet => {
      resetPlayer(bet.playerId);
    });

    rektNamespace.emit('race_started', {
      timeRemaining,
      participantCount: getParticipantCount(),
      totalPot: getTotalPot()
    });

    // Start countdown timer
    gameTimer = setInterval(() => {
      timeRemaining--;

      if (timeRemaining <= 0) {
        endGame();
      } else {
        rektNamespace.emit('timer_update', { timeRemaining });
      }
    }, 1000);
  };

  binanceService.subscribe((bids, asks) => {
    const price = calculateMidPrice(bids, asks);
    if (price > 0) globalCurrentPrice = price;

    broadcastGameState();
  });

  rektNamespace.on('connection', (socket: Socket) => {
    // Send current game state on connect
    socket.emit('game_state', {
      gamePhase,
      timeRemaining,
      totalPot: getTotalPot(),
      participantCount: getParticipantCount()
    });

    socket.on('join_game', (data: { walletAddress?: string }) => {
      addPlayer(socket.id, data?.walletAddress);
    });

    // 기존 플레이어 추가 (하위 호환성)
    addPlayer(socket.id);

    // Place bet (M token entry)
    socket.on('place_bet', (data: { amount: number, walletAddress?: string }) => {
      if (gamePhase !== 'WAITING') {
        socket.emit('bet_error', { error: 'Race already in progress' });
        return;
      }

      const success = placeBet(socket.id, data.amount, data.walletAddress);

      if (success) {
        console.log(`[RektRace] Bet placed: ${socket.id} - ${data.amount} M`);
        socket.emit('bet_confirmed', {
          amount: data.amount,
          totalPot: getTotalPot(),
          participantCount: getParticipantCount()
        });

        // Broadcast updated pot to all
        rektNamespace.emit('pot_updated', {
          totalPot: getTotalPot(),
          participantCount: getParticipantCount()
        });
      } else {
        socket.emit('bet_error', { error: 'Already placed a bet' });
      }
    });

    // Start the race (can be triggered by any player or automatically)
    socket.on('start_race', () => {
      startRace();
    });

    socket.on('trade_action', (action: { type: PositionType | 'CLOSE', amount?: number, leverage?: number }) => {
      if (globalCurrentPrice === 0) return;

      // Only allow trading during RACING phase
      if (gamePhase !== 'RACING') {
        socket.emit('trade_error', { error: 'Trading only allowed during race' });
        return;
      }

      // Only allow betting players to trade
      if (!getBet(socket.id)) {
        socket.emit('trade_error', { error: 'Must place bet to participate' });
        return;
      }

      if (action.type === 'CLOSE') {
        closePosition(socket.id, globalCurrentPrice);
        socket.emit('trade_closed');
      } else {
        const betAmount = action.amount || 0;
        const betLeverage = action.leverage || 1;
        openPosition(socket.id, action.type as PositionType, globalCurrentPrice, betAmount, betLeverage);
      }

      broadcastGameState();
    });

    socket.on('disconnect', () => {
      removePlayer(socket.id);
      removeBet(socket.id);
    });
  });
};