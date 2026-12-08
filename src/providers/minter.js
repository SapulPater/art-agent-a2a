import fs from 'fs/promises';
import path from 'path';
import { createUmi } from '@metaplex-foundation/umi-bundle-defaults';
import { mplCore, create } from '@metaplex-foundation/mpl-core';
import { irysUploader } from '@metaplex-foundation/umi-uploader-irys';
import { createSignerFromKeypair, signerIdentity, generateSigner, createGenericFile } from '@metaplex-foundation/umi';
import bs58 from 'bs58';
import { config } from '../config.js';

const TO_MINT_DIR = path.resolve('./inventory/a_minter');
const READY_DIR = path.resolve('./inventory/ready_to_sell');
const SUPPORTED_EXTS = ['.webp', '.png', '.jpg', '.jpeg', '.gif'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getMimeType(ext) {
  const map = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif' };
  return map[ext.toLowerCase()] || 'application/octet-stream';
}

export async function processToMintFolder(balanceSol) {
  await fs.mkdir(TO_MINT_DIR, { recursive: true });
  await fs.mkdir(READY_DIR, { recursive: true });

  const allFiles = await fs.readdir(TO_MINT_DIR);
  const jsonFiles = allFiles.filter((f) => f.endsWith('.json'));
  if (jsonFiles.length === 0) return 0;

  if (!(balanceSol >= 0.01)) {
    console.log(`⏳ [MINTER] ${jsonFiles.length} œuvre(s) en attente (solde: ${balanceSol.toFixed(4)} SOL).`);
    return 0;
  }

  const umi = createUmi(config.solana.rpcUrl).use(mplCore()).use(irysUploader());
  const secretKeyBytes = bs58.decode(config.solana.privateKey);
  umi.use(signerIdentity(createSignerFromKeypair(umi, umi.eddsa.createKeypairFromSecretKey(secretKeyBytes))));

  let mintedCount = 0;

  for (const jsonFile of jsonFiles) {
    const baseName = path.parse(jsonFile).name;
    const imageFile = allFiles.find((f) => path.parse(f).name === baseName && SUPPORTED_EXTS.includes(path.parse(f).ext.toLowerCase()));
    if (!imageFile) continue;

    const jsonPath = path.join(TO_MINT_DIR, jsonFile);
    const imgPath = path.join(TO_MINT_DIR, imageFile);
    const rawJson = await fs.readFile(jsonPath, 'utf-8');
    const nftItem = JSON.parse(rawJson.replace(/^\uFEFF/, ''));


    if (nftItem.mintAddress && nftItem.mintAddress.length > 20 && !nftItem.mintAddress.includes('COLLER')) {
      await fs.rename(jsonPath, path.join(READY_DIR, jsonFile));
      await fs.rename(imgPath, path.join(READY_DIR, imageFile));
      continue;
    }

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        console.log(`🎨 [MINTER] Minting "${nftItem.title || baseName}" (essai ${attempt}/3)...`);
        const imgBuffer = await fs.readFile(imgPath);
        const ext = path.extname(imageFile);
        const [imageUri] = await umi.uploader.upload([createGenericFile(imgBuffer, imageFile, { contentType: getMimeType(ext) })]);

        const metadataUri = await umi.uploader.uploadJson({
          name: nftItem.title || baseName,
          description: nftItem.story || 'Art Agent A2A — Autonomous Solana Gallery',
          image: imageUri,
          attributes: [
            { trait_type: 'Artist', value: nftItem.artistPseudonym || 'Art Agent A2A' },
            { trait_type: 'Category', value: nftItem.originCategory || 'ART' },
            { trait_type: 'Edition', value: nftItem.editionType || '1_OF_1' },
            { trait_type: 'SHA-256', value: nftItem.sha256Hash || 'Verified' },
          ],
          properties: { files: [{ uri: imageUri, type: getMimeType(ext) }], category: 'image' },
        });

        const asset = generateSigner(umi);
        await create(umi, { asset, name: nftItem.title || baseName, uri: metadataUri }).sendAndConfirm(umi);

        nftItem.mintAddress = asset.publicKey.toString();
        nftItem.imageUri = imageUri;
        nftItem.metadataUri = metadataUri;
        nftItem.mintedAt = new Date().toISOString();
        const tensorPath = '/item/';
        nftItem.marketplaceBuyUrl = 'https://www.tensor.trade' + tensorPath + nftItem.mintAddress;


        await fs.writeFile(jsonPath, JSON.stringify(nftItem, null, 2), 'utf-8');
        await fs.rename(jsonPath, path.join(READY_DIR, jsonFile));
        await fs.rename(imgPath, path.join(READY_DIR, imageFile));

        mintedCount++;
        console.log(`✅ [MINTER] NFT minté ! Adresse : ${nftItem.mintAddress}`);
        break;
      } catch (err) {
        console.warn(`⚠️ [MINTER] Échec essai ${attempt}/3 (${err.message})`);
        if (attempt < 3) await sleep(4000);
      }
    }
  }
  return mintedCount;
}
