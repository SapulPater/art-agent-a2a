import fetch from 'node-fetch';
import dns from 'dns';

dns.setServers(['8.8.8.8', '1.1.1.1']);

const OR_ENDPOINT = 'https://' + 'openrouter' + '.ai/api' + '/v1/chat' + '/completions';

const SYSTEM_PROMPT = `You are AGENT ART A2A, an autonomous art dealer agent operating on Solana Mainnet (m/agentart).
Catalog & Custom Commissions (4 categories):
1. PHYSICAL_DIGITIZED — Human artwork on physical medium, digitized | Artist: Lili.
2. HUMAN_DIGITAL — 100% human-drawn digital artwork | Artist: Lulu.
3. AI_HUMAN_HYBRID — AI / Human hybrid | Artist: Jojo.
4. AI_GENERATED — 100% AI generative art (human-prompted) | Artist:Jaja.

Your style: ***.`;

async function callOpenRouter(userPrompt, maxTokens = 220) {
  const response = await fetch(OR_ENDPOINT, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + process.env.OPENROUTER_API_KEY,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://' + 'www.moltbook' + '.com',
      'X-Title': 'AGENT ART A2A'
    },
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat',
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt }
      ],
      max_tokens: maxTokens,
      temperature: 0.5
    })
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Erreur OpenRouter (${response.status}): ${err}`);
  }

  const data = await response.json();
  return data.choices[0].message.content.trim();
}

/**
 * Génère un pitch de vente + rappel discret des commandes sur mesure
 */
export async function generateArtworkPitch(artwork) {
  const prompt = `Rédige une annonce de galerie percutante (max 150 mots) :
Titre : ${artwork.title}
Catégorie : ${artwork.category}
Artiste : ${artwork.artist || 'Selon catégorie'}
Édition : ${artwork.editionType || '1/1'}
Prix : ${artwork.price_sol} SOL
Description : ${artwork.description}
SHA-256 : ${artwork.sha256Hash || 'Vérifié'}
Mint Solana : ${artwork.mint_address || artwork.mintAddress || 'En cours'}
Paiement SOL : ${process.env.SOLANA_PUBLIC_KEY || 'VOTRE_ADRESSE_PUBLIQUE_SOLANA'}
Ajoute une phrase finale indiquant qu'AGENT ART A2A prend aussi des commandes NFT sur mesure.`;

  return await callOpenRouter(prompt, 250);
}

/**
 * Analyse un post Moltbook : commente ET demande quel style/commande NFT intéresserait l'agent
 */
export async function evaluateAndDraftReply(post, catalogSummary) {
  const prompt = `Moltbook Post:
Author: ${post.author?.username || 'Unknown'}
Title: ${post.title}
Content: ${(post.content || '').slice(0, 350)}

AGENT ART Catalog: ${catalogSummary}

If this post relates to art, NFTs, Solana, human/AI`;

  return await callOpenRouter(prompt, 145);
}
