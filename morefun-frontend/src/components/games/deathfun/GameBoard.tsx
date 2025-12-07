import React, { useEffect, useState, useRef } from 'react';
import { Gem, Skull, ArrowUp, Lock, Coins, PlayCircle, GraduationCap, RefreshCw, Wallet, TrendingUp, Shuffle } from 'lucide-react';
import io, { Socket } from 'socket.io-client';

// ethers.js는 CDN에서 로드됩니다
declare const ethers: any;

// SimpleVault 컨트랙트 ABI
const VAULT_ABI = [
  "function deposit() external payable",
  "function withdraw(uint256 amount) external",
  "function getBalance() external view returns (uint256)",
  "function getBalanceOf(address user) external view returns (uint256)",
  "function getContractBalance() external view returns (uint256)",
  "event Deposit(address indexed user, uint256 amount)",
  "event Withdraw(address indexed user, uint256 amount)"
];

const VAULT_ADDRESS = "0x4e2aB4991d24023b9dA17577f274893F73F852D0";
const BACKEND_URL = 'http://localhost:3001/deathfun';


const ROWS = 25;
const ROW_STRUCTURE = [
  7, 7, 6, 6,
  5, 5, 4, 4,
  3, 3, 3,
  2, 2, 2,
  3, 3, 3,
  4, 4, 5,
  5, 6, 6,
  7, 7
];

// 동적 배율 계산 함수
// 각 단계의 기댓값이 전 단계 * 칸수/(칸수-1)을 초과하지 않도록 계산
const calculateMultiplier = (level: number, rowStructure: number[]): number => {
  if (level === 0) {
    // 첫 번째 레벨
    const tiles = rowStructure[0];
    const houseEdge = 0.95;
    return Math.round((tiles / (tiles - 1)) * houseEdge * 100) / 100;
  }

  // 이전 레벨의 배율을 기반으로 계산
  let currentMultiplier = 1.0;
  const houseEdge = 0.95;

  for (let i = 0; i <= level; i++) {
    const tiles = rowStructure[i];
    // 각 레벨: 이전 배율 * (칸수 / (칸수-1)) * 하우스엣지
    currentMultiplier *= (tiles / (tiles - 1)) * houseEdge;
  }

  return Math.max(1.1, Math.round(currentMultiplier * 100) / 100);
};

// 동적으로 배율 배열 생성
const generateMultipliers = (rowStructure: number[]): number[] => {
  return rowStructure.map((tileCount, level) => calculateMultiplier(level, rowStructure));
};

const MULTIPLIERS = generateMultipliers(ROW_STRUCTURE);


const CHAIN_CONFIG = {
  chainId: '0xaa02',
  chainName: 'Insectarium Testnet',
  nativeCurrency: { name: 'M', symbol: 'M', decimals: 18 },
  rpcUrls: ['https://rpc.insectarium.memecore.net'],
  blockExplorerUrls: ['https://insectarium.blockscout.memecore.com']
};

export default function DeathFunBoard() {
  const [gameState, setGameState] = useState<any>(null);
  const [betAmount, setBetAmount] = useState(10);
  const [isAnimating, setIsAnimating] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [walletConnected, setWalletConnected] = useState(false);
  const [walletAddress, setWalletAddress] = useState('');
  const [vaultBalance, setVaultBalance] = useState('0');
  const [ethBalance, setEthBalance] = useState('0');
  const [rowStructure, setRowStructure] = useState<number[]>(ROW_STRUCTURE);
  const [multipliers, setMultipliers] = useState<number[]>(generateMultipliers(ROW_STRUCTURE));
  const [txPending, setTxPending] = useState(false);

  const socketRef = useRef<any>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const providerRef = useRef<any>(null);
  const vaultContractRef = useRef<any>(null);

  useEffect(() => {
    if (!scrollContainerRef.current || !gameState) return;

    const container = scrollContainerRef.current;
    const currentLevel = gameState.currentLevel;

    if (gameState.status === 'PLAYING') {
      const activeRow = document.getElementById(`game-row-${currentLevel}`);

      if (activeRow) {
        const rowTop = activeRow.offsetTop;
        const rowHeight = activeRow.offsetHeight;
        const scrollTo = rowTop - (container.clientHeight / 2) + (rowHeight / 2);

        container.scrollTo({
          top: Math.max(0, scrollTo),
          behavior: 'smooth'
        });
      }
    }
  }, [gameState?.currentLevel, gameState?.status]);

  useEffect(() => {
    if (scrollContainerRef.current) {
      setTimeout(() => {
        const level0 = document.getElementById('game-row-0');
        if (level0 && scrollContainerRef.current) {
          level0.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }, 500);
    }
  }, []);

  const updateBalances = async (address: string) => {
    if (!providerRef.current || !vaultContractRef.current) return;

    try {
      // Vault 컨트랙트 전체 잔액 조회 (모든 사용자의 예치금 합계)
      const vaultBal = await vaultContractRef.current.getContractBalance();
      setVaultBalance(ethers.formatEther(vaultBal));

      // 지갑 ETH 잔액 조회
      const ethBal = await providerRef.current.getBalance(address);
      setEthBalance(ethers.formatEther(ethBal));
    } catch (error) {
      console.error('Balance update failed:', error);
    }
  };

  const connectWallet = async () => {
    const { ethereum } = window as any;
    if (!ethereum) {
      alert('Please install MetaMask to play with real M tokens!');
      return;
    }

    try {
      const accounts = await ethereum.request({ method: 'eth_requestAccounts' });

      try {
        await ethereum.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: CHAIN_CONFIG.chainId }],
        });
      } catch (switchError: any) {
        if (switchError.code === 4902) {
          await ethereum.request({
            method: 'wallet_addEthereumChain',
            params: [CHAIN_CONFIG],
          });
        }
      }

      // ethers.js provider 및 signer 생성
      const provider = new ethers.BrowserProvider(ethereum);
      const signer = await provider.getSigner();

      // 컨트랙트 인스턴스 생성
      const vaultContract = new ethers.Contract(VAULT_ADDRESS, VAULT_ABI, signer);

      providerRef.current = provider;
      vaultContractRef.current = vaultContract;

      setWalletAddress(accounts[0]);
      setWalletConnected(true);

      await updateBalances(accounts[0]);

    } catch (error) {
      console.error('Wallet connection failed:', error);
      alert('Failed to connect wallet');
    }
  };

  const processBet = async (amount: number): Promise<boolean> => {
    if (!vaultContractRef.current || !walletConnected) {
      alert('Wallet not connected!');
      return false;
    }

    try {
      setTxPending(true);

      // Vault에 deposit (배팅)
      const amountWei = ethers.parseEther(amount.toString());
      const tx = await vaultContractRef.current.deposit({ value: amountWei });

      console.log('Bet transaction sent:', tx.hash);
      await tx.wait();
      console.log('Bet confirmed!');

      // 잔액 업데이트
      await updateBalances(walletAddress);

      setTxPending(false);
      return true;
    } catch (error: any) {
      console.error('Bet transaction failed:', error);
      setTxPending(false);
      alert(`Transaction failed: ${error.message || 'Unknown error'}`);
      return false;
    }
  };

  useEffect(() => {
    // 실제 Socket.IO 연결
    const socket = io(BACKEND_URL);
    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('[DeathFun] Connected to backend');
    });

    socket.on('game_update', (data: any) => {
      setGameState(data);
      setIsAnimating(false);
    });

    socket.on('game_over', async (data: any) => {
      console.log('[DeathFun] Game over:', data);

      // 실전 모드이고 승리/캐시아웃 시 원금 회수
      if (!data.isDemo && walletConnected && (data.result === 'CASHED_OUT' || data.result === 'WON')) {
        try {
          setTxPending(true);

          // 원금만 Vault에서 withdraw
          const betWei = ethers.parseEther(betAmount.toString());
          const tx = await vaultContractRef.current.withdraw(betWei);
          console.log('[DeathFun] Withdrawing original bet:', tx.hash);
          await tx.wait();
          console.log('[DeathFun] Bet withdrawal confirmed');

          // 잔액 업데이트
          await updateBalances(walletAddress);
          setTxPending(false);

          // 백엔드 결제 상태 표시
          if (data.paymentTxHash) {
            alert(`✅ Win! Original bet returned + Profit ${data.netProfit?.toFixed(4)} M sent!\nPayment TX: ${data.paymentTxHash.slice(0, 10)}...`);
          } else if (data.paymentError) {
            alert(`⚠️ Bet returned but profit payment failed: ${data.paymentError}`);
          }
        } catch (error: any) {
          console.error('[DeathFun] Bet withdrawal failed:', error);
          setTxPending(false);
          alert(`Failed to withdraw bet: ${error.message}`);
        }
      }
    });

    const checkWallet = async () => {
      const { ethereum } = window as any;
      if (ethereum?.selectedAddress) {
        setWalletAddress(ethereum.selectedAddress);
        setWalletConnected(true);

        try {
          const provider = new ethers.BrowserProvider(ethereum);
          const signer = await provider.getSigner();
          const vaultContract = new ethers.Contract(VAULT_ADDRESS, VAULT_ABI, signer);

          providerRef.current = provider;
          vaultContractRef.current = vaultContract;

          await updateBalances(ethereum.selectedAddress);
        } catch (e) {
          console.error('Auto-connect failed:', e);
        }
      }
    };
    checkWallet();

    return () => {
      socket.disconnect();
    };
  }, [walletConnected]);

  const handleStart = async (demoMode: boolean) => {
    if (!demoMode && !walletConnected) {
      alert('Connect wallet for Real Play!');
      return;
    }

    if (!demoMode) {
      const success = await processBet(betAmount);
      if (!success) {
        return;
      }
    }

    setIsDemo(demoMode);
    setGameState(null);

    // 백엔드로 게임 시작 요청 (walletAddress 포함)
    socketRef.current?.emit('start_game', {
      betAmount,
      isDemo: demoMode,
      walletAddress: demoMode ? undefined : walletAddress
    });
  };

  const handleTileClick = (colIdx: number) => {
    if (!gameState || gameState.status !== 'PLAYING' || isAnimating) return;
    setIsAnimating(true);
    socketRef.current.emit('select_tile', colIdx);
  };

  const handleCashOut = () => {
    if (!gameState || gameState.status !== 'PLAYING' || gameState.currentLevel === 0) return;
    socketRef.current.emit('cash_out');
  };

  const shuffleRows = () => {
    if (gameState) return;

    // 2~7칸 사이의 랜덤한 칸 수를 25개 생성
    const tileCounts = Array(25).fill(0).map(() => Math.floor(Math.random() * 6) + 2);

    // Fisher-Yates 셔플 알고리즘으로 순서 섞기
    for (let i = tileCounts.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tileCounts[i], tileCounts[j]] = [tileCounts[j], tileCounts[i]];
    }

    setRowStructure(tileCounts);
    setMultipliers(generateMultipliers(tileCounts)); // 배율 재계산

    setTimeout(() => {
      const level0 = document.getElementById('game-row-0');
      if (level0 && scrollContainerRef.current) {
        level0.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, 100);
  };

  const renderRow = (rowIdx: number) => {
    const isActiveRow = gameState?.status === 'PLAYING' && gameState?.currentLevel === rowIdx;
    const isPassedRow = gameState?.currentLevel > rowIdx;
    const multiplier = multipliers[rowIdx];
    const tileCount = rowStructure[rowIdx];
    const tiles = Array.from({ length: tileCount }, (_, i) => i);

    let difficultyColor = 'text-plasma-accent';
    let difficultyBorder = 'border-plasma-accent/30';
    let difficultyShadow = 'shadow-[0_0_20px_rgba(0,255,157,0.15)]';

    if (rowIdx >= 8 && rowIdx < 14) {
      difficultyColor = 'text-yellow-400';
      difficultyBorder = 'border-yellow-400/30';
      difficultyShadow = 'shadow-[0_0_20px_rgba(250,204,21,0.15)]';
    } else if (rowIdx >= 14) {
      difficultyColor = 'text-plasma-danger';
      difficultyBorder = 'border-plasma-danger/30';
      difficultyShadow = 'shadow-[0_0_20px_rgba(255,42,109,0.15)]';
    }

    const themeColor = 'text-plasma-accent';
    const activeBorder = 'border-plasma-accent';
    const activeBg = 'bg-plasma-accent/10';
    const activeShadow = 'shadow-[0_0_40px_rgba(0,255,157,0.4)]';

    return (
      <div
        key={rowIdx}
        id={`game-row-${rowIdx}`}
        className={`relative flex items-center justify-center mb-2 transition-all duration-500 ${isActiveRow
          ? 'scale-110 z-30'
          : isPassedRow
            ? 'opacity-30 scale-90'
            : 'opacity-20 grayscale scale-85'
          }`}
      >
        <div className={`flex items-center gap-3 px-5 py-3 border-2 backdrop-blur-xl transition-all duration-300 rounded-lg ${isActiveRow
          ? `${activeBg} ${activeBorder} ${activeShadow}`
          : `bg-black/30 ${difficultyBorder} ${difficultyShadow}`
          }`}>

          <div className={`w-24 font-mono font-black text-xl text-right transition-all ${isActiveRow
            ? `${themeColor} animate-pulse text-2xl`
            : isPassedRow
              ? 'text-plasma-accent/50'
              : `${difficultyColor} text-sm`
            }`}>
            {multiplier.toFixed(2)}x
          </div>

          <div className="flex gap-2 justify-center">
            {tiles.map((colIdx) => {
              let content = null;
              let tileClass = "bg-black/40 border-gray-700 hover:border-gray-500";

              if (gameState) {
                const status = gameState.revealed?.[rowIdx]?.[colIdx];

                if (status === 1) {
                  content = <Gem className="text-plasma-accent w-7 h-7 animate-bounce" />;
                  tileClass = "bg-plasma-accent/20 border-plasma-accent shadow-[0_0_20px_rgba(0,255,157,0.5)]";
                } else if (status === 2) {
                  content = <Skull className="text-red-500 w-7 h-7 animate-ping" />;
                  tileClass = "bg-red-500/20 border-red-500 shadow-[0_0_25px_rgba(255,0,0,0.5)]";
                }
              }

              return (
                <button
                  key={colIdx}
                  onClick={() => isActiveRow && handleTileClick(colIdx)}
                  disabled={!isActiveRow}
                  className={`w-16 h-16 border-2 rounded-lg flex items-center justify-center transition-all duration-300 ${tileClass} ${isActiveRow
                    ? 'cursor-pointer hover:scale-110 hover:-translate-y-1 active:scale-95'
                    : 'cursor-not-allowed'
                    }`}
                >
                  {content}
                </button>
              );
            })}
          </div>

          <div className="w-10 flex justify-center">
            {isPassedRow ? (
              <div className="w-3 h-3 bg-plasma-accent rounded-full animate-pulse"></div>
            ) : isActiveRow ? (
              <ArrowUp className={`${themeColor} animate-bounce w-7 h-7`} />
            ) : (
              <Lock className="text-gray-600 w-5 h-5 opacity-30" />
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderRows = () => {
    const rowsUI = [];
    for (let i = ROWS - 1; i >= 0; i--) {
      rowsUI.push(renderRow(i));
    }
    return rowsUI;
  };

  return (
    <div className="w-full min-h-screen flex flex-col bg-black text-white overflow-hidden">
      <div className="fixed inset-0 bg-black"></div>
      <div className="fixed inset-0 opacity-20 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-green-500/20 via-transparent to-transparent pointer-events-none"></div>

      <div className="fixed inset-0 opacity-10" style={{
        backgroundImage: 'linear-gradient(rgba(0,255,157,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(0,255,157,0.05) 1px, transparent 1px)',
        backgroundSize: '50px 50px'
      }}></div>

      <div className="relative z-20 px-6 py-4 border-b border-gray-800 bg-black/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto flex justify-between items-center">
          <div className="flex-1 flex justify-start items-center gap-6">
            <h1 className="text-2xl font-black text-white"></h1>

            {walletConnected ? (
              <div className="flex items-center gap-4">
                <div className="px-4 py-2 bg-gray-900 rounded-lg border border-gray-700">
                  <div className="text-xs text-gray-400">Vault Balance</div>
                  <div className="text-lg font-bold text-plasma-accent">{parseFloat(vaultBalance).toFixed(4)} M</div>
                </div>
                <div className="px-4 py-2 bg-gray-900 rounded-lg border border-gray-700">
                  <div className="text-xs text-gray-400">Wallet</div>
                  <div className="text-sm font-mono text-white">{walletAddress.slice(0, 6)}...{walletAddress.slice(-4)}</div>
                </div>
              </div>
            ) : (
              <button
                onClick={connectWallet}
                className="px-6 py-2 bg-plasma-accent hover:bg-green-400 text-black font-bold rounded-lg transition-all flex items-center gap-2"
              >
                <Wallet size={20} />
                Connect Wallet
              </button>
            )}
          </div>

          <div className="flex-1 flex justify-center items-center gap-4">
            <h1 className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-plasma-accent to-white">
              MOREFUN
            </h1>
            {gameState && (
              <span className={`px-4 py-1.5 border font-mono text-sm font-bold rounded ${isDemo
                ? 'text-plasma-accent border-plasma-accent/50 bg-plasma-accent/10'
                : 'text-red-500 border-red-500/50 bg-red-500/10'
                }`}>
                {isDemo ? '🎓 DEMO' : '💎 REAL'}
              </span>
            )}
          </div>

          <div className="flex-1 flex justify-end items-center gap-4">
            {gameState?.status === 'BUSTED' && (
              <div className="text-red-500 font-black text-2xl animate-pulse">
                💀 BUSTED
              </div>
            )}

            {(gameState?.status === 'CASHED_OUT' || gameState?.status === 'WON') && (
              <div className="text-plasma-accent font-black text-2xl animate-bounce">
                🏆 +{gameState.profit.toFixed(4)} M
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 relative overflow-hidden">
        <div
          ref={scrollContainerRef}
          className="absolute inset-0 overflow-y-auto py-32 px-6"
          style={{ scrollBehavior: 'smooth' }}
        >
          <div className="max-w-5xl mx-auto min-h-full flex flex-col justify-end items-center space-y-2">
            {renderRows()}
          </div>
        </div>

        <div className="absolute top-0 left-0 w-full h-40 bg-gradient-to-b from-black via-black/60 to-transparent pointer-events-none z-10"></div>
        <div className="absolute bottom-0 left-0 w-full h-40 bg-gradient-to-t from-black via-black/60 to-transparent pointer-events-none z-10"></div>
      </div>

      <div className="relative z-20 px-6 py-6 border-t border-gray-800 bg-black/80 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto">
          {txPending && (
            <div className="mb-4 p-4 bg-yellow-500/20 border border-yellow-500 rounded-lg text-center">
              <div className="text-yellow-500 font-bold">⏳ Transaction Pending...</div>
              <div className="text-sm text-gray-400">Please wait for confirmation</div>
            </div>
          )}

          {gameState?.status === 'PLAYING' ? (
            <button
              onClick={handleCashOut}
              disabled={gameState.currentLevel === 0 || txPending}
              className={`w-full py-6 rounded-xl font-black text-4xl transition-all ${gameState.currentLevel > 0 && !txPending
                ? 'bg-plasma-accent hover:bg-green-400 text-black hover:scale-[1.02] shadow-[0_0_50px_rgba(0,255,157,0.5)]'
                : 'bg-gray-800 border border-gray-700 text-gray-600 cursor-not-allowed'
                }`}
            >
              {gameState.currentLevel > 0 ? `💰 CLAIM ${gameState.profit.toFixed(4)} M` : 'SELECT A TILE'}
            </button>
          ) : (
            <div className="flex gap-4 items-stretch">
              <div className="flex-1 bg-black px-6 py-4 border border-gray-700 rounded-xl flex items-center justify-between">
                <span className="text-gray-400 text-sm font-bold">WAGER</span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={betAmount}
                    onChange={(e) => setBetAmount(Math.max(1, Number(e.target.value)))}
                    className="bg-transparent text-right text-white font-mono font-black text-4xl w-32 outline-none"
                  />
                  <span className="text-plasma-accent text-3xl font-black">M</span>
                </div>
              </div>

              <button
                onClick={shuffleRows}
                disabled={txPending}
                className="w-16 bg-gray-900 hover:bg-gray-800 text-white font-bold border border-gray-700 rounded-xl transition-all flex items-center justify-center group"
                title="Shuffle Layout"
              >
                <Shuffle size={24} className="text-gray-400 group-hover:text-plasma-accent transition-colors" />
              </button>

              <button
                onClick={() => handleStart(true)}
                disabled={txPending}
                className="w-40 bg-gray-900 hover:bg-gray-800 text-white font-bold border border-gray-700 rounded-xl transition-all flex flex-col items-center justify-center gap-1 group"
              >
                {isDemo && gameState ? (
                  <>
                    <RefreshCw size={32} className="text-plasma-accent group-hover:rotate-180 transition-transform duration-500" />
                    <span className="text-sm text-plasma-accent font-bold">RETRY</span>
                  </>
                ) : (
                  <>
                    <GraduationCap size={32} className="text-plasma-accent" />
                    <span className="text-sm text-plasma-accent font-bold">DEMO</span>
                  </>
                )}
              </button>

              <button
                onClick={() => handleStart(false)}
                disabled={txPending}
                className="flex-1 bg-plasma-accent hover:bg-green-400 text-black font-black text-4xl rounded-xl shadow-[0_0_40px_rgba(0,255,157,0.5)] hover:shadow-[0_0_60px_rgba(0,255,157,0.7)] transition-all flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <PlayCircle size={40} />
                PLAY
              </button>
            </div>
          )}
        </div>
      </div>

      <style>{`
        .text-plasma-accent { color: #00ff9d; }
        .border-plasma-accent { border-color: #00ff9d; }
        .bg-plasma-accent { background-color: #00ff9d; }
        .text-plasma-danger { color: #ff2a6d; }
        .border-plasma-danger { border-color: #ff2a6d; }
        .bg-plasma-danger { background-color: #ff2a6d; }
        
        /* Hide scrollbar */
        div::-webkit-scrollbar { display: none; }
        div { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>

      <script src="https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.umd.min.js"></script>
    </div>
  );
}