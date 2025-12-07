import { ethers } from 'ethers';

// Admin wallet address to receive entry fees
const ADMIN_WALLET_ADDRESS = '0x879D532D822ef7e3154003eda8be7a999c2A4De9';

// Chain configuration
const CHAIN_CONFIG = {
    chainId: 43522,
    chainIdHex: '0xAA02',
    chainName: 'Insectarium Testnet',
    rpcUrl: 'https://rpc.insectarium.memecore.net',
    symbol: 'M',
};

export class ContractService {
    /**
     * Ensure the wallet is on the correct network
     */
    static async ensureCorrectNetwork(): Promise<boolean> {
        if (!window.ethereum) return false;

        try {
            const chainId = await window.ethereum.request({ method: 'eth_chainId' });

            if (chainId !== CHAIN_CONFIG.chainIdHex) {
                try {
                    await window.ethereum.request({
                        method: 'wallet_switchEthereumChain',
                        params: [{ chainId: CHAIN_CONFIG.chainIdHex }],
                    });
                } catch (switchError: any) {
                    if (switchError.code === 4902) {
                        await window.ethereum.request({
                            method: 'wallet_addEthereumChain',
                            params: [{
                                chainId: CHAIN_CONFIG.chainIdHex,
                                chainName: CHAIN_CONFIG.chainName,
                                rpcUrls: [CHAIN_CONFIG.rpcUrl],
                                nativeCurrency: {
                                    name: CHAIN_CONFIG.symbol,
                                    symbol: CHAIN_CONFIG.symbol,
                                    decimals: 18,
                                },
                            }],
                        });
                    } else {
                        throw switchError;
                    }
                }
            }
            return true;
        } catch (error) {
            console.error('Network switch error:', error);
            return false;
        }
    }

    /**
     * Send M tokens as entry fee to admin wallet
     * @param amount - Amount in M tokens
     * @returns Transaction hash
     */
    static async sendEntryFee(amount: number): Promise<string> {
        if (!window.ethereum) {
            throw new Error('No wallet found');
        }

        try {
            const networkOk = await this.ensureCorrectNetwork();
            if (!networkOk) {
                throw new Error('Failed to switch network');
            }

            const provider = new ethers.BrowserProvider(window.ethereum);
            const signer = await provider.getSigner();
            const amountWei = ethers.parseEther(amount.toString());

            console.log(`[ContractService] Sending ${amount} M to ${ADMIN_WALLET_ADDRESS}`);

            const tx = await signer.sendTransaction({
                to: ADMIN_WALLET_ADDRESS,
                value: amountWei,
            });

            console.log(`[ContractService] TX sent: ${tx.hash}`);
            await tx.wait();
            console.log(`[ContractService] TX confirmed`);

            return tx.hash;
        } catch (error: any) {
            console.error('[ContractService] Send failed:', error);
            if (error.code === 'ACTION_REJECTED' || error.code === 4001) {
                throw new Error('Transaction rejected by user');
            }
            throw new Error(`Failed to send entry fee: ${error.message}`);
        }
    }

    /**
     * Get user's M balance
     * @param address - User's wallet address
     * @returns Balance in M tokens (formatted)
     */
    static async getBalance(address: string): Promise<string> {
        try {
            const provider = new ethers.JsonRpcProvider(CHAIN_CONFIG.rpcUrl);
            const balance = await provider.getBalance(address);
            return ethers.formatEther(balance);
        } catch (error) {
            console.error('[ContractService] Get balance failed:', error);
            return '0';
        }
    }
}

// Export for easy use
export const sendEntryFee = ContractService.sendEntryFee.bind(ContractService);
export const getBalance = ContractService.getBalance.bind(ContractService);
