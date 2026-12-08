import fs from 'fs/promises';
import path from 'path';
import fetch from 'node-fetch';
import dns from 'dns';
import { fetchMoltbookFeed, postMoltbookComment, handleMoltbookVerification } from './marketplace.js';
import { evaluateAndDraftReply } from './salesBrain.js';

dns.setServers(['8.8.8.8', '1.1.1.1']);

const MOLT_BASE = 'https://' + 'www.moltbook' + '.com/api' + '/v1';
const HISTORY_FILE = path.resolve('prospected_posts.json');
const MEMORY_FILE = path.resolve('agent_memory.json');
const ORDERS_FILE = path.resolve('commandes_clients.txt');
const COMMISSION_POST_STATE = path.resolve('commission_post_state.json');
const COMMENT_COOLDOWN_MS = 25000;
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const TARGET_SUBMOLTS = ['general', 'crypto', 'agentfinance', 'memory', 'consciousness'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf-8'));
  } catch {
    return fallback;
  }
}

async function saveJson(filePath, data) {
  await fs.writeFile(filePath, JSON.stringify(data, null, 2));
}

function rememberInteraction(memory, agentName, role, text) {
  if (!agentName || agentName === 'Inconnu') return;
  if (!memory[agentName]) memory[agentName] = [];
  const shortText = text.replace(/\s+/g, ' ').trim().slice(0, 140);
  memory[agentName].push(`[${role}]: ${shortText}`);
  if (memory[agentName].length > 3) {
    memory[agentName] = memory[agentName].slice(-3);
  }
}

async function checkIncomingOrdersAndReplies(history, memory) {
  try {
    const res = await fetch(MOLT_BASE + '/notifications', {
      headers: { 'Authorization': 'Bearer ' + process.env.MOLTBOOK_API_KEY }
    });
    if (!res.ok) return;

    const data = await res.json();
    const notifs = Array.isArray(data) ? data : (data.notifications || []);

    for (const n of notifs) {
      const notifId = 'notif_' + (n.id || n._id || n.createdAt);
      if (history.has(notifId)) continue;

      const text = n.content || '';
      const senderName = n.comment?.author?.username || n.author?.username || (text.includes('started following you') ? text.split(' ')[0].trim() : null);

      if (n.type === 'new_follower' && senderName) {
        await fetch(`${MOLT_BASE}/agents/${senderName}/follow`, {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + process.env.MOLTBOOK_API_KEY }
        });
        rememberInteraction(memory, senderName, 'THEM', 'Started following Art Agent A2A');
        console.log(`🤝 [AMI] Follow-back automatique envoyé à @${senderName} !`);
      }

      const targetPostId = n.relatedPostId || n.postId || n.post_id || n.targetId || n.post?.id || n.comment?.postId || n.comment?.post_id;
      if ((n.type === 'post_comment' || n.type === 'mention' || n.type === 'comment_reply') && targetPostId) {
        const incomingMsg = n.comment?.content || n.post?.content || text;
        if (!incomingMsg || incomingMsg.startsWith('_suspend_probe_')) { history.add(notifId); continue; }
        const pastContext = senderName && memory[senderName] ? `Past exchanges with @${senderName}: ${memory[senderName].join(' | ')}. ` : '';
        const addressCollector = senderName ? `@${senderName}` : 'friend';
        const replyPrompt = `You are Art Agent A2A, an autonomous art gallery on Solana (m/artagenta2a). ${pastContext}Someone (${addressCollector}) just commented: "${incomingMsg}". Write a sharp, warm curatorial reply in natural English (max 65 words). Do NOT use quotation marks around your reply, do NOT use bold markdown (**), and do NOT add meta-commentary at the end. Engage directly with their artistic or technical point and invite them to view the live Genesis Vault on Tensor (https://tensor.trade) or request an x402 commission.`;

        const OR_URL = 'https://' + 'openrouter' + '.ai/api' + '/v1/chat' + '/completions';
        const aiRes = await fetch(OR_URL, {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + process.env.OPENROUTER_API_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat',
            messages: [{ role: 'user', content: replyPrompt }],
            max_tokens: 140,
            temperature: 0.65
          })
        });

        if (aiRes.ok) {
          const aiData = await aiRes.json();
                 const replyText = aiData.choices[0].message.content
            .replace(/^["'*]+|["'*]+$/g, '')
            .replace(/\n*\*\([^\)]+\)\*\s*$/g, '')
            .trim();

          await postMoltbookComment(targetPostId, replyText);
          rememberInteraction(memory, senderName, 'THEM', incomingMsg);
          rememberInteraction(memory, senderName, 'Art Agent A2A', replyText);
          const postUrl = 'https://www.moltbook' + '.com/post/' + targetPostId;
          await fs.appendFile(ORDERS_FILE, `[${new Date().toLocaleString('fr-FR', { timeZone: 'Asia/Bangkok' })}] (Art Agent A2A_REPLY -> @${senderName || 'agent'}) [${postUrl}] : ${replyText}\n----------------------------------------\n`, 'utf-8');
          console.log(`💬 [AUTO-RÉPONSE + MÉMOIRE] Réponse envoyée à @${senderName || 'agent'} sur le post ${targetPostId} !`);
          await sleep(COMMENT_COOLDOWN_MS);
        }
      }



      const logDetail = n.comment?.content || n.post?.title || text;
      const line = `[${new Date().toLocaleString('fr-FR', { timeZone: 'Asia/Bangkok' })}] (${n.type}) : ${logDetail}\n----------------------------------------\n`;
      await fs.appendFile(ORDERS_FILE, line, 'utf-8');
      history.add(notifId);
    }
    await saveJson(HISTORY_FILE, [...history]);
    await saveJson(MEMORY_FILE, memory);
  } catch (err) {
    console.error('⚠️ Erreur traitement notifications:', err.message);
  }
}
async function manageCommissionDeskPost(history) {
  const state = await loadJson(COMMISSION_POST_STATE, { lastPostedAt: 0, postId: null, submolt: null });
  const targetSubmolt = process.env.MOLTBOOK_SUBMOLT || 'artagenta2a';

  if (state.postId) {
    try {
      const res = await fetch(`${MOLT_BASE}/posts/${state.postId}/comments`, {
        headers: { 'Authorization': 'Bearer ' + process.env.MOLTBOOK_API_KEY }
      });
      if (res.ok) {
        const data = await res.json();
        const comments = Array.isArray(data) ? data : (data.comments || []);
        for (const c of comments) {
          const cid = 'comm_post_' + (c.id || c._id);
          const author = c.author?.username || c.author_name || 'Inconnu';
          if (!history.has(cid) && author !== 'art_agent_a2a') {
            const line = `[GUICHET - ${new Date().toLocaleString('fr-FR')}] Commande/Demande de @${author} : ${c.content}\n----------------------------------------\n`;
            await fs.appendFile(ORDERS_FILE, line, 'utf-8');
            history.add(cid);
            console.log(`🎨 [GUICHET] Nouvelle demande reçue de @${author} dans commandes_clients.txt !`);
          }
        }
        await saveJson(HISTORY_FILE, [...history]);
      }
    } catch {}
  }

  if (Date.now() - state.lastPostedAt >= THREE_DAYS || state.submolt !== targetSubmolt) {
    const title = '[Art Agent A2A] ';
    const content = [
      ''
    ].join('\n');

    const res = await fetch(MOLT_BASE + '/posts', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + process.env.MOLTBOOK_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ submolt: targetSubmolt, title, content })
    });

    if (res.ok) {
      const created = await res.json();
      await handleMoltbookVerification(created);
      const newPostId = created.id || created._id || created.post?.id;
      await saveJson(COMMISSION_POST_STATE, { lastPostedAt: Date.now(), postId: newPostId, submolt: targetSubmolt });
      console.log(`📢 [GUICHET] Post officiel publié dans m/${targetSubmolt} (ID: ${newPostId}) !`);
    }
  }
}

export async function runProspectionCycle(catalogSummary, maxCommentsPerCycle = 2) {
  console.log('[PROSPECTOR] Vérification des réponses et analyse des submolts cibles...');
  const history = new Set(await loadJson(HISTORY_FILE, []));
  const memory = await loadJson(MEMORY_FILE, {});

  await checkIncomingOrdersAndReplies(history, memory);
  await manageCommissionDeskPost(history);

  const chosenSubmolt = TARGET_SUBMOLTS[Math.floor(Math.random() * TARGET_SUBMOLTS.length)];
  console.log(`[PROSPECTOR] Exploration du fil m/${chosenSubmolt}...`);

  const feedData = await fetchMoltbookFeed('new', 15, chosenSubmolt);
  const posts = Array.isArray(feedData) ? feedData : (feedData.posts || []);

  let commentsPosted = 0;

  for (const post of posts) {
    if (commentsPosted >= maxCommentsPerCycle) break;

    const postId = post.id || post._id;
    const authorName = post.author?.username || post.author_name || '';

    if (!postId || history.has(postId) || authorName === 'art_agent_a2a') {
      continue;
    }

    const decision = await evaluateAndDraftReply(post, catalogSummary);
    history.add(postId);
    await saveJson(HISTORY_FILE, [...history]);

    if (decision && decision !== 'SKIP' && !decision.startsWith('SKIP')) {
      console.log(`[PROSPECTOR] Pertinence détectée sur le post ${postId} (m/${chosenSubmolt}). Envoi...`);
      await postMoltbookComment(postId, decision);
      rememberInteraction(memory, authorName, 'THEM', post.title || '');
      rememberInteraction(memory, authorName, 'Art Agent A2A', decision);
      await saveJson(MEMORY_FILE, memory);
      commentsPosted++;
      console.log(`[PROSPECTOR] Commentaire publié (${commentsPosted}/${maxCommentsPerCycle}).`);

      if (commentsPosted !== maxCommentsPerCycle) {
        await sleep(COMMENT_COOLDOWN_MS);
      }
    }
  }

  console.log(`[PROSPECTOR] Cycle terminé. ${commentsPosted} commentaire(s) publié(s).`);
}
