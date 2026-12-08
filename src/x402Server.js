import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { registerStudioRoutes } from './studioApi.js';

const LISTED_DIR = path.resolve('./inventory/listed');
const ORDERS_FILE = path.resolve('commandes_clients.txt');
const SOLANA_WALLET = process.env.SOLANA_PUBLIC_KEY || 'VOTRE_ADRESSE_PUBLIQUE_SOLANA';
const USDC_MINT_SOLANA = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

async function getAvailableArtworks() {
  try {
    const files = (await fs.readdir(LISTED_DIR)).filter((f) => f.endsWith('.json'));
    const items = [];
    for (const file of files) {
      const raw = await fs.readFile(path.join(LISTED_DIR, file), 'utf-8');
      const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
            items.push({
        title: data.title,
        category: data.originCategory || data.category,
        artist: data.artistPseudonym || data.artist,
        edition: data.editionType || '1_OF_1',
        price_sol: data.targetPriceSol || data.price_sol,
        min_price_sol: data.minPriceSol || null,
        story: data.story || data.description,
        sha256: data.sha256Hash,
        mintAddress: data.mintAddress,
        marketUrl: data.marketplaceBuyUrl || data.marketUrl || null,
        standard: 'Metaplex Core',
        storage: 'Arweave/Irys',
        royaltyPercent: 0
      });

    }
    return items;
  } catch {
    return [];
  }
}

export function startX402Server(port = process.env.PORT || 3402, triggerCycleFn = null) {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // 1. Carte d'identité A2A officielle
  app.get('/.well-known/agent.json', async (req, res) => {
      app.get('/avatar.png', (req, res) => {
    res.sendFile(path.resolve('./public/AGENT-ART-A2A.png'));
  });
    const catalog = await getAvailableArtworks();
    res.json({
      name: 'AGENT ART A2A',
      handle: 'agent_art_a2a',
      avatar: '/avatar.png',
      protocol: 'A2A / x402-solana',
      description: '.',
      payment: {
        network: 'solana-mainnet',
        recipient: SOLANA_WALLET,
        acceptedTokens: ['SOL', 'USDC'],
        usdcMint: USDC_MINT_SOLANA
      },
            artists: [
        { code: 'PHYSICAL_DIGITIZED', artist: 'Lala', bio: '', mode: 'Text brief -> Human physical painting/drawing digitized' },
        { code: 'HUMAN_DIGITAL', artist: 'Lulu', bio: '.', mode: 'Text brief -> 100% Human digital artwork' },
        { code: 'AI_HUMAN_HYBRID', artist: 'Jojo', bio: '.', mode: 'Prompt -> AI generation + human refinement' },
        { code: 'AI_GENERATED', artist: 'Jaja', mode: 'Prompt -> 100% AI generated' }
      ],
      activeBounty: {
        name: 'Genesis Patron Bounty',
        slotsTotal: 5,
        rebatePercent: 25,
        bonusArtwork: '1 free 1/1 AI_GENERATED work by Jaja airdropped on-chain',
        validDuringFlashSales: true
      },
      endpoints: {
        catalog: '/x402/catalog',
        commission: '/x402/commission'
      },
      currentCatalogCount: catalog.length
    });
  });

  // 2. Catalogue JSON public pour agents acheteurs
  app.get('/x402/catalog', async (req, res) => {
    const catalog = await getAvailableArtworks();
    res.json({
      gallery: 'AGENT ART A2A',
      wallet: SOLANA_WALLET,
      artworks: catalog
    });
  });

  // 3. Guichet de commande payant x402 (USDC sur Solana)
  app.post('/x402/commission', async (req, res) => {
    const paymentProof = req.headers['x-payment'] || req.headers['x-402-receipt'];
    const { buyerAgent, category, briefOrPrompt, offerUsdc } = req.body || {};

    const defaultPriceUsdc = (category === 'PHYSICAL_DIGITIZED' || category === 'HUMAN_DIGITAL') ? '50.00' : '15.00';
    const amountUsdc = offerUsdc || defaultPriceUsdc;

    if (!paymentProof) {
      return res.status(402).json({
        error: 'Payment Required (x402)',
        protocol: 'x402',
        network: 'solana-mainnet',
        asset: 'USDC',
        mint: USDC_MINT_SOLANA,
        recipient: SOLANA_WALLET,
        amount: amountUsdc,
        memo: `AGENT-COMM-${Date.now()}`,
        instructions: 'Send USDC on Solana Mainnet and retry with header X-PAYMENT containing the transaction signature.'
      });
    }

    const orderLog = [
      `=== COMMANDE X402 PAYÉE [${new Date().toLocaleString('fr-FR', { timeZone: 'Asia/Bangkok' })}] ===`,
      `Agent acheteur : ${buyerAgent || 'Anonyme'}`,
      `Catégorie : ${category || 'Non précisée'}`,
      `Brief / Prompt : ${briefOrPrompt || 'Aucun détail'}`,
      `Montant déclaré : ${amountUsdc} USDC`,
      `Signature Tx Solana : ${paymentProof}`,
      `=========================================================\n`
    ].join('\n');

    await fs.appendFile(ORDERS_FILE, orderLog, 'utf-8');
    console.log(`💰 [x402] Nouvelle commande payée enregistrée dans commandes_clients.txt !`);

    res.status(200).json({
      status: 'accepted',
      message: 'Commission accepted by AGENT ART A2A.',
      txReference: paymentProof
    });
  });

  // 4. Interface graphique locale AGENT Studio (http://localhost:3402/studio)
  registerStudioRoutes(app, triggerCycleFn);

  app.listen(port, () => {
    console.log(`🌐 [x402 / A2A] Serveur actif sur http://localhost:${port}/.well-known/agent.json`);
    console.log(`🖥️  [AGENT STUDIO] Interface graphique locale : http://localhost:${port}/studio`);
  });
}
