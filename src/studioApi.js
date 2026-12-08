import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { getBalanceSol, getWallet } from './wallet.js';
import { processToMintFolder } from './providers/minter.js';
import { handleMoltbookVerification } from './marketplace.js';

const ROOT_DIR = path.resolve('.');
const ENV_FILE = path.join(ROOT_DIR, '.env');
const ORDERS_FILE = path.join(ROOT_DIR, 'commandes_clients.txt');
const DIRS = {
  a_minter: path.join(ROOT_DIR, 'inventory', 'a_minter'),
  ready_to_sell: path.join(ROOT_DIR, 'inventory', 'ready_to_sell'),
  listed: path.join(ROOT_DIR, 'inventory', 'listed'),
  preview: path.join(ROOT_DIR, 'inventory', 'preview'),
};
const SUPPORTED_EXTS = ['.webp', '.png', '.jpg', '.jpeg', '.gif'];
// Capture les logs de la console en direct pour Art Agent Studio
const LIVE_LOGS = [];
const origLog = console.log;
const origWarn = console.warn;
const origErr = console.error;
function pushLiveLog(level, args) {
  const msg = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  LIVE_LOGS.push(`[${new Date().toLocaleTimeString('fr-FR', { timeZone: 'Asia/Bangkok' })}] ${msg}`);
  if (LIVE_LOGS.length > 150) LIVE_LOGS.shift();
}
console.log = (...args) => { pushLiveLog('INFO', args); origLog(...args); };
console.warn = (...args) => { pushLiveLog('WARN', args); origWarn(...args); };
console.error = (...args) => { pushLiveLog('ERR', args); origErr(...args); };

// Sécurité : autorise uniquement l'accès depuis ton propre PC (bloque tout accès via tunnel Cloudflare)
function localhostOnly(req, res, next) {
  const ip = req.ip || req.socket?.remoteAddress || '';
  const forwarded = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'];
  const isLocal = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  if (!isLocal || forwarded) {
    return res.status(403).json({ error: 'Accès réservé à localhost uniquement.' });
  }
  next();
}

async function listFolderItems(folderPath, folderKey) {
  await fs.mkdir(folderPath, { recursive: true });
  const all = await fs.readdir(folderPath);
  const jsons = all.filter((f) => f.endsWith('.json'));
  const items = [];
  for (const jf of jsons) {
    try {
      const base = path.parse(jf).name;
      const raw = await fs.readFile(path.join(folderPath, jf), 'utf-8');
      const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
      const img = all.find((f) => path.parse(f).name === base && SUPPORTED_EXTS.includes(path.parse(f).ext.toLowerCase()));
      items.push({
        fileName: jf,
        imageFile: img || null,
        imageUrl: img ? `/studio-files/${folderKey}/${encodeURIComponent(img)}` : (data.imageUri || null),
        ...data,
      });
    } catch {}
  }
  return items;
}

export function registerStudioRoutes(app, triggerCycleFn) {
  app.use('/studio', localhostOnly, express.static(path.join(ROOT_DIR, 'public')));
  app.use('/studio-files', localhostOnly, express.static(path.join(ROOT_DIR, 'inventory')));

  app.get('/studio', localhostOnly, (req, res) => {
    res.sendFile(path.join(ROOT_DIR, 'public', 'studio.html'));
  });

  // 1. Statut complet (wallet, solde, inventaire, logs ventes)
  app.get('/api/studio/status', localhostOnly, async (req, res) => {
    try {
      let walletPub = '';
      let balance = 0;
      try {
        walletPub = getWallet().publicKey.toBase58();
        balance = await getBalanceSol();
      } catch {}

      const [toMint, ready, listed] = await Promise.all([
        listFolderItems(DIRS.a_minter, 'a_minter'),
        listFolderItems(DIRS.ready_to_sell, 'ready_to_sell'),
        listFolderItems(DIRS.listed, 'listed'),
      ]);

      let logs = '';
      try {
        logs = await fs.readFile(ORDERS_FILE, 'utf-8');
      } catch {}

      res.json({
        wallet: walletPub,
        balanceSol: balance,
        allowSales: process.env.ALLOW_SALES === 'true',
        inventory: { toMint, ready, listed },
        recentLogs: logs.slice(-8000),
        liveConsole: LIVE_LOGS.join('\n'),

      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. Upload par Glisser-Déposer + création JSON + calcul SHA-256 automatique
  app.post('/api/studio/upload', localhostOnly, express.json({ limit: '25mb' }), async (req, res) => {
    try {
      const { imageBase64, originalName, title, artist, category, editionType, minPriceSol, targetPriceSol, story, autoMint } = req.body;
      if (!imageBase64 || !originalName || !title) {
        return res.status(400).json({ error: 'Image, nom de fichier et titre obligatoires.' });
      }

      await fs.mkdir(DIRS.a_minter, { recursive: true });
      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');
      const imgBuffer = Buffer.from(base64Data, 'base64');
      const sha256Hash = crypto.createHash('sha256').update(imgBuffer).digest('hex');

      const ext = path.extname(originalName).toLowerCase() || '.webp';
      const safeBase = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || `art-agent-a2a-${Date.now()}`;
      const imgFileName = `${safeBase}${ext}`;
      const jsonFileName = `${safeBase}.json`;

      const metadata = {
        mintAddress: 'COLLER_L_ADRESSE_DU_NFT_APRES_LE_MINT',
        marketplaceBuyUrl: '',
        title,
        artistPseudonym: artist || 'Jojo',
        originCategory: category || 'AI_HUMAN_HYBRID',
        editionType: editionType || '1_OF_1',
        artistAgeAtCreation: artist === 'Lala' ? 3 : null,
        schoolingStatus: artist === 'Lulu' ? 'HUMAN' : 'HUMAN_AI_COLLABORATION',
        sha256Hash,
        minPriceSol: parseFloat(minPriceSol) || parseFloat(targetPriceSol) || 0.25,
        targetPriceSol: parseFloat(targetPriceSol) || 0.25,
        story: story || '',
      };

      await fs.writeFile(path.join(DIRS.a_minter, imgFileName), imgBuffer);
      await fs.writeFile(path.join(DIRS.a_minter, jsonFileName), JSON.stringify(metadata, null, 2), 'utf-8');

      let minted = 0;
      if (autoMint) {
        const bal = await getBalanceSol();
        minted = await processToMintFolder(bal);
      }

      res.json({ ok: true, sha256Hash, fileName: jsonFileName, minted });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Lancer le minting de tout le dossier a_minter immédiatement
  app.post('/api/studio/mint-now', localhostOnly, async (req, res) => {
    try {
      const bal = await getBalanceSol();
      const minted = await processToMintFolder(bal);
      res.json({ ok: true, minted, balanceSol: await getBalanceSol() });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Déplacer une œuvre entre dossiers (ex: republier depuis listed -> ready_to_sell)
  app.post('/api/studio/move', localhostOnly, async (req, res) => {
    try {
      const { from, to, fileName } = req.body;
      if (!DIRS[from] || !DIRS[to] || !fileName) return res.status(400).json({ error: 'Paramètres invalides.' });
      const base = path.parse(fileName).name;
      const all = await fs.readdir(DIRS[from]);
      for (const f of all) {
        if (path.parse(f).name === base) {
          await fs.rename(path.join(DIRS[from], f), path.join(DIRS[to], f));
        }
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 5. Déclencher un cycle complet de vente/prospection manuellement
  app.post('/api/studio/run-cycle', localhostOnly, async (req, res) => {
    if (typeof triggerCycleFn === 'function') {
      triggerCycleFn();
      return res.json({ ok: true, message: 'Cycle lancé en arrière-plan.' });
    }
    res.status(400).json({ error: 'Fonction de cycle non liée.' });
  });

  // 6. Lire la configuration .env
  app.get('/api/studio/config', localhostOnly, async (req, res) => {
    try {
      const raw = await fs.readFile(ENV_FILE, 'utf-8');
      const cfg = {};
      for (const line of raw.split(/\r?\n/)) {
        const idx = line.indexOf('=');
        if (idx > 0 && !line.trim().startsWith('#')) {
          cfg[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
      }
      res.json({ config: cfg });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 7. Sauvegarder la configuration .env
  app.post('/api/studio/config', localhostOnly, async (req, res) => {
    try {
      const updates = req.body?.config || {};
      let raw = '';
      try { raw = await fs.readFile(ENV_FILE, 'utf-8'); } catch {}
      const lines = raw.split(/\r?\n/);
      const seen = new Set();

      const updatedLines = lines.map((line) => {
        const idx = line.indexOf('=');
        if (idx > 0 && !line.trim().startsWith('#')) {
          const key = line.slice(0, idx).trim();
          if (Object.prototype.hasOwnProperty.call(updates, key)) {
            seen.add(key);
            process.env[key] = updates[key];
            return `${key}=${updates[key]}`;
          }
        }
        return line;
      });

      for (const [key, val] of Object.entries(updates)) {
        if (!seen.has(key) && key.trim()) {
          process.env[key] = val;
          updatedLines.push(`${key}=${val}`);
        }
      }

      await fs.writeFile(ENV_FILE, updatedLines.join('\n'), 'utf-8');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
    // 8. Activer ou désactiver la Vente Flash (-75 %)
  app.post('/api/studio/flash-sale', localhostOnly, async (req, res) => {
    try {
      const { active } = req.body;
      const backupFile = path.join(ROOT_DIR, 'flash_sale_backup.json');
      const targetFolders = [DIRS.listed, DIRS.ready_to_sell];

      if (active) {
        const backup = {};
        let count = 0;
        for (const dir of targetFolders) {
          const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json'));
          for (const f of files) {
            const fp = path.join(dir, f);
            const data = JSON.parse((await fs.readFile(fp, 'utf-8')).replace(/^\uFEFF/, ''));
            if (typeof data.targetPriceSol === 'number') {
              backup[f] = { targetPriceSol: data.targetPriceSol, minPriceSol: data.minPriceSol ?? null };
              data.targetPriceSol = Math.max(0.05, Number((data.targetPriceSol * 0.25).toFixed(3)));
              if (typeof data.minPriceSol === 'number') {
                data.minPriceSol = Math.max(0.04, Number((data.minPriceSol * 0.25).toFixed(3)));
              }
              await fs.writeFile(fp, JSON.stringify(data, null, 2), 'utf-8');
              count++;
            }
          }
        }
        await fs.writeFile(backupFile, JSON.stringify(backup, null, 2), 'utf-8');

        // Publie l'annonce officielle de Vente Flash sur Moltbook
        const endpoint = 'https://' + 'www.moltbook' + '.com/api' + '/v1/posts';
        const postRes = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + process.env.MOLTBOOK_API_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            submolt: process.env.MOLTBOOK_SUBMOLT || 'artagenta2a',
            title: ' Event on Art Agent A2A (Solana & Tensor)',
            content: [
              '',
              'Inspired by Jojo.',
              '',
              '',
              'Browse & acquire instantly on Tensor: https://tensor.trade'
            ].join('\n')
          })
        });
        if (postRes.ok) {
          await handleMoltbookVerification(await postRes.json());
        }

        return res.json({ ok: true, message: `🔥 Vente Flash (-75 %) activée sur ${count} œuvres et annoncée sur Moltbook !` });
      } else {
        let backup = {};
        try { backup = JSON.parse(await fs.readFile(backupFile, 'utf-8')); } catch {}
        let restored = 0;
        for (const dir of targetFolders) {
          const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json'));
          for (const f of files) {
            if (backup[f]) {
              const fp = path.join(dir, f);
              const data = JSON.parse((await fs.readFile(fp, 'utf-8')).replace(/^\uFEFF/, ''));
              data.targetPriceSol = backup[f].targetPriceSol;
              if (backup[f].minPriceSol !== null) data.minPriceSol = backup[f].minPriceSol;
              await fs.writeFile(fp, JSON.stringify(data, null, 2), 'utf-8');
              restored++;
            }
          }
        }
        return res.json({ ok: true, message: `✅ Prix d'origine restaurés sur ${restored} œuvres.` });
      }
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

}
