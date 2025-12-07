// Rekt Race 베팅 시스템
export interface RektBet {
    playerId: string;
    walletAddress?: string;
    amount: number;
    placedAt: number; // timestamp
}

const bets: Map<string, RektBet> = new Map();

export const placeBet = (playerId: string, amount: number, walletAddress?: string): boolean => {
    if (bets.has(playerId)) {
        return false; // Already placed a bet
    }

    bets.set(playerId, {
        playerId,
        walletAddress,
        amount,
        placedAt: Date.now()
    });

    return true;
};

export const getBet = (playerId: string): RektBet | undefined => {
    return bets.get(playerId);
};

export const getAllBets = (): RektBet[] => {
    return Array.from(bets.values());
};

export const removeBet = (playerId: string): void => {
    bets.delete(playerId);
};

export const clearBets = (): void => {
    bets.clear();
};

export const getTotalPot = (): number => {
    return Array.from(bets.values()).reduce((sum, bet) => sum + bet.amount, 0);
};

export const getParticipantCount = (): number => {
    return bets.size;
};
