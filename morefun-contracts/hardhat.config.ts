import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: false,
      },
    },
  },
  networks: {
    insectarium: {
      url: "https://rpc.insectarium.memecore.net",
      chainId: 43522,
    },
  },
  etherscan: {
    apiKey: {
      insectarium: "no-api-key-needed",
    },
    customChains: [
      {
        network: "insectarium",
        chainId: 43522,
        urls: {
          apiURL: "https://insectarium.blockscout.memecore.com/api",
          browserURL: "https://insectarium.blockscout.memecore.com",
        },
      },
    ],
  },
};

export default config;
