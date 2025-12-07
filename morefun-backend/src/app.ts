import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { setupDeathFunSocket, initializeVaultService } from './games/deathfun/socket';
import { setupSumoSocket, initializeSumoVaultService } from './games/sumo/socket';
import { setupRektSocket, initializeRektVaultService } from './games/rektrace/socket';
import { setupBombSocket, initializeBombVaultService } from './games/bomb/socket';
import { setupColiseumSocket, initializeColiseumVaultService } from './games/coliseum/socket';
import { VaultService } from './services/vaultService';

const app = express();
app.use(cors());

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "http://localhost:3000",
    methods: ["GET", "POST"],
    credentials: true
  }
});

// VaultService 초기화 (환경변수 또는 하드코딩)
const RPC_URL = process.env.RPC_URL || 'https://rpc.insectarium.memecore.net';
const ADMIN_PRIVATE_KEY = process.env.ADMIN_PRIVATE_KEY || '6d08960ad6c8b2e2525ca1f85af7cb247423a74e3a31a3a0cc690bc0e929a63e';
const VAULT_CONTRACT_ADDRESS = process.env.VAULT_CONTRACT_ADDRESS || '0x879D532D822ef7e3154003eda8be7a999c2A4De9';

const vaultService = new VaultService(RPC_URL, ADMIN_PRIVATE_KEY, VAULT_CONTRACT_ADDRESS);

initializeVaultService(RPC_URL, ADMIN_PRIVATE_KEY, VAULT_CONTRACT_ADDRESS);
initializeBombVaultService(vaultService);
initializeColiseumVaultService(vaultService);
initializeSumoVaultService(vaultService);
initializeRektVaultService(vaultService);

// 게임 소켓들 연결
setupDeathFunSocket(io);
setupSumoSocket(io);
setupRektSocket(io);
setupBombSocket(io);
setupColiseumSocket(io); // ★ 필수 등록

httpServer.listen(3001, () => {
  console.log('🚀 Backend Server running on port 3001');
});