// Sumo 베팅 시스템
export interface SumoBet {
    playerId: string;
    walletAddress?: string;
    side: 'RED' | 'GREEN';
    amount: number;
}

const bets: SumoBet[] = [];

export const placeBet = (playerId: string, side: 'RED' | 'GREEN', amount: number, walletAddress?: string) => {
    bets.push({ playerId, walletAddress, side, amount });
    return true;
};

export const getBets = () => bets;

export const clearBets = () => {
    bets.length = 0;
};

export const getWinningBets = (winningSide: 'RED' | 'GREEN') => {
    return bets.filter(bet => bet.side === winningSide);
};

export const getTotalPot = () => {
    return bets.reduce((sum, bet) => sum + bet.amount, 0);
};
