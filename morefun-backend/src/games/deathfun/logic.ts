// [Game Configuration]
const ROWS = 25;
const ROW_STRUCTURE = [
  7, 7, 7, 7, // 1~4층
  6, 6, 6,    // 5~7층
  5, 5, 5,    // 8~10층
  4, 4, 4,    // 11~13층
  3, 3, 3,    // 14~16층
  4, 4, 4,    // 17~19층
  5, 5, 5,    // 20~22층
  6, 6,       // 23~24층
  7           // 25층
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


export interface DeathFunSession {
  id: string;
  userId: string;
  walletAddress?: string; // Player's wallet address for payments
  betAmount: number;
  currentMultiplier: number;
  currentLevel: number;
  grid: number[][];
  revealed: number[][];
  status: 'PLAYING' | 'CASHED_OUT' | 'BUSTED' | 'WON';
  profit: number;
  isDemo: boolean;
}

const sessions: Record<string, DeathFunSession> = {};

// 그리드 생성
const generateGrid = (): number[][] => {
  const grid: number[][] = [];
  for (let i = 0; i < ROWS; i++) {
    const colCount = ROW_STRUCTURE[i];
    const row = Array(colCount).fill(0);

    // 랜덤한 위치에 지뢰(1) 심기
    const bombPos = Math.floor(Math.random() * colCount);
    row[bombPos] = 1;
    grid.push(row);
  }
  return grid;
};

// 게임 시작
export const startGame = (userId: string, betAmount: number, isDemo: boolean = false, walletAddress?: string): DeathFunSession => {
  const session: DeathFunSession = {
    id: `df-${Date.now()}`,
    userId,
    walletAddress,
    betAmount,
    currentMultiplier: 1.0,
    currentLevel: 0,
    grid: generateGrid(),
    revealed: ROW_STRUCTURE.map(cols => Array(cols).fill(0)),
    status: 'PLAYING',
    profit: 0,
    isDemo
  };
  sessions[userId] = session;
  return session;
};

// 타일 선택
export const makeGuess = (userId: string, colIndex: number) => {
  const session = sessions[userId];
  if (!session || session.status !== 'PLAYING') return null;

  const level = session.currentLevel;
  if (level >= ROWS) return session;

  // 하우스 엣지 (데모 모드에서는 적용 안함)
  let isBomb = session.grid[level][colIndex] === 1;

  if (!isBomb && !session.isDemo) {
    const forcedLossChance = 0.10 + (level * 0.03);
    const randomVal = Math.random();

    if (randomVal < forcedLossChance) {
      const currentRow = session.grid[level];
      const actualBombIndex = currentRow.indexOf(1);

      if (actualBombIndex !== -1) {
        session.grid[level][actualBombIndex] = 0;
        session.grid[level][colIndex] = 1;
        isBomb = true;
      }
    }
  }

  if (isBomb) {
    session.status = 'BUSTED';
    session.profit = 0;
    session.revealed[level][colIndex] = 2;
  } else {
    session.revealed[level][colIndex] = 1;
    session.currentMultiplier = MULTIPLIERS[level];
    session.profit = session.betAmount * session.currentMultiplier;
    session.currentLevel++;

    if (session.currentLevel >= ROWS) {
      session.status = 'WON';
    }
  }

  return session;
};

// 익절
export const cashOut = (userId: string) => {
  const session = sessions[userId];
  if (!session || session.status !== 'PLAYING') return null;
  if (session.currentLevel === 0) return null;

  session.status = 'CASHED_OUT';
  return session;
};

// 클라이언트에게 보낼 데이터 정제
export const sanitizeSession = (session: DeathFunSession) => {
  const { grid, ...safeData } = session;

  if (session.status !== 'PLAYING') {
    return { ...safeData, grid };
  }

  return safeData;
};