import { Server, Socket } from 'socket.io';
import { binanceService } from '../../services/binance';
import { joinQueue, tryMatch, startBotMatch, setPlayerReady, updateRoomLoop, handleDisconnect } from './logic';
import { VaultService } from '../../services/vaultService';

let vaultService: VaultService | null = null;
let globalCurrentPrice = 0;

export const initializeColiseumVaultService = (service: VaultService) => {
  vaultService = service;
  console.log('[Coliseum] VaultService initialized');
};

const ENTRY_FEE = 10; // 10 M per player

const calculateMidPrice = (bids: string[][], asks: string[][]): number => {
  if (!bids.length || !asks.length) return 0;
  return (parseFloat(bids[0][0]) + parseFloat(asks[0][0])) / 2;
};

export const setupColiseumSocket = (io: Server) => {
  const coliseumNamespace = io.of('/coliseum');

  binanceService.subscribe((bids, asks) => {
    const price = calculateMidPrice(bids, asks);
    if (price > 0) globalCurrentPrice = price;

    const rooms = coliseumNamespace.adapter.rooms;
    if (rooms) {
      rooms.forEach((_, roomId) => {
        if (roomId.startsWith('room-')) {
          const roomState = updateRoomLoop(roomId, globalCurrentPrice);
          if (roomState) {
            coliseumNamespace.to(roomId).volatile.emit('game_update', { room: roomState, price: globalCurrentPrice });

            // Game ended, pay winner
            if (!roomState.isActive && roomState.winnerId && roomState.winnerId !== 'DRAW') {
              const winner = roomState.playerA.id === roomState.winnerId ? roomState.playerA : roomState.playerB;
              const loser = roomState.playerA.id === roomState.winnerId ? roomState.playerB : roomState.playerA;

              if (winner.walletAddress && !winner.isBot && vaultService) {
                const totalPot = ENTRY_FEE * 2;
                const netProfit = totalPot - ENTRY_FEE;

                vaultService.payWinnings(winner.walletAddress, netProfit)
                  .then(txHash => {
                    coliseumNamespace.to(winner.id).emit('payment_sent', { amount: netProfit, txHash });
                  })
                  .catch(error => {
                    coliseumNamespace.to(winner.id).emit('payment_error', { error: error.message });
                  });
              }
            }
          }
        }
      });
    }
  });

  coliseumNamespace.on('connection', (socket: Socket) => {
    socket.on('join_queue', (data: { walletAddress?: string }, callback) => {
      const added = joinQueue(socket.id);
      if (typeof callback === 'function') callback('OK');
      socket.emit('queue_status', 'waiting');

      const match = tryMatch();
      if (match) {
        // Assign wallet addresses to matched players
        const p1Socket = coliseumNamespace.sockets.get(match.playerA.id);
        const p2Socket = coliseumNamespace.sockets.get(match.playerB.id);

        if (p1Socket && p2Socket) {
          p1Socket.join(match.roomId);
          p2Socket.join(match.roomId);
          coliseumNamespace.to(match.roomId).emit('match_found', match);
        }
      }
    });

    socket.on('join_bot_game', (data: { walletAddress?: string }, callback) => {
      const room = startBotMatch(socket.id);
      if (data?.walletAddress) {
        room.playerA.walletAddress = data.walletAddress;
      }
      socket.join(room.roomId);

      if (typeof callback === 'function') callback('OK');
      socket.emit('match_found', room);
    });

    socket.on('select_side', (side: 'LONG' | 'SHORT') => {
      const room = setPlayerReady(socket.id, side, globalCurrentPrice);
      if (room) {
        coliseumNamespace.to(room.roomId).emit('game_update', { room, price: globalCurrentPrice });
      }
    });

    socket.on('disconnect', () => {
      const roomId = handleDisconnect(socket.id);
      if (roomId) {
        coliseumNamespace.to(roomId).emit('opponent_left');
      }
    });
  });
};