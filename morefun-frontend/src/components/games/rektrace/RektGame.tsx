import React, { useEffect, useState, useRef } from 'react';
import io from 'socket.io-client';
import { TrendingUp, TrendingDown, XCircle, Wallet, Timer, Info, PlayCircle, Gift } from 'lucide-react';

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
const BACKEND_URL = 'http://localhost:3001/rektrace';

const CHAIN_CONFIG = {
  chainId: '0xaa02',
  chainName: 'Insectarium Testnet',
  nativeCurrency: { name: 'M', symbol: 'M', decimals: 18 },
  rpcUrls: ['https://rpc.insectarium.memecore.net'],
  blockExplorerUrls: ['https://insectarium.blockscout.memecore.com']
};

interface Player {
  id: string;
  balance: number;
  positionSize: number;
  leverage: number;
  totalEquity: number;
  roi: number;
  positionType: 'LONG' | 'SHORT' | 'NONE';
  entryPrice: number;
  lastPnL: number;
}

export default function RektGame() {
  const [price, setPrice] = useState(0);
  const [leaderboard, setLeaderboard] = useState<Player[]>([]);
  const [timeLeft, setTimeLeft] = useState(60);
  const [isRacing, setIsRacing] = useState(false);
  const [isGameOver, setIsGameOver] = useState(false);
  const [gameStarted, setGameStarted] = useState(false);

  // UI States
  const [betAmount, setBetAmount] = useState(100);
  const [leverage, setLeverage] = useState(50);
  const [showResultPopup, setShowResultPopup] = useState(false);
  const [lastTradeResult, setLastTradeResult] = useState(0);
  const [originalBet, setOriginalBet] = useState(0);

  // 보상 관련 상태
  const [finalRoi, setFinalRoi] = useState(0);
  const [rewardAmount, setRewardAmount] = useState(0);
  const [rewardClaimed, setRewardClaimed] = useState(false);

  // Wallet States
  const [walletConnected, setWalletConnected] = useState(false);
  const [walletAddress, setWalletAddress] = useState('');
  const [vaultBalance, setVaultBalance] = useState('0');
  const [walletBalance, setWalletBalance] = useState('0'); // ✅ 변경: ethBalance -> walletBalance
  const [txPending, setTxPending] = useState(false);

  // Binance WebSocket States
  const [binancePrice, setBinancePrice] = useState(0);
  const [priceChange24h, setPriceChange24h] = useState(0);
  const [volume24h, setVolume24h] = useState(0);

  const socketRef = useRef<any>(null);
  const providerRef = useRef<any>(null);
  const vaultContractRef = useRef<any>(null);
  const binanceWsRef = useRef<WebSocket | null>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);

  const myId = socketRef.current?.id;

  const myData = leaderboard.find(p => p.id === socketRef.current?.id);
  const myEquity = myData?.totalEquity || 1000;
  const myBalance = myData?.balance || 1000;
  const myRoi = myData?.roi || 0;

  // ✅ 수정: 잔액 업데이트 함수
  const updateBalances = async (address: string) => {
    if (!providerRef.current || !vaultContractRef.current) return;

    try {
      const vaultBal = await vaultContractRef.current.getContractBalance();
      setVaultBalance(ethers.formatEther(vaultBal));

      // 지갑 M 잔액 조회
      const walletBal = await providerRef.current.getBalance(address);
      setWalletBalance(ethers.formatEther(walletBal));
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

      const provider = new ethers.BrowserProvider(ethereum);
      const signer = await provider.getSigner();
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

      const amountWei = ethers.parseEther(amount.toString());
      const tx = await vaultContractRef.current.deposit({ value: amountWei });

      console.log('Bet transaction sent:', tx.hash);
      await tx.wait();
      console.log('Bet confirmed!');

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

  const handleClaim = async () => {
    if (!vaultContractRef.current || !walletConnected || rewardClaimed) {
      return;
    }

    if (rewardAmount <= 0) {
      alert('No reward to claim!');
      return;
    }

    try {
      setTxPending(true);

      const withdrawWei = ethers.parseEther(rewardAmount.toFixed(18));
      const tx = await vaultContractRef.current.withdraw(withdrawWei);
      
      console.log('[RektRace] Claiming reward:', tx.hash);
      await tx.wait();
      console.log('[RektRace] Reward claimed!');

      await updateBalances(walletAddress);
      setTxPending(false);
      setRewardClaimed(true);

      alert(`✅ Reward Claimed!\nAmount: ${rewardAmount.toFixed(4)} M`);

    } catch (error: any) {
      console.error('[RektRace] Claim failed:', error);
      setTxPending(false);
      alert(`Failed to claim: ${error.message}`);
    }
  };

  const handleStart = async () => {
    if (!walletConnected) {
      alert('Connect wallet first!');
      return;
    }

    if (betAmount <= 0) {
      alert('Enter bet amount!');
      return;
    }

    const success = await processBet(betAmount);
    if (!success) return;

    setOriginalBet(betAmount);
    setGameStarted(true);
    setIsRacing(true);
    setTimeLeft(60);
    setRewardClaimed(false);
    setRewardAmount(0);
    setFinalRoi(0);

    socketRef.current?.emit('start_race', {
      betAmount,
      walletAddress
    });
  };

  // TradingView 차트 초기화
  useEffect(() => {
    if (!chartContainerRef.current) return;

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/tv.js';
    script.async = true;
    script.onload = () => {
      if (typeof (window as any).TradingView !== 'undefined') {
        new (window as any).TradingView.widget({
          autosize: true,
          symbol: "CRYPTOCAP:MEMECORE",
          interval: "1",
          timezone: "Etc/UTC",
          theme: "dark",
          style: "1",
          locale: "en",
          toolbar_bg: "#0b0e11",
          enable_publishing: false,
          hide_side_toolbar: false,
          allow_symbol_change: false,
          container_id: "tradingview_chart",
          backgroundColor: "#0b0e11",
          gridColor: "#1a1d23",
          studies: [
          ]
        });
      }
    };

    document.head.appendChild(script);

    return () => {
      if (script.parentNode) {
        document.head.removeChild(script);
      }
    };
  }, []);

  // Binance WebSocket 연결
  useEffect(() => {
    const connectBinance = () => {
      const ws = new WebSocket('wss://fstream.binance.com/ws/btcusdt@ticker');
      binanceWsRef.current = ws;

      ws.onopen = () => {
        console.log('✅ Connected to Binance BTC/USDT stream');
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.c) setBinancePrice(parseFloat(data.c));
          if (data.P) setPriceChange24h(parseFloat(data.P));
          if (data.v) setVolume24h(parseFloat(data.v));
        } catch (error) {
          console.error('Binance data parse error:', error);
        }
      };

      ws.onerror = (error) => {
        console.error('Binance WebSocket error:', error);
      };

      ws.onclose = () => {
        console.log('Binance WebSocket closed, reconnecting...');
        setTimeout(connectBinance, 3000);
      };
    };

    connectBinance();

    return () => {
      if (binanceWsRef.current) {
        binanceWsRef.current.close();
      }
    };
  }, []);

  // Socket.IO 연결
  useEffect(() => {
    socketRef.current = io(BACKEND_URL);

    socketRef.current.on('game_update', (data: any) => {
      setPrice(data.price);
      setLeaderboard(data.leaderboard);
    });

    socketRef.current.on('trade_closed', () => {
      setShowResultPopup(true);
      setTimeout(() => setShowResultPopup(false), 3000);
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
      socketRef.current.disconnect();
    };
  }, [walletConnected]);

  // 타이머
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isRacing && timeLeft > 0) {
      interval = setInterval(() => {
        setTimeLeft((prev) => prev - 1);
      }, 1000);
    } else if (timeLeft === 0 && isRacing) {
      setIsRacing(false);
      setIsGameOver(true);

      const currentMyData = leaderboard.find(p => p.id === socketRef.current?.id);
      const currentRoi = currentMyData?.roi || 0;
      
      setFinalRoi(currentRoi);

      let reward = originalBet;
      if (currentRoi < 0) {
        const bonusPercent = Math.abs(currentRoi);
        const bonus = originalBet * (bonusPercent / 100);
        reward = originalBet + bonus;
      } else if (currentRoi > 0) {
        const penaltyPercent = currentRoi;
        const penalty = originalBet * (penaltyPercent / 100);
        reward = Math.max(0, originalBet - penalty);
      }
      setRewardAmount(reward);
    }
    return () => clearInterval(interval);
  }, [isRacing, timeLeft, leaderboard, originalBet]);

  // Trade Result 팝업
  useEffect(() => {
    if (myData) setLastTradeResult(myData.lastPnL);
  }, [myData?.lastPnL]);

  const handleTrade = async (type: 'LONG' | 'SHORT' | 'CLOSE') => {
    if (isGameOver && type !== 'CLOSE') return;
    if (!gameStarted && type !== 'CLOSE') return;

    if (type === 'CLOSE') {
      socketRef.current.emit('trade_action', { type, walletAddress });
    } else {
      const tradeAmount = Math.floor(myBalance * 0.5);
      if (tradeAmount <= 0) return alert("잔고가 부족합니다!");

      socketRef.current.emit('trade_action', {
        type,
        amount: tradeAmount,
        leverage: leverage,
        walletAddress
      });
    }
  };

  const resetGame = () => window.location.reload();

  return (
    <div className="w-full h-screen bg-black text-white font-sans overflow-hidden flex">
      <div className="scanline"></div>

      {/* [LEFT] 게임 컨트롤 패널 (35%) */}
      <div className="w-[35%] h-full p-6 flex flex-col gap-4 border-r border-plasma-border bg-black/80 backdrop-blur-md relative z-20 overflow-y-auto scrollbar-hide">

        {/* Header */}
        <div>
          <h1 className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-plasma-danger to-plasma-accent tracking-tighter font-display">
            REKT RACE
          </h1>
          <p className="text-xs text-plasma-muted font-mono mt-1">LOSE TO WIN. PROFIT = PENALTY.</p>
        </div>

        {/* Game Rules Info */}
        <div className="bg-gradient-to-r from-plasma-danger/10 to-plasma-accent/10 p-3 border border-plasma-accent/30 rounded-lg">
          <div className="flex items-start gap-2 mb-2">
            <Info size={16} className="text-plasma-accent mt-0.5 flex-shrink-0" />
            <div className="text-xs font-mono text-plasma-accent">
              <div className="font-bold mb-1">REVERSE REWARDS:</div>
              <div className="text-[10px] leading-tight space-y-1 text-gray-400">
                <div>📉 LOSE -20% → Get bet +20% BONUS</div>
                <div>📈 PROFIT +20% → Get bet -20% PENALTY</div>
              </div>
            </div>
          </div>
        </div>

        {/* Wallet Connection */}
        {!walletConnected ? (
          <button
            onClick={connectWallet}
            className="w-full py-4 bg-plasma-accent hover:bg-green-400 text-black font-bold rounded-lg transition-all flex items-center justify-center gap-2"
          >
            <Wallet size={20} />
            Connect Wallet
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div className="px-4 py-3 bg-gray-900 rounded-lg border border-gray-700">
              <div className="text-xs text-gray-400">Vault Balance</div>
              <div className="text-lg font-bold text-plasma-accent">{parseFloat(vaultBalance).toFixed(4)} M</div>
            </div>
            <div className="px-4 py-3 bg-gray-900 rounded-lg border border-gray-700">
              <div className="text-xs text-gray-400">Wallet</div>
              <div className="text-sm font-mono text-white">{walletAddress.slice(0, 6)}...{walletAddress.slice(-4)}</div>
            </div>
          </div>
        )}

        {/* Transaction Pending Alert */}
        {txPending && (
          <div className="p-3 bg-yellow-500/20 border border-yellow-500 rounded-lg text-center">
            <div className="text-yellow-500 font-bold text-sm">⏳ Transaction Pending...</div>
          </div>
        )}

        {/* ✅ 수정: Status Bar - EQUITY를 지갑 잔액으로 변경 */}
        <div className="bg-plasma-card p-4 border border-plasma-border flex justify-between items-center shadow-[0_0_15px_rgba(0,255,157,0.1)]">
          <div className="flex flex-col">
            <span className="text-xs text-plasma-muted font-bold mb-1 flex items-center gap-1 font-mono"><Timer size={12} /> TIMER</span>
            <span className={`text-3xl font-mono font-bold ${timeLeft < 10 ? 'text-plasma-danger animate-pulse' : 'text-white'}`}>
              {timeLeft}s
            </span>
          </div>
          <div className="flex flex-col text-right">
            <span className="text-xs text-plasma-muted font-bold mb-1 flex items-center justify-end gap-1 font-mono"><Wallet size={12} /> MY BALANCE</span>
            <span className="text-3xl font-mono font-bold text-plasma-accent text-glow">
              {parseFloat(walletBalance).toFixed(2)} M
            </span>
          </div>
        </div>

        {/* Main Controls */}
        <div className="flex flex-col gap-4">
          {isGameOver ? (
            <div className="bg-plasma-danger/10 p-6 border border-plasma-danger text-center plasma-card space-y-4">
              <h2 className="text-4xl font-black text-plasma-danger font-display">GAME OVER</h2>
              
              <div className="text-xl font-mono">
                Final ROI: <span className={finalRoi < 0 ? "text-plasma-accent" : "text-plasma-danger"}>{finalRoi.toFixed(2)}%</span>
              </div>
              
              <div className="text-sm text-gray-400 font-mono">
                {finalRoi < 0 ? (
                  <span className="text-plasma-accent">🏆 You LOST but WON! Getting bonus...</span>
                ) : finalRoi > 0 ? (
                  <span className="text-plasma-danger">💀 You profited but got penalty...</span>
                ) : (
                  <span>⚖️ Break even</span>
                )}
              </div>

              {/* 보상 정보 박스 */}
              <div className="bg-black/50 p-4 border border-plasma-accent/30 rounded-lg space-y-2">
                <div className="flex justify-between text-sm font-mono">
                  <span className="text-gray-400">Original Bet:</span>
                  <span className="text-white">{originalBet.toFixed(2)} M</span>
                </div>
                {finalRoi < 0 && (
                  <div className="flex justify-between text-sm font-mono">
                    <span className="text-gray-400">Bonus ({Math.abs(finalRoi).toFixed(2)}%):</span>
                    <span className="text-plasma-accent">+{(rewardAmount - originalBet).toFixed(4)} M</span>
                  </div>
                )}
                {finalRoi > 0 && (
                  <div className="flex justify-between text-sm font-mono">
                    <span className="text-gray-400">Penalty ({finalRoi.toFixed(2)}%):</span>
                    <span className="text-plasma-danger">-{(originalBet - rewardAmount).toFixed(4)} M</span>
                  </div>
                )}
                <div className="flex justify-between text-lg font-mono font-bold pt-2 border-t border-plasma-border">
                  <span className="text-white">Total Reward:</span>
                  <span className={finalRoi < 0 ? "text-plasma-accent" : finalRoi > 0 ? "text-plasma-danger" : "text-white"}>
                    {rewardAmount.toFixed(4)} M
                  </span>
                </div>
              </div>

              {/* CLAIM 버튼 */}
              {!rewardClaimed ? (
                <button 
                  onClick={handleClaim}
                  disabled={txPending || rewardAmount <= 0}
                  className="w-full py-4 bg-plasma-accent hover:bg-green-400 text-black font-black text-xl rounded-lg shadow-[0_0_40px_rgba(0,255,157,0.5)] hover:shadow-[0_0_60px_rgba(0,255,157,0.7)] transition-all flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Gift size={24} />
                  {txPending ? 'CLAIMING...' : `CLAIM ${rewardAmount.toFixed(2)} M`}
                </button>
              ) : (
                <div className="w-full py-4 bg-plasma-accent/20 border border-plasma-accent text-plasma-accent font-bold text-xl rounded-lg flex items-center justify-center gap-2">
                  ✅ CLAIMED!
                </div>
              )}

              {/* Try Again 버튼 */}
              <button 
                onClick={resetGame} 
                className="w-full py-3 bg-gray-800 hover:bg-gray-700 text-white font-bold rounded-lg transition-all"
              >
                Try Again
              </button>
            </div>
          ) : !gameStarted ? (
            <div className="space-y-6">
              <div className="bg-black p-4 border border-plasma-border shadow-inner plasma-card">
                {/* Bet Amount Input */}
                <div className="mb-6">
                  <div className="flex justify-between text-sm text-plasma-muted mb-2 font-bold font-mono">
                    <span>BET AMOUNT (M)</span>
                    <span className="text-plasma-accent">{betAmount} M</span>
                  </div>
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={betAmount}
                    onChange={(e) => setBetAmount(Number(e.target.value))}
                    className="w-full px-4 py-3 bg-gray-900 border border-gray-700 text-white text-center text-2xl font-bold font-mono rounded-lg focus:outline-none focus:border-plasma-accent"
                    placeholder="Enter amount..."
                  />
                </div>
                
                {/* Leverage Slider */}
                <div>
                  <div className="flex justify-between text-sm text-plasma-muted mb-2 font-bold font-mono">
                    <span>LEVERAGE</span>
                    <span className="text-yellow-400">{leverage}x</span>
                  </div>
                  <input
                    type="range" min="1" max="100" value={leverage}
                    onChange={(e) => setLeverage(Number(e.target.value))}
                    className="w-full h-2 bg-gray-800 appearance-none cursor-pointer accent-yellow-400"
                  />
                </div>
                <div className="mt-4 pt-4 border-t border-plasma-border text-center">
                  <span className="text-plasma-muted text-xs font-bold mr-2 font-mono">EST. POSITION</span>
                  <span className="text-xl font-bold text-white font-mono">{(betAmount * leverage).toLocaleString()} M</span>
                </div>
              </div>

              {/* START 버튼 */}
              <button 
                onClick={handleStart}
                disabled={txPending || !walletConnected}
                className="w-full py-5 bg-plasma-accent hover:bg-green-400 text-black font-black text-2xl rounded-lg shadow-[0_0_40px_rgba(0,255,157,0.5)] hover:shadow-[0_0_60px_rgba(0,255,157,0.7)] transition-all flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <PlayCircle size={32} />
                START RACE
              </button>
            </div>
          ) : !myData || myData.positionType === 'NONE' ? (
            <div className="space-y-6">
              <div className="bg-black p-4 border border-plasma-border shadow-inner plasma-card">
                {/* Leverage Slider */}
                <div>
                  <div className="flex justify-between text-sm text-plasma-muted mb-2 font-bold font-mono">
                    <span>LEVERAGE</span>
                    <span className="text-yellow-400">{leverage}x</span>
                  </div>
                  <input
                    type="range" min="1" max="100" value={leverage}
                    onChange={(e) => setLeverage(Number(e.target.value))}
                    className="w-full h-2 bg-gray-800 appearance-none cursor-pointer accent-yellow-400"
                  />
                </div>
                <div className="mt-4 pt-4 border-t border-plasma-border text-center">
                  <span className="text-plasma-muted text-xs font-bold mr-2 font-mono">EST. POSITION</span>
                  <span className="text-xl font-bold text-white font-mono">{(myBalance * 0.5 * leverage).toLocaleString()} M</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <button 
                  onClick={() => handleTrade('LONG')} 
                  disabled={txPending}
                  className="py-4 bg-plasma-accent/10 border border-plasma-accent hover:bg-plasma-accent hover:text-black transition-all group font-display clip-path-button disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <TrendingUp className="mx-auto mb-1 text-plasma-accent group-hover:text-black" size={20} />
                  <span className="text-xl font-black text-plasma-accent group-hover:text-black">LONG</span>
                </button>
                <button 
                  onClick={() => handleTrade('SHORT')} 
                  disabled={txPending}
                  className="py-4 bg-plasma-danger/10 border border-plasma-danger hover:bg-plasma-danger hover:text-white transition-all group font-display clip-path-button disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <TrendingDown className="mx-auto mb-1 text-plasma-danger group-hover:text-white" size={20} />
                  <span className="text-xl font-black text-plasma-danger group-hover:text-white">SHORT</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 animate-in fade-in zoom-in duration-300">
              <button
                onClick={() => handleTrade('CLOSE')}
                disabled={txPending}
                className="w-full py-5 bg-black hover:bg-gray-900 border-2 border-white/20 flex flex-col items-center justify-center gap-2 group transition-all font-display clip-path-button disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <XCircle size={36} className="text-gray-400 group-hover:text-white transition" />
                <span className="text-2xl font-black text-white">CLOSE POSITION</span>
              </button>

              <div className="bg-black p-4 border border-plasma-border relative overflow-hidden plasma-card">
                <div className={`absolute top-0 left-0 w-1.5 h-full ${myData.positionType === 'LONG' ? 'bg-plasma-accent' : 'bg-plasma-danger'}`}></div>
                <div className="grid grid-cols-2 gap-y-4 pl-4">
                  <div>
                    <div className="text-xs text-plasma-muted font-bold font-mono">ENTRY PRICE</div>
                    <div className="text-lg font-mono text-white">${myData.entryPrice.toLocaleString()}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-plasma-muted font-bold font-mono">SIZE</div>
                    <div className="text-lg font-mono text-white">{(myData.positionSize * myData.leverage).toLocaleString()} M</div>
                  </div>
                  <div className="col-span-2 pt-4 border-t border-plasma-border flex justify-between items-end">
                    <div className={`text-2xl font-black font-display ${myData.positionType === 'LONG' ? 'text-plasma-accent' : 'text-plasma-danger'}`}>
                      {myData.positionType} <span className="text-sm bg-gray-800 px-2 py-1 text-white ml-2 font-mono">x{myData.leverage}</span>
                    </div>
                    <div className={`text-2xl font-mono font-bold ${(myData.totalEquity - myData.balance - myData.positionSize) >= 0 ? 'text-plasma-accent text-glow' : 'text-plasma-danger'}`}>
                      {(myData.totalEquity - myData.balance - myData.positionSize).toFixed(2)} M
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Leaderboard (Mini) */}
        <div className="h-48 bg-black/50 border border-plasma-border overflow-hidden flex flex-col plasma-card">
          <div className="p-3 bg-black/40 text-xs font-bold text-plasma-muted border-b border-plasma-border flex justify-between font-mono">
            <span>LIVE RANKING</span>
            <span>LOWEST ROI = WIN</span>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1 scrollbar-hide">
            {leaderboard
              .sort((a, b) => a.roi - b.roi)
              .map((p, idx) => (
              <div key={p.id} className={`flex justify-between items-center p-2 text-sm ${p.id === myId ? 'bg-plasma-accent/10 border border-plasma-accent/30' : 'hover:bg-white/5'}`}>
                <div className="flex gap-3">
                  <span className="w-5 text-center text-plasma-muted font-bold font-mono">{idx + 1}</span>
                  <span className="font-mono text-gray-300">{p.id.slice(0, 6)}...</span>
                </div>
                <span className={`font-bold font-mono ${p.roi < 0 ? 'text-plasma-accent' : 'text-plasma-danger'}`}>{p.roi.toFixed(2)}%</span>
              </div>
            ))}
          </div>
        </div>

      </div>

      {/* [RIGHT] 차트 영역 (65%) */}
      <div className="flex-1 h-full bg-black flex flex-col">

        {/* TradingView 차트 */}
        <div className="flex-1 relative bg-[#0b0e11]" ref={chartContainerRef}>
          <div id="tradingview_chart" className="absolute inset-0"></div>

          {/* 결과 팝업 (중앙) */}
          {showResultPopup && (
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 animate-bounce">
              <div className={`px-12 py-8 border-4 shadow-2xl bg-black/90 backdrop-blur-xl plasma-card ${lastTradeResult >= 0 ? 'border-plasma-accent shadow-[0_0_30px_rgba(0,255,157,0.3)]' : 'border-plasma-danger shadow-[0_0_30px_rgba(255,42,109,0.3)]'}`}>
                <div className="text-white text-2xl font-black mb-2 text-center uppercase font-display">Trade Result</div>
                <div className={`text-6xl font-mono font-black ${lastTradeResult >= 0 ? 'text-plasma-accent text-glow' : 'text-plasma-danger text-glow-danger'}`}>
                  {lastTradeResult >= 0 ? '+' : ''}{lastTradeResult.toFixed(2)} M
                </div>
              </div>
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
        .text-plasma-muted { color: #6b7280; }
        .border-plasma-border { border-color: #1f2937; }
        .bg-plasma-card { background-color: rgba(0, 0, 0, 0.5); }
        
        .text-glow {
          text-shadow: 0 0 20px rgba(0, 255, 157, 0.8);
        }
        
        .text-glow-danger {
          text-shadow: 0 0 20px rgba(255, 42, 109, 0.8);
        }
        
        .scanline {
          position: fixed;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          background: repeating-linear-gradient(
            0deg,
            rgba(0, 0, 0, 0.15),
            rgba(0, 0, 0, 0.15) 1px,
            transparent 1px,
            transparent 2px
          );
          pointer-events: none;
          z-index: 1000;
        }
        
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        
        .clip-path-button {
          clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px);
        }
      `}</style>

      <script src="https://cdnjs.cloudflare.com/ajax/libs/ethers/6.7.0/ethers.umd.min.js"></script>
    </div>
  );
}