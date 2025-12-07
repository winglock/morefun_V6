import { ethers } from "ethers";

const VAULT_ABI = [
    "function deposit() external payable",
    "function withdraw(uint256 amount) external",
    "function getBalance() external view returns (uint256)",
    "function getBalanceOf(address user) external view returns (uint256)",
    "function getContractBalance() external view returns (uint256)",
    "event Deposit(address indexed user, uint256 amount)",
    "event Withdraw(address indexed user, uint256 amount)"
];

export class VaultService {
    private provider: ethers.JsonRpcProvider;
    private signer: ethers.Wallet;
    private vaultContract: ethers.Contract;
    private vaultAddress: string;

    constructor(rpcUrl: string, privateKey: string, vaultAddress: string) {
        this.provider = new ethers.JsonRpcProvider(rpcUrl);
        this.signer = new ethers.Wallet(privateKey, this.provider);
        this.vaultAddress = vaultAddress;
        this.vaultContract = new ethers.Contract(vaultAddress, VAULT_ABI, this.signer);
    }

    /**
     * Pay winnings to a player
     * @param playerAddress - Player's wallet address
     * @param amount - Amount in M tokens (will be converted to wei)
     * @returns Transaction hash
     */
    async payWinnings(playerAddress: string, amount: number): Promise<string> {
        try {
            console.log(`[VaultService] Paying ${amount} M to ${playerAddress}`);

            const amountWei = ethers.parseEther(amount.toString());

            // First, deposit the amount to the vault (from admin wallet)
            const depositTx = await this.vaultContract.deposit({ value: amountWei });
            console.log(`[VaultService] Deposit tx sent: ${depositTx.hash}`);
            await depositTx.wait();
            console.log(`[VaultService] Deposit confirmed`);

            // Then withdraw to the player's address
            // Note: This requires the vault contract to support withdrawing to a specific address
            // If your contract only supports withdraw to msg.sender, we need to send directly

            // Alternative: Send directly from admin wallet
            const tx = await this.signer.sendTransaction({
                to: playerAddress,
                value: amountWei
            });

            console.log(`[VaultService] Payment tx sent: ${tx.hash}`);
            await tx.wait();
            console.log(`[VaultService] Payment confirmed`);

            return tx.hash;
        } catch (error: any) {
            console.error(`[VaultService] Payment failed:`, error);
            throw new Error(`Failed to pay winnings: ${error.message}`);
        }
    }

    /**
     * Get the vault contract balance
     */
    async getContractBalance(): Promise<string> {
        try {
            const balance = await this.vaultContract.getContractBalance();
            return ethers.formatEther(balance);
        } catch (error: any) {
            console.error(`[VaultService] Failed to get balance:`, error);
            return "0";
        }
    }

    /**
     * Get admin wallet balance
     */
    async getAdminBalance(): Promise<string> {
        try {
            const balance = await this.provider.getBalance(this.signer.address);
            return ethers.formatEther(balance);
        } catch (error: any) {
            console.error(`[VaultService] Failed to get admin balance:`, error);
            return "0";
        }
    }

    /**
     * Get admin wallet address
     */
    getAdminAddress(): string {
        return this.signer.address;
    }

    /**
     * Deposit funds to vault from admin wallet
     */
    async depositToVault(amount: number): Promise<string> {
        try {
            const amountWei = ethers.parseEther(amount.toString());
            const tx = await this.vaultContract.deposit({ value: amountWei });
            console.log(`[VaultService] Admin deposit tx: ${tx.hash}`);
            await tx.wait();
            return tx.hash;
        } catch (error: any) {
            console.error(`[VaultService] Deposit failed:`, error);
            throw new Error(`Failed to deposit: ${error.message}`);
        }
    }
}
