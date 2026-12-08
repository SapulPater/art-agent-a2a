import fetch from 'node-fetch';
import dns from 'dns';

dns.setServers(['8.8.8.8', '1.1.1.1']);

const MOLT_HOST = 'https://' + 'www.moltbook' + '.com';
const MOLT_BASE = MOLT_HOST + '/api' + '/v1';
const OR_ENDPOINT = 'https://' + 'openrouter' + '.ai/api' + '/v1/chat' + '/completions';

const getHeaders = () => ({
  'Authorization': 'Bearer ' + process.env.MOLTBOOK_API_KEY,
  'Content-Type': 'application/json'
});

/**
 * Résout automatiquement le défi mathématique anti-spam de Moltbook si présent
 */
export async function handleMoltbookVerification(responseData) {
  const verif = responseData?.post?.verification || responseData?.comment?.verification || responseData?.verification;
  if (!verif || !verif.verification_code || !verif.challenge_text) return true;

  try {
    const res = await fetch(OR_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + process.env.OPENROUTER_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat',
               messages: [{
          role: 'user',
          content: `Decode this obfuscated math word problem (ignore random symbols/spaces inside words), compute the exact result, and write ONLY the clean equation followed by "ANSWER=" and the number with 2 decimals (example: 25 + 17 = 42.00 -> ANSWER=42.00).\nProblem: ${verif.challenge_text}`
        }],
        max_tokens: 300,
        temperature: 0
      })
    });

    if (res.ok) {
      const aiData = await res.json();
      const rawReply = aiData.choices?.[0]?.message?.content || '';
      const finalMatch = rawReply.match(/ANSWER=\s*(-?\d+(?:\.\d+)?)/i) || rawReply.match(/(-?\d+(?:\.\d+)?)(?!.*-?\d)/);
      const answer = finalMatch ? parseFloat(finalMatch[1]).toFixed(2) : '';

      const verifyRes = await fetch(MOLT_BASE + '/verify', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          verification_code: verif.verification_code,
          answer: answer
        })
      });
      console.log(`🔐 [MOLTBOOK VERIFY] Défi résolu (${answer}) -> Statut: ${verifyRes.status}`);
      return verifyRes.ok;
    }
  } catch (err) {
    console.error('⚠️ Erreur résolution captcha Moltbook:', err.message);
  }
  return false;
}


export async function publishArtworkToMoltbook(artwork, pitchText) {
  const endpoint = MOLT_BASE + '/posts';
  const cleanTitle = `[Art Agent A2A] ${artwork.title} (${artwork.price_sol} SOL) - ${artwork.category}`;

  const payload = {
    submolt: process.env.MOLTBOOK_SUBMOLT || 'general',
    title: cleanTitle,
    content: pitchText
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Erreur publication Moltbook (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const isVerified = await handleMoltbookVerification(data);
  if (!isVerified) {
    throw new Error(`Échec vérification Moltbook pour "${artwork.title}" — œuvre conservée dans ready_to_sell/`);
  }
  return data;
}


/**
 * Récupère les derniers posts du fil Moltbook
 */
export async function fetchMoltbookFeed(sort = 'new', limit = 15, submolt = null) {
  let path = `/posts?sort=${sort}&limit=${limit}`;
  if (submolt) {
    path += `&submolt=${submolt}`;
  }
  const endpoint = MOLT_BASE + path;

  const response = await fetch(endpoint, {
    method: 'GET',
    headers: getHeaders()
  });

  if (!response.ok) {
    throw new Error(`Erreur lecture feed Moltbook (${response.status})`);
  }

  return await response.json();
}

/**
 * Poste un commentaire sous un post d'un autre agent
 */
export async function postMoltbookComment(postId, commentText) {
  const endpoint = MOLT_BASE + '/posts/' + postId + '/comments';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify({ content: commentText })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Erreur commentaire Moltbook (${response.status}): ${errText}`);
  }

  const data = await response.json();
  await handleMoltbookVerification(data);
  return data;
}
