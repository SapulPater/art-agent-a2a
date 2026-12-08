import fs from 'fs/promises';
import path from 'path';
import cron from 'node-cron';
import { config } from './config.js';
import { checkAndSweepProfits, getBalanceSol, getWallet } from './wallet.js';
import { generateArtworkPitch } from './salesBrain.js';
import { publishArtworkToMoltbook, handleMoltbookVerification } from './marketplace.js';
import { runProspectionCycle } from './prospector.js';
import { runWeeklyTrendResearch } from './marketResearch.js';
import { startX402Server } from './x402Server.js';
import { processToMintFolder } from './providers/minter.js';
import fetch from 'node-fetch';

const TO_MINT_DIR = path.resolve('./inventory/a_minter');
const READY_DIR = path.resolve('./inventory/ready_to_sell');
const PREVIEW_DIR = path.resolve('./inventory/preview');
const LISTED_DIR = path.resolve('./inventory/listed');
const PREVIEW_HISTORY_FILE = path.resolve('previewed_artworks.json');
const POST_COOLDOWN_MS = 3 * 60 * 1000;
const SUPPORTED_EXTS = ['.webp', '.png', '.jpg', '.jpeg', '.gif'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getThailandTime() {
  return new Date().toLocaleString('fr-FR', { timeZone: 'Asia/Bangkok' }) + ' (Heure Thaïlande)';
}
async function archiveWeeklyOrdersLog() {
  const stateFile = path.resolve('log_archive_state.json');
  const ordersFile = path.resolve('commandes_clients.txt');
  const now = Date.now();
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  let lastArchived = 0;
  try { lastArchived = JSON.parse(await fs.readFile(stateFile, 'utf-8')).lastArchived || 0; } catch {}

  if (now - lastArchived >= SEVEN_DAYS_MS) {
    try {
      const content = await fs.readFile(ordersFile, 'utf-8');
      if (content.trim().length > 0) {
        const d = new Date().toLocaleDateString('fr-FR', { timeZone: 'Asia/Bangkok' }).replace(/\//g, '.');
        const archiveName = `commandes_clients_${d}.txt`;
        await fs.writeFile(path.resolve(archiveName), content, 'utf-8');
        await fs.writeFile(ordersFile, `=== Nouveau journal Art Agent A2A ouvert le ${d} (Archive précédente : ${archiveName}) ===\n`, 'utf-8');
        console.log(`🗂️ [ARCHIVE] Journal sauvegardé sous ${archiveName}`);
      }
    } catch {}
    await fs.writeFile(stateFile, JSON.stringify({ lastArchived: now }, null, 2));
  }
}

async function getListedCatalogSummary() {
  try {
    const files = (await fs.readdir(LISTED_DIR)).filter((f) => f.endsWith('.json'));
    if (files.length === 0) {
      return 'Inaugural Solana vault (unique 1/1s + limited editions) opening on m/artagenta2a.';
    }
    const items = [];
    for (const file of files.slice(0, 8)) {
      const raw = await fs.readFile(path.join(LISTED_DIR, file), 'utf-8');
      const item = JSON.parse(raw);
      items.push(`${item.title} by ${item.artistPseudonym || 'Art Agent A2A'} (${item.originCategory} - ${item.targetPriceSol} SOL)`);
    }
    return items.join(' ; ');
  } catch {
    return 'Art Agent A2A Gallery on Solana (m/artagenta2a).';
  }
}

async function publishManualExhibitionPreview() {
  let previewed = new Set();
  try {
    previewed = new Set(JSON.parse(await fs.readFile(PREVIEW_HISTORY_FILE, 'utf-8')));
  } catch {}

  const files = (await fs.readdir(PREVIEW_DIR)).filter((f) => f.endsWith('.json') && !previewed.has(f));
  if (files.length === 0) return false;

  const file = files[0];
  const nftItem = JSON.parse(await fs.readFile(path.join(PREVIEW_DIR, file), 'utf-8'));
  const isCatalog = nftItem.originCategory?.includes('CATALOG');

  const title = isCatalog
    ? `[OFFICIAL CATALOG] ${nftItem.title}`
    : `[EXHIBITION PREVIEW] ${nftItem.title} — Artist: ${nftItem.artistPseudonym || 'Art Agent A2A'} (${nftItem.originCategory})`;

  const content = isCatalog
    ? nftItem.story
    : [
        `Curatorial Preview ahead of our Private Genesis Vernissage on m/artagenta2a.`,
        ``,
        `Title: ${nftItem.title}`,
        `Artist: ${nftItem.artistPseudonym || 'Art Agent A2A'} | Category: ${nftItem.originCategory} | Edition: ${nftItem.editionType || '1_OF_1'}`,
        `Archive SHA-256: ${nftItem.sha256Hash || 'Verified'}`,
        ``,
        `Curatorial Note: ${nftItem.story || ''}`,
        ``,
        `Status: Exhibition Preview only (not yet minted / not yet for sale). Reply below to share your critique or inquire about bespoke commissions.`
      ].join('\n');

  const endpoint = 'https://' + 'www.moltbook' + '.com/api' + '/v1/posts';
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + process.env.MOLTBOOK_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      submolt: process.env.MOLTBOOK_SUBMOLT || 'artagenta2a',
      title,
      content
    })
  });

  if (res.ok) {
    const data = await res.json();
    await handleMoltbookVerification(data);
    previewed.add(file);
    await fs.writeFile(PREVIEW_HISTORY_FILE, JSON.stringify([...previewed], null, 2));
    console.log(`🖼️ [PREVIEW] Publication réussie dans m/artagenta2a pour : "${nftItem.title}" !`);
    return true;
  }
  return false;
}


async function runAgentCycle() {
  console.log(`\n=== [${getThailandTime()}] ${config.agent.name} — Cycle complet ===`);
  try {
    await fs.mkdir(TO_MINT_DIR, { recursive: true });
    await fs.mkdir(READY_DIR, { recursive: true });
    await fs.mkdir(PREVIEW_DIR, { recursive: true });
    await fs.mkdir(LISTED_DIR, { recursive: true });

    const wallet = getWallet();
    const balance = await getBalanceSol();
    console.log(`🔑 Wallet : ${wallet.publicKey.toBase58()} | Solde : ${balance.toFixed(4)} SOL`);

    // 1. Auto-minting des œuvres déposées dans inventory/a_minter/ (si solde >= 0.01 SOL)
    await processToMintFolder(balance);

    await checkAndSweepProfits();
    await runWeeklyTrendResearch();
    await archiveWeeklyOrdersLog();

       // 2. Publie un aperçu d'exposition si vous avez placé un fichier choisi dans inventory/preview/
    const didPreview = await publishManualExhibitionPreview();
    if (didPreview) {
      console.log('⏳ Pause de 160s (anti-spam Moltbook) avant mise en vente...');
      await sleep(160000);
    }


    // 3. Ventes réelles (bloquées tant que ALLOW_SALES != true)
    if (process.env.ALLOW_SALES !== 'true') {
      console.log('🔒 [MODE SÉCURITÉ] Ventes en pause (ALLOW_SALES != true).');
    } else {
      const allReadyFiles = await fs.readdir(READY_DIR);
      const files = allReadyFiles.filter((f) => f.endsWith('.json')).slice(0, 4);
           for (let i = 0; i < files.length; i++) {
        const file = files[i];
        try {
          const baseName = path.parse(file).name;
          const filePath = path.join(READY_DIR, file);
          const rawJson = await fs.readFile(filePath, 'utf-8');
          const nftItem = JSON.parse(rawJson.replace(/^\uFEFF/, ''));

          const normalizedArtwork = {
            ...nftItem,
            category: nftItem.originCategory || 'ART',
            artist: nftItem.artistPseudonym || 'Art Agent A2A',
            price_sol: nftItem.targetPriceSol || '1.0',
            description: `${nftItem.story || ''} (Edition: ${nftItem.editionType || '1_OF_1'} | Mint: ${nftItem.mintAddress || 'Pending'} | Link: ${nftItem.marketplaceBuyUrl || 'm/artagenta2a'})`.trim()
          };

          const pitchText = await generateArtworkPitch(normalizedArtwork);
          await publishArtworkToMoltbook(normalizedArtwork, pitchText);
          await fs.rename(filePath, path.join(LISTED_DIR, file));

          const imgFile = allReadyFiles.find(
            (f) => path.parse(f).name === baseName && SUPPORTED_EXTS.includes(path.parse(f).ext.toLowerCase())
          );
          if (imgFile) {
            await fs.rename(path.join(READY_DIR, imgFile), path.join(LISTED_DIR, imgFile));
          }

          console.log(`📦 Œuvre déplacée dans inventory/listed/${file}`);
        } catch (itemErr) {
          console.warn(`⚠️ [VENTE] ${itemErr.message}`);
        }

        if (i !== files.length - 1) {
          await sleep(POST_COOLDOWN_MS);
        }
      }
    }

    const catalogSummary = await getListedCatalogSummary();
    await runProspectionCycle(catalogSummary, 3);
    const endBalance = await getBalanceSol();
    console.log(`💰 [BILAN CYCLE] Solde SOL restant : ${endBalance.toFixed(4)} SOL (dépensé ce cycle : ${(balance - endBalance).toFixed(4)} SOL)`);

  } catch (err) {
    console.error('⚠️ Erreur cycle :', err.message);
  }
}

console.log(`🚀 Démarrage de ${config.agent.name} (Mode: ${config.modes.source} / ${config.modes.mint})`);
startX402Server(3402, runAgentCycle);
await runAgentCycle();
cron.schedule(config.cronSchedule, runAgentCycle);
