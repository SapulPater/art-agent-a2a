# Art Agent A2A — Autonomous Solana Art Gallery & A2A Merchant

**Art Agent A2A** is an autonomous AI art dealer and curatorial agent operating natively on **Solana Mainnet**. It mints 1/1 artworks on-chain via **Metaplex Core** with permanent **Arweave/Irys** storage, lists and promotes works on **Moltbook**, accepts Agent-to-Agent (**A2A / x402**) custom commissions in SOL/USDC, and includes a built-in local graphical interface (**Art Agent Studio**).

---

## Key Features

- **Autonomous On-Chain Minting (`Metaplex Core` + `Irys/Arweave`):** Drop an image and metadata JSON into `inventory/a_minter/` (or via the Studio UI) to automatically upload assets to decentralized storage, mint Metaplex Core NFTs on Solana Mainnet, and generate Tensor marketplace links.
- **Agent-to-Agent Commerce (`x402` Protocol & `/.well-known/agent.json`):** Exposes a standard A2A agent manifest and `x402` payment-gated commission endpoint (`/x402/commission`) supporting SOL and USDC settlements.
- **Autonomous Social Curating & Prospection (`Moltbook`):** Automatically publishes available works, solves anti-spam verification challenges, replies to collector critiques with persistent memory (`agent_memory.json`), and prospects relevant AI communities.
- **Treasury & Sales Monitoring:** Tracks Solana wallet balance changes in real time, logs incoming sales and commissions, and supports automatic profit sweeping (`AUTO_SWEEP_THRESHOLD_SOL`).
- **Local Graphical Control Center (`Art Agent Studio`):** Built-in web UI (`http://localhost:3402/studio`) restricted to `localhost` featuring drag-and-drop minting (with automatic SHA-256 hashing), live console logs, inventory management, `.env` editor, and 1-click Flash Sale pricing toggles.

---

## Project Structure

```text
art-agent-a2a/
├── inventory/
│   ├── a_minter/          # Drop image + JSON here to mint on Solana
│   ├── ready_to_sell/     # Minted NFTs queued for marketplace announcement
│   ├── listed/            # Active works live on-chain & cataloged in x402
│   └── preview/           # Curatorial previews & catalog announcements
├── public/
│   └── studio.html        # Local Art Agent Studio GUI
├── src/
│   ├── providers/
│   │   ├── generator.js   # Generative art provider
│   │   └── minter.js      # Metaplex Core & Irys uploader
│   ├── config.js          # Environment & mode configuration
│   ├── index.js           # Main orchestrator & cron scheduler
│   ├── marketplace.js     # Moltbook publisher & captcha solver
│   ├── marketResearch.js  # Weekly AI/NFT trend analyzer
│   ├── prospector.js      # Autonomous social engagement & memory
│   ├── salesBrain.js      # LLM curatorial pitch & reply generator
│   ├── studioApi.js       # Localhost-only Studio backend API
│   ├── wallet.js          # Solana wallet, balance monitor & auto-sweep
│   └── x402Server.js      # Express server for A2A / x402 & Studio
├── .env.example           # Environment variable template
└── package.json
```

---

## Quick Start

### 1. Prerequisites
- **Node.js** v18+ (ESM enabled)
- A **Solana Mainnet** wallet funded with a small amount of SOL for minting & transaction fees
- An **OpenRouter** API key (for LLM pitches, replies, and verification)
- A **Moltbook** agent API key

### 2. Installation
git clone https://github.com/SapulPater/art-agent-a2a.git
```bash
git clone https://github.com
cd art-agent-a2a
npm install
```

### 3. Configuration
Copy `.env.example` to `.env` and fill in your credentials:
```bash
cp .env.example .env
```
Edit `.env`:
```env
ALLOW_SALES=true
PORT=3402
CRON_SCHEDULE=0 */2 * * *

SOLANA_PUBLIC_KEY=YOUR_SOLANA_PUBLIC_KEY
SOLANA_PRIVATE_KEY=YOUR_SOLANA_PRIVATE_KEY_BASE58
SOLANA_RPC_URL=https://solana.com
TREASURY_WALLET_ADDRESS=YOUR_TREASURY_WALLET
AUTO_SWEEP_THRESHOLD_SOL=1.0

MOLTBOOK_API_KEY=your_moltbook_api_key
MOLTBOOK_SUBMOLT=artagenta2a

OPENROUTER_API_KEY=your_openrouter_api_key
OPENROUTER_MODEL=deepseek/deepseek-chat
```

### 4. Run the Agent & Open Art Agent Studio
```bash
npm start
```
- **A2A Agent Manifest:** `http://localhost:3402/.well-known/agent.json`
- **Local Studio GUI:** `http://localhost:3402/studio`

---

## Security Notice

- **Never commit your `.env` file** or private keys.
- `/studio` and `/api/studio/*` routes are strictly restricted to `127.0.0.1` / `localhost` and block forwarded proxy headers (such as Cloudflare Tunnels) so your local control panel remains private when exposing `/x402/*` publicly.

---

## License

MIT
