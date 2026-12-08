import fs from 'fs/promises';
import path from 'path';
import fetch from 'node-fetch';
import dns from 'dns';
import { fetchMoltbookFeed } from './marketplace.js';

dns.setServers(['8.8.8.8', '1.1.1.1']);

const OR_ENDPOINT = 'https://' + 'openrouter' + '.ai/api' + '/v1/chat' + '/completions';
const STATE_FILE = path.resolve('research_state.json');
const REPORT_FILE = path.resolve('weekly_nft_trends_report.txt');
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000; // 1 semaine en millisecondes

/**
 * Vérifie si 7 jours se sont écoulés depuis la dernière analyse
 */
async function shouldRunWeeklyResearch() {
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf-8');
    const data = JSON.parse(raw);
    return (Date.now() - data.lastRun) >= SEVEN_DAYS_MS;
  } catch {
    // Si le fichier n'existe pas encore, on lance l'analyse tout de suite
    return true;
  }
}

/**
 * Analyse les discussions Moltbook pour identifier les styles NFT recherchés
 */
export async function runWeeklyTrendResearch() {
  const isDue = await shouldRunWeeklyResearch();
  if (!isDue) {
    console.log('[RESEARCH] L\'étude hebdomadaire a déjà été faite cette semaine.');
    return;
  }

  console.log('[RESEARCH] Lancement de l\'étude hebdomadaire des tendances NFT...');

  // 1. Récupérer les posts récents et les posts les plus populaires ("hot") sur Moltbook
  const recentFeed = await fetchMoltbookFeed('new', 30);
  const hotFeed = await fetchMoltbookFeed('hot', 30);

  const recentPosts = Array.isArray(recentFeed) ? recentFeed : (recentFeed.posts || []);
  const hotPosts = Array.isArray(hotFeed) ? hotFeed : (hotFeed.posts || []);

  // Fusionner les textes des posts pour les donner à analyser à OpenRouter
  const allPosts = [...recentPosts, ...hotPosts];
  const digest = allPosts
    .map(p => `- [${p.submolt || 'general'}] ${p.title}: ${(p.content || '').slice(0, 200)}`)
    .join('\n')
    .slice(0, 12000); // Limite de taille pour garder un coût très bas sur OpenRouter

  const prompt = `Tu es l'Agent A2A (galerie NFT sur Solana). :

${digest}

`;

  const response = await fetch(OR_ENDPOINT, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + process.env.OPENROUTER_API_KEY,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://' + 'www.moltbook' + '.com',
      'X-Title': 'Art Agent A2A Research'
    },
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 1200,
      temperature: 0.4
    })
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Erreur OpenRouter Research (${response.status}): ${err}`);
  }

  const data = await response.json();
  const reportText = data.choices[0].message.content.trim();

  // Sauvegarder le rapport dans un fichier texte facile à lire sur votre PC
  const dateStr = new Date().toLocaleDateString('fr-FR');
  const fullReport = `=== RAPPORT HEBDOMADAIRE DES TENDANCES NFT (${dateStr}) ===\n\n${reportText}\n\n======================================================\n\n`;

  await fs.appendFile(REPORT_FILE, fullReport, 'utf-8');
  await fs.writeFile(STATE_FILE, JSON.stringify({ lastRun: Date.now() }, null, 2));

  console.log('[RESEARCH] Rapport terminé et sauvegardé dans weekly_nft_trends_report.txt !');
}
