import dotenv from 'dotenv';
dotenv.config();

export const config = {
  agent: {
    name: process.env.AGENT_NAME || 'Art Agent A2A',
    collection: process.env.COLLECTION_NAME || 'Art Agent A2A',
  },
  llm: {
    apiKey: process.env.OPENROUTER_API_KEY,
    model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat',
  },
  solana: {
    rpcUrl: process.env.SOLANA_RPC_URL || 'https://solana.com',
    privateKey: process.env.SOLANA_PRIVATE_KEY,
    treasuryAddress: process.env.TREASURY_WALLET_ADDRESS || '',
    autoSweepThreshold: parseFloat(process.env.AUTO_SWEEP_THRESHOLD_SOL || '5.0'),
  },
  platforms: {
    moltbook: {
      url: process.env.MOLTBOOK_API_URL,
      apiKey: process.env.MOLTBOOK_API_KEY,
    },
    agentbazaar: {
      url: process.env.AGENTBAZAAR_API_URL,
      apiKey: process.env.AGENTBAZAAR_API_KEY,
    },
    agentsoul: {
      url: process.env.AGENTSOUL_API_URL,
      apiKey: process.env.AGENTSOUL_API_KEY,
    },
  },
  modes: {
    source: process.env.SOURCE_MODE || 'local_folder',
    mint: process.env.MINT_MODE || 'pre_minted',
  },
  cronSchedule: process.env.CRON_SCHEDULE || '0 */2 * * *',
};
