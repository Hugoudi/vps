/**
 * background.js — Service Worker (Manifest V3)
 *
 * Recebe mensagens do content script e:
 *  1. Envia relay ao servidor LiciteAgora (que dispara Telegram)
 *  2. Exibe notificação local no Chrome
 *  3. Mantém lista de sessões ativas (reseta ao reiniciar o SW)
 */

// Sessões monitoradas: tabId → { sessionUrl, sessionTitle, since }
const sessions = {};

const SERVER_URL = 'https://www.liciteagora.com.br';

// ─── Buffer de mensagens do chat → relay em lote para o servidor ────────────
// O content script dispara CHAT_MESSAGE a cada mutação do DOM do chat.
// Aqui acumulamos e enviamos em lotes (8s ou 15 msgs) — o servidor deduplica,
// guarda o chat completo e dispara o push no celular do usuário.
const chatBuffers = {}; // tabId → { msgs: [], url, title, timer }
const FLUSH_MS = 8000;
const FLUSH_MAX = 15;

function hashMsg(t) {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function bufferChatMessage(tabId, url, title, text, ts) {
  const buf = (chatBuffers[tabId] ||= { msgs: [], url, title, timer: null });
  buf.url = url || buf.url;
  buf.title = title || buf.title;
  buf.msgs.push({
    text: String(text).slice(0, 1000),
    ts,
    externalId: hashMsg(String(text).slice(0, 300)),
  });
  if (buf.msgs.length >= FLUSH_MAX) {
    flushChatBuffer(tabId);
  } else if (!buf.timer) {
    buf.timer = setTimeout(() => flushChatBuffer(tabId), FLUSH_MS);
  }
}

async function flushChatBuffer(tabId, { historic = false } = {}) {
  const buf = chatBuffers[tabId];
  if (!buf || buf.msgs.length === 0) return;

  if (buf.timer) { clearTimeout(buf.timer); buf.timer = null; }
  const msgs = buf.msgs.splice(0, buf.msgs.length);

  const { apiToken } = await chrome.storage.local.get('apiToken');
  if (!apiToken) { console.warn('[LiciteAgora] Sem apiToken — lote de chat descartado'); return; }

  try {
    await fetch(`${SERVER_URL}/api/monitors/relay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiToken}`,
      },
      body: JSON.stringify({
        sessionUrl: buf.url,
        sessionTitle: buf.title,
        messages: msgs,
        historic,
        source: 'chrome-extension',
      }),
    });
  } catch (err) {
    console.error('[LiciteAgora] Falha ao enviar lote de chat:', err);
    // Recoloca as mensagens no buffer para tentar no próximo flush
    buf.msgs.unshift(...msgs);
  }
}

async function rebuildSessionsFromTabs() {
  const tabs = await chrome.tabs.query({});
  const rebuilt = {};

  await Promise.all(tabs.map(async (tab) => {
    if (!tab.id || !tab.url || !/^https?:/i.test(tab.url)) return;
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'GET_STATUS' });
      if (!resp?.monitoring) return;

      rebuilt[tab.id] = {
        url: resp.sessionUrl || tab.url,
        title: resp.sessionTitle || tab.title || 'Sessão ativa',
        since: new Date().toISOString(),
        chatHistory: Array.isArray(resp.history) ? resp.history : [],
        preScan: resp.preScan || null,
      };
    } catch {
      // Aba sem content script ou página não suportada.
    }
  }));

  Object.keys(sessions).forEach((key) => delete sessions[key]);
  Object.assign(sessions, rebuilt);
  updateBadge();
  return sessions;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id;

  // Relay de seleção de elemento (aba Pregões)
  if (msg.type === 'EXT_SELECTOR_DONE' || msg.type === 'EXT_SELECTOR_CANCEL') {
    // Apenas repassa para o popup
    sendResponse({ ok: true });
    return;
  }

  // Sessão aberta no browser
  if (msg.type === 'SESSION_ACTIVE') {
    if (tabId) {
      sessions[tabId] = {
        url:         msg.payload.sessionUrl,
        title:       msg.payload.sessionTitle,
        since:       new Date().toISOString(),
        chatHistory: [],
        preScan:     null,
      };
      updateBadge();
    }
    sendResponse({ ok: true });
    return;
  }

  // Pré-scan concluído — armazena resultado na sessão
  if (msg.type === 'INITIAL_SCAN_DONE') {
    if (tabId && sessions[tabId]) {
      sessions[tabId].preScan = {
        total:   msg.payload.total,
        matches: msg.payload.matches,
        label:   msg.payload.label,
        at:      new Date().toISOString(),
      };
      // Alerta local se houver keywords no histórico
      if (msg.payload.matches?.length) {
        const kwList = [...new Set(msg.payload.matches.flatMap(m => m.keywords))].join(', ');
        chrome.notifications.create({
          type:    'basic',
          iconUrl: 'icon128.png',
          title:   '🔍 LiciteAgora — Histórico do chat',
          message: `Keyword "${kwList}" já apareceu antes de você iniciar o monitor.`,
        });
      }
    }
    sendResponse({ ok: true });
    return;
  }

  // Nova mensagem no chat — acumula histórico local + buffer para o servidor
  if (msg.type === 'CHAT_MESSAGE') {
    if (tabId && sessions[tabId]) {
      sessions[tabId].chatHistory.push({ text: msg.payload.text, ts: msg.payload.ts });
      if (sessions[tabId].chatHistory.length > 300) sessions[tabId].chatHistory.shift();
    }
    if (tabId) {
      bufferChatMessage(
        tabId,
        msg.payload.sessionUrl,
        msg.payload.sessionTitle,
        msg.payload.text,
        msg.payload.ts,
      );
    }
    sendResponse({ ok: true });
    return;
  }

  // Histórico do pré-scan — envia uma vez como baseline (servidor guarda, não pusha)
  if (msg.type === 'CHAT_HISTORY') {
    if (tabId && Array.isArray(msg.payload?.entries)) {
      for (const text of msg.payload.entries) {
        bufferChatMessage(
          tabId,
          msg.payload.sessionUrl,
          msg.payload.sessionTitle,
          text,
          Date.now(),
        );
      }
      flushChatBuffer(tabId, { historic: true });
    }
    sendResponse({ ok: true });
    return;
  }

  // Popup pede lista de sessões ativas
  if (msg.type === 'GET_SESSIONS') {
    if (Object.keys(sessions).length > 0) {
      sendResponse({ sessions });
      return;
    }

    rebuildSessionsFromTabs()
      .then((rebuiltSessions) => sendResponse({ sessions: rebuiltSessions }))
      .catch(() => sendResponse({ sessions: {} }));
    return true;
  }

  // Keyword detectada pelo content script
  if (msg.type === 'KEYWORD_DETECTED') {
    handleKeyword(msg.payload, tabId).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true; // mantém canal aberto para resposta assíncrona
  }

  // Configuração atualizada (do options.js)
  if (msg.action === 'CONFIG_UPDATED' || msg.type === 'CONFIG_UPDATED') {
    sendResponse({ ok: true });
    return;
  }

  // Remover sessão (popup)
  if (msg.action === 'REMOVE_SESSION') {
    if (msg.tabId && sessions[msg.tabId]) {
      delete sessions[msg.tabId];
      updateBadge();
    }
    sendResponse({ ok: true });
    return;
  }
});

// Limpa sessões quando a aba for fechada — flush pendente antes
chrome.tabs.onRemoved.addListener((tabId) => {
  if (chatBuffers[tabId]?.msgs.length) {
    flushChatBuffer(tabId).catch(() => {});
  }
  delete chatBuffers[tabId];
  if (sessions[tabId]) {
    delete sessions[tabId];
    updateBadge();
  }
});

function updateBadge() {
  const count = Object.keys(sessions).length;
  if (count > 0) {
    chrome.action.setBadgeText({ text: String(count) });
    chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

async function handleKeyword(payload, tabId) {
  const { keywords, sessionUrl, sessionTitle, textSnippet, serverUrl, apiToken } = payload;
  if (!apiToken || !serverUrl) return;

  // 1. Notificação local no Chrome
  chrome.notifications.create({
    type:    'basic',
    iconUrl: 'icon128.png',
    title:   '🔔 LiciteAgora — Pregão',
    message: `Palavra-chave: ${keywords.join(', ')}\n${sessionTitle || sessionUrl}`,
  });

  // 1.1 Reação visual e sonora na aba monitorada
  if (typeof tabId === 'number') {
    chrome.tabs.sendMessage(tabId, {
      type: 'ALERT_REACTION',
      payload: { keywords, sessionTitle, textSnippet },
    }).catch(() => {});
  }

  // 2. Relay → servidor → Telegram
  try {
    await fetch(`${serverUrl}/api/monitors/relay`, {
      method:  'POST',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Bearer ${apiToken}`,
      },
      body: JSON.stringify({ sessionUrl, sessionTitle, keywords, textSnippet, source: 'chrome-extension' }),
    });
  } catch (err) {
    console.error('[LiciteAgora] Relay falhou:', err);
  }
}
