import dns from 'node:dns';
dns.setServers(['8.8.8.8', '1.1.1.1']);
import fs from 'node:fs/promises';
import path from 'node:path';
import fetch from 'node-fetch';
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from '@solana/web3.js';
import bs58 from 'bs58';
import { config } from './config.js';

export const connection = new Connection(config.solana.rpcUrl, {
  commitment: 'confirmed',
  fetch: fetch,
});

export function getWallet() {
  if (!config.solana.privateKey || config.solana.privateKey.includes('VotreCle')) {
    throw new Error('SOLANA_PRIVATE_KEY manquante ou invalide dans le fichier .env');
  }
  return Keypair.fromSecretKey(bs58.decode(config.solana.privateKey));
}

export async function getBalanceSol() {
  const wallet = getWallet();
  const lamports = await connection.getBalance(wallet.publicKey);
  return lamports / LAMPORTS_PER_SOL;
}

// Détecte toute vente directe (hausse de SOL) et rapatrie les profits si le seuil est dépassé
export async function checkAndSweepProfits() {
  const balance = await getBalanceSol();

  // 1. Détection de vente directe (hausse du solde SOL)
  const stateFile = path.resolve('wallet_state.json');
  let prevBalance = balance;
  try {
    prevBalance = JSON.parse(await fs.readFile(stateFile, 'utf-8')).lastBalance ?? balance;
  } catch {}

  if (balance > prevBalance + 0.0005) {
    const gain = (balance - prevBalance).toFixed(4);
    const alertMsg = `💰 [VENTE DIRECTE DÉTECTÉE] +${gain} SOL reçus ! Nouveau solde : ${balance.toFixed(4)} SOL`;
    console.log(alertMsg);
    await fs.appendFile(
      path.resolve('commandes_clients.txt'),
      `[${new Date().toLocaleString('fr-FR', { timeZone: 'Asia/Bangkok' })}] ${alertMsg}\n----------------------------------------\n`,
      'utf-8'
    );
  }
  await fs.writeFile(stateFile, JSON.stringify({ lastBalance: balance }, null, 2));

  // 2. Rapatriement automatique si le seuil est dépassé
  if (!config.solana.treasuryAddress) return;
  if (balance > config.solana.autoSweepThreshold) {
    const wallet = getWallet();
    const reserve = 0.05;
    const amountToSend = balance - reserve;
    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: wallet.publicKey,
        toPubkey: new PublicKey(config.solana.treasuryAddress),
        lamports: Math.round(amountToSend * LAMPORTS_PER_SOL),
      })
    );
    const sig = await sendAndConfirmTransaction(connection, tx, [wallet]);
    console.log(`💰 Rapatriement automatique de ${amountToSend.toFixed(4)} SOL effectué (Tx: ${sig})`);
  }
}
