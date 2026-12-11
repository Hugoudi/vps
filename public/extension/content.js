/**
 * content.js — LiciteAgora Monitor
 *
 * Roda em cada aba de portal de licitação.
 * 1. Auto-detecta o container do chat por portal (Licitanet, BLL, etc)
 * 2. Fallback: modo "apontar chat" — usuário clica no elemento certo
 * 3. Observa SOMENTE o container selecionado via MutationObserver
 * 4. Deduplicação por hash para não alertar a mesma mensagem 2x
 */
(() => {
  'use strict';

  let cfg = { keywords: [], serverUrl: 'https://www.liciteagora.com.br', apiToken: '', chatSelector: null };
  let observer = null;
  let chatEl   = null;
  let monitorState = { monitoring: false, label: 'Não detectado', preScan: null };

  // ─── Seletores conhecidos por portal ──────────────────────────────────────
  // Confiança: ✅ confirmado | 🔶 estimado (DOM não acessível sem auth) | ❓ desconhecido
  // Portais que usam SPA/React — DOM só existe após login e carregamento completo.
  // Por isso há retry automático (até 20x a cada 500ms) e o modo "Apontar chat" como fallback.
  const PORTAL_SELECTORS = [
    // ── Licitanet portal autenticado (portal.licitanet.com.br) ─────────────
    // Sala de disputa para compradores/fornecedores autenticados.
    // NOTA: sessão pública fica em www.licitanet.com.br/sessao/{id} (Inertia.js)
    //       e é monitorada por setupInertiaMonitor() antes deste loop.
    // 🔶 estimado — ajustar após inspeção autenticada
    { host: 'portal.licitanet.com.br', selector: '[data-testid="chat-messages"]',        label: 'Licitanet (portal)' },
    { host: 'portal.licitanet.com.br', selector: 'section:has([class*="message"])',       label: 'Licitanet (portal section)' },
    { host: 'portal.licitanet.com.br', selector: '[class*="ChatMessage"],[class*="chat-message"]', label: 'Licitanet (portal class)' },

    // ── Compras.gov.br / ComprasNet ──────────────────────────────────────────
    // Sala de Disputa em cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/
    // Chat atualizado em 26/03/2026 com filtros por item/participante/situação.
    // 🔶 estimado
    { host: 'cnetmobile.estaleiro.serpro.gov.br', selector: '#chat-messages',             label: 'Compras.gov.br' },
    { host: 'cnetmobile.estaleiro.serpro.gov.br', selector: '[id*="chat"],[class*="chat"]', label: 'Compras.gov.br (alt)' },
    { host: 'cnetmobile.estaleiro.serpro.gov.br', selector: '.mensagens-container,.chat-container', label: 'Compras.gov.br (container)' },

    // ── BLL Compras (bllcompras.com) ─────────────────────────────────────────
    // Sistema Asp.NET clássico — IDs tendem a ser descritivos.
    // 🔶 estimado
    { host: 'bllcompras.com',          selector: '#divMensagens',                         label: 'BLL Compras' },
    { host: 'bllcompras.com',          selector: '#pnlMensagens,[id*="Mensagem"]',         label: 'BLL Compras (panel)' },

    // ── Licitar Digital (app2.licitardigital.com.br) ──────────────────────────
    // React SPA. Sala de disputa provavelmente tem um container de chat.
    // 🔶 estimado
    { host: 'licitardigital.com.br',   selector: '[class*="mensagem"],[class*="Mensagem"]', label: 'Licitar Digital' },
    { host: 'licitardigital.com.br',   selector: '[class*="chat"],[data-testid*="chat"]',   label: 'Licitar Digital (alt)' },

    // ── BEC-SP (bec.sp.gov.br) ───────────────────────────────────────────────
    // Sistema legado — JSF/Java. IDs costumam ser explícitos.
    // ❓ desconhecido
    { host: 'bec.sp.gov.br',           selector: '#chatContainer,#divChat',               label: 'BEC-SP' },

    // ── Compras RS ────────────────────────────────────────────────────────────
    // ❓ desconhecido
    { host: 'comprasrs.com.br',        selector: '[id*="chat"],[class*="chat"]',           label: 'Compras RS' },

    // ── Compras RS (domínio gov) ───────────────────────────────────────────
    { host: 'comprasrs.rs.gov.br',     selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Compras RS (gov)' },
    { host: 'compras.rs.gov.br',       selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Compras RS (portal)' },

    // ── ComprasNet / Compras.gov (domínios alternativos) ──────────────────
    { host: 'comprasnet.gov.br',       selector: '#chat-messages,[id*="chat"],[class*="chat"]', label: 'ComprasNet (gov)' },
    { host: 'compras.dados.gov.br',    selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Compras Gov Dados' },

    // ── Licitações-e (BB) ───────────────────────────────────────────────────
    { host: 'licitacoes-e.com.br',     selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Licitações-e (BB)' },

    // ── BNC ─────────────────────────────────────────────────────────────────
    { host: 'bnc.org.br',              selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'BNC' },

    // ── Compras MG ──────────────────────────────────────────────────────────
    { host: 'compras.mg.gov.br',       selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Compras MG' },

    // ── Prefeitura SP / Licitações Cidades / PR / BA / Neoenergia ─────────
    { host: 'prefeitura.sp.gov.br',    selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Prefeitura SP' },
    { host: 'licitacoescidades.caixa.gov.br', selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Licitações Cidades' },
    { host: 'celepar7.pr.gov.br',      selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Penélope PR' },
    { host: 'cidadao.ba.gov.br',       selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Cidadão BA' },
    { host: 'fornecedores.neoenergia.com', selector: '[id*="chat"],[class*="chat"],[class*="mensagem"]', label: 'Neoenergia Compras' },

    // ── Pública Digital ──────────────────────────────────────────────────────
    // ❓ desconhecido
    { host: 'publicadigital.com.br',   selector: '[class*="chat"],[id*="chat"]',           label: 'Pública Digital' },

    // ── Genérico ─────────────────────────────────────────────────────────────
    // Último recurso: combinação ampla de padrões comuns em portais BR
    { host: null, selector: [
        '[id="chat-messages"]',
        '[id="divMensagens"]',
        '[id="chatContainer"]',
        '[class*="ChatMessages"]',
        '[class*="chat-messages"]',
        '[class*="mensagens-chat"]',
        '[aria-label*="chat"],[aria-label*="mensagem"]',
      ].join(','), label: 'Genérico' },
  ];

  // Hashes recentes para deduplicação
  const seen = new Set();

  // Histórico de mensagens desta sessão (mantido em memória na página)
  const chatHistory = [];
  const HISTORY_MAX = 300;

  function pushHistory(text, isPreScan) {
    chatHistory.push({ text: text.slice(0, 300), ts: Date.now(), pre: isPreScan });
    if (chatHistory.length > HISTORY_MAX) chatHistory.shift();
  }

  function playAlertSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(660, now + 0.22);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);

      setTimeout(() => ctx.close().catch(() => {}), 450);
    } catch {}
  }

  function showAlertReaction(payload) {
    const keywords = Array.isArray(payload?.keywords) ? payload.keywords : [];
    const title = payload?.sessionTitle || document.title || 'Sessão ativa';

    const existing = document.getElementById('la-alert-banner');
    if (existing) existing.remove();

    const banner = document.createElement('div');
    banner.id = 'la-alert-banner';
    banner.style.cssText = [
      'position:fixed', 'right:16px', 'bottom:16px',
      'z-index:2147483647', 'max-width:360px',
      'background:linear-gradient(135deg,#1d4ed8,#2563eb)',
      'color:#fff', 'border-radius:12px', 'padding:12px 14px',
      'box-shadow:0 12px 30px rgba(30,64,175,.45)',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      'font-size:13px', 'line-height:1.35',
      'transform:translateY(12px)', 'opacity:0',
      'transition:transform .2s ease, opacity .2s ease'
    ].join(';');

    const kwText = keywords.length ? keywords.join(', ') : 'palavra-chave';
    banner.innerHTML =
      '<div style="font-weight:700;margin-bottom:4px">🔔 Palavra-chave detectada</div>' +
      `<div style="opacity:.95;margin-bottom:4px">${escapeHtml(kwText)}</div>` +
      `<div style="opacity:.75;font-size:12px">${escapeHtml(title)}</div>`;

    document.body.appendChild(banner);
    requestAnimationFrame(() => {
      banner.style.transform = 'translateY(0)';
      banner.style.opacity = '1';
    });

    setTimeout(() => {
      banner.style.transform = 'translateY(10px)';
      banner.style.opacity = '0';
      setTimeout(() => banner.remove(), 220);
    }, 4500);

    playAlertSound();
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function djb2(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = (h * 33 ^ str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  // ─── Detecta keyword no texto e dispara alerta ────────────────────────────
  function checkText(text) {
    const trimmed = text.trim();
    if (!trimmed || !cfg.keywords.length || !cfg.apiToken) return;

    const lower   = trimmed.toLowerCase();
    const matched = cfg.keywords.filter(kw => kw && lower.includes(kw.toLowerCase()));
    if (!matched.length) return;

    const key = djb2(trimmed.slice(0, 300) + matched.sort().join('|'));
    if (seen.has(key)) return;
    seen.add(key);
    setTimeout(() => seen.delete(key), 3_600_000);

    chrome.runtime.sendMessage({
      type: 'KEYWORD_DETECTED',
      payload: {
        keywords:     matched,
        sessionUrl:   location.href,
        sessionTitle: document.title,
        textSnippet:  trimmed.slice(0, 400),
        serverUrl:    cfg.serverUrl,
        apiToken:     cfg.apiToken,
      },
    });
  }

  // ─── Inicia observação no container encontrado ────────────────────────────
  function attachObserver(el, label) {
    if (observer) observer.disconnect();
    chatEl = el;
    monitorState.monitoring = true;
    monitorState.label = label;

    // Destaque visual: borda azul pontilhada
    el.style.outline = '2px dashed #2563eb';
    el.style.outlineOffset = '2px';
    el.setAttribute('data-liciteagora', 'monitorando');

    observer = new MutationObserver((mutations) => {
      let added = '';
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.ELEMENT_NODE) {
            added += node.textContent || '';
          }
        }
        if (m.type === 'characterData') added += m.target.textContent || '';
      }
      if (added.trim()) {
        pushHistory(added.trim(), false);
        chrome.runtime.sendMessage({
          type: 'CHAT_MESSAGE',
          payload: {
            sessionUrl:   location.href,
            sessionTitle: document.title,
            text:         added.trim().slice(0, 300),
            ts:           Date.now(),
          },
        });
        checkText(added);
      }
    });

    observer.observe(el, { childList: true, subtree: true, characterData: true });

    // ── Pré-scan: lê todo o conteúdo já visível no chat ──────────────────
    initialScan(el, label);

    // Notifica popup com o label do container detectado
    chrome.runtime.sendMessage({
      type: 'CHAT_DETECTED',
      payload: { label, selector: cfg.chatSelector || label },
    });

    console.log(`[LiciteAgora] Monitorando "${label}" — ${el.tagName}#${el.id || ''}${el.className ? '.' + String(el.className).trim().split(/\s+/)[0] : ''}`);
  }

  // ─── Pré-scan: lê histórico existente ao iniciar monitoramento ──────────
  function initialScan(el, label) {
    // Coleta todas as "linhas" do chat já visíveis — cada filho direto = uma mensagem
    let entries = Array.from(el.children).map(child =>
      (child.innerText || child.textContent || '').trim()
    ).filter(t => t.length > 0);

    // Fallback: sem filhos, lê o elemento inteiro como bloco
    if (!entries.length) {
      const full = (el.innerText || el.textContent || '').trim();
      if (full) entries = full.split('\n').map(l => l.trim()).filter(l => l.length > 3);
    }

    // Registra no histórico local (marcadas como pré-existentes)
    entries.forEach(t => pushHistory(t, true));

    // Verifica keywords no conteúdo histórico e dispara relay
    const matches = [];
    if (cfg.keywords.length && cfg.apiToken) {
      entries.forEach(text => {
        const lower = text.toLowerCase();
        const hit = cfg.keywords.filter(kw => kw && lower.includes(kw.toLowerCase()));
        if (hit.length) {
          matches.push({ text: text.slice(0, 200), keywords: hit });
        }
      });

      // Envia UMA notificação consolidada para todos os matches históricos
      if (matches.length > 0) {
        const allKws = [...new Set(matches.flatMap(m => m.keywords))];
        const snippet = matches[0].text.slice(0, 300);
        // Adiciona ao seen para evitar re-disparo pelo MutationObserver
        matches.forEach(m => {
          const key = djb2(m.text.slice(0, 300) + allKws.sort().join('|'));
          seen.add(key);
        });
        chrome.runtime.sendMessage({
          type: 'KEYWORD_DETECTED',
          payload: {
            keywords:     allKws,
            sessionUrl:   location.href,
            sessionTitle: document.title,
            textSnippet:  snippet + (matches.length > 1 ? ` (+${matches.length - 1} ocorrência(s))` : ''),
            serverUrl:    cfg.serverUrl,
            apiToken:     cfg.apiToken,
          },
        });
      }
    }

    // Envia o histórico pré-existente como baseline (servidor guarda, não pusha)
    if (entries.length > 0) {
      chrome.runtime.sendMessage({
        type: 'CHAT_HISTORY',
        payload: {
          sessionUrl:   location.href,
          sessionTitle: document.title,
          entries:      entries.slice(-150),
        },
      });
    }

    chrome.runtime.sendMessage({
      type: 'INITIAL_SCAN_DONE',
      payload: {
        sessionUrl:   location.href,
        sessionTitle: document.title,
        label,
        total:   entries.length,
        matches,
      },
    });

    monitorState.preScan = {
      label,
      total: entries.length,
      matches,
      at: new Date().toISOString(),
    };

    console.log(`[LiciteAgora] Pré-scan: ${entries.length} msgs, ${matches.length} keyword(s) encontrada(s) no histórico`);
  }

  // ─── Licitanet sessão pública — Inertia.js data-page monitor ─────────────
  // www.licitanet.com.br/sessao/{id}: app Inertia.js (Laravel + Vue).
  // As mensagens ficam em div#app[data-page] → props.messages.data[].message.
  // Novas mensagens chegam via XHR parcial do Inertia.js com header X-Inertia.
  function setupInertiaMonitor() {
    const app = document.getElementById('app');
    if (!app) return false;
    monitorState.monitoring = true;
    monitorState.label = 'Licitanet (sessão pública)';
    monitorState.preScan = null;

    const processMessages = (messages) => {
      if (!Array.isArray(messages)) return;
      messages.forEach(m => {
        if (!m?.message) return;
        const text = String(m.message);
        pushHistory(text, true);
        checkText(text);
      });
    };

    const parseInertiaPage = (raw) => {
      try {
        const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const msgs = data?.props?.messages?.data;
        if (msgs) processMessages(msgs);
      } catch {}
    };

    // 1. Mensagens já carregadas na página (SSR inicial)
    parseInertiaPage(app.getAttribute('data-page'));

    // 2. Intercepta fetch para capturar atualizações parciais do Inertia.js
    const origFetch = window.fetch;
    window.fetch = async function(...args) {
      const res = await origFetch.apply(this, args);
      const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
      if (url.includes('/sessao/')) {
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          res.clone().json().then(data => {
            if (data?.props?.messages?.data) processMessages(data.props.messages.data);
          }).catch(() => {});
        }
      }
      return res;
    };

    chrome.runtime.sendMessage({
      type: 'CHAT_DETECTED',
      payload: { label: 'Licitanet (sessão pública)', selector: 'inertia:messages' },
    });
    console.log('[LiciteAgora] Monitorando Licitanet via Inertia.js data-page');
    return true;
  }

  // ─── Auto-detecção por portal ─────────────────────────────────────────────
  function autoDetect() {
    const host = location.hostname.replace(/^www\./, '');

    // Primeiro tenta seletor salvo manualmente pelo usuário
    if (cfg.chatSelector) {
      const el = document.querySelector(cfg.chatSelector);
      if (el) { attachObserver(el, 'Selecionado manualmente'); return true; }
    }

    // Licitanet sessão pública (www.licitanet.com.br/sessao/*) — Inertia.js
    if (host === 'licitanet.com.br' && location.pathname.startsWith('/sessao/')) {
      return setupInertiaMonitor();
    }

    for (const entry of PORTAL_SELECTORS) {
      if (entry.host && !host.includes(entry.host)) continue;
      try {
        const el = document.querySelector(entry.selector);
        if (el) { attachObserver(el, entry.label); return true; }
      } catch { /* seletor inválido, ignora */ }
    }

    return false;
  }

  // ─── Modo "apontar chat": efeito spotlight via box-shadow ───────────────
  let highlighted = null;

  function injectPickStyles() {
    if (document.getElementById('la-styles')) return;
    const s = document.createElement('style');
    s.id = 'la-styles';
    s.textContent = `
      /* Elemento em destaque — box-shadow cria a cortina escura */
      .la-spotlight {
        position: relative !important;
        z-index: 2147483646 !important;
        outline: 3px solid #f97316 !important;
        outline-offset: 5px !important;
        border-radius: 6px !important;
        box-shadow: 0 0 0 9999px rgba(15,23,42,0.82) !important;
        transition: outline-color .1s !important;
      }
      /* Flash verde de confirmação */
      .la-confirmed {
        position: relative !important;
        z-index: 2147483646 !important;
        outline: 4px solid #22c55e !important;
        outline-offset: 5px !important;
        border-radius: 6px !important;
        box-shadow:
          0 0 0 9999px rgba(15,23,42,0.82),
          0 0 30px 8px rgba(34,197,94,0.5) !important;
        animation: la-confirm 0.7s ease-out forwards !important;
      }
      @keyframes la-confirm {
        0%   { box-shadow: 0 0 0 9999px rgba(15,23,42,.82), 0 0  0px rgba(34,197,94,0  ); }
        40%  { box-shadow: 0 0 0 9999px rgba(15,23,42,.82), 0 0 40px rgba(34,197,94,.8 ); }
        100% { box-shadow: 0 0 0 9999px rgba(15,23,42,.82), 0 0  0px rgba(34,197,94,0  ); }
      }
      /* Banner flutuante */@keyframes la-drop-in {
        from { opacity:0; transform:translateX(-50%) translateY(-16px); }
        to   { opacity:1; transform:translateX(-50%) translateY(0);     }
      }
      @keyframes la-glow {
        0%,100% { box-shadow: 0 4px 20px rgba(124,58,237,.4); }
        50%      { box-shadow: 0 4px 32px rgba(124,58,237,.8); }
      }
    `;
    document.head.appendChild(s);
  }

  function onMouseOver(e) {
    const target = e.target;
    if (!target || target.id === 'la-pick-banner' || target === highlighted) return;
    if (highlighted) highlighted.classList.remove('la-spotlight');
    highlighted = target;
    target.classList.add('la-spotlight');
  }

  function enterPickMode() {
    injectPickStyles();
    document.body.style.cursor = 'crosshair';
    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('click',     onPickClick,  true);
    document.addEventListener('keydown',   onPickKeydown, true);

    const banner = document.createElement('div');
    banner.id = 'la-pick-banner';
    banner.style.cssText = [
      'position:fixed', 'top:20px', 'left:50%',
      'z-index:2147483648',
      'background:linear-gradient(135deg,#4f46e5,#7c3aed)',
      'color:white', 'padding:11px 24px', 'border-radius:100px',
      'font-size:14px', 'font-weight:600',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      'pointer-events:none', 'white-space:nowrap', 'user-select:none',
      'animation:la-drop-in .3s ease-out forwards, la-glow 1.8s ease-in-out infinite',
    ].join(';');
    banner.innerHTML = '🎯 Clique na <strong>área do chat</strong> <span style="opacity:.55;font-weight:400;">· ESC cancela</span>';
    document.body.appendChild(banner);
  }

  function exitPickMode() {
    document.body.style.cursor = '';
    document.getElementById('la-pick-banner')?.remove();
    document.removeEventListener('mouseover', onMouseOver,   true);
    document.removeEventListener('click',     onPickClick,   true);
    document.removeEventListener('keydown',   onPickKeydown, true);
    if (highlighted) { highlighted.classList.remove('la-spotlight'); highlighted = null; }
  }

  function onPickKeydown(e) {
    if (e.key === 'Escape') exitPickMode();
  }

  function onPickClick(e) {
    e.preventDefault(); e.stopPropagation();
    const el = highlighted;
    if (!el) { exitPickMode(); return; }

    // Para o pick: remove classes de hover, mostra confirmação
    document.getElementById('la-pick-banner')?.remove();
    document.body.style.cursor = '';
    document.removeEventListener('mouseover', onMouseOver,   true);
    document.removeEventListener('click',     onPickClick,   true);
    document.removeEventListener('keydown',   onPickKeydown, true);
    el.classList.remove('la-spotlight');
    el.classList.add('la-confirmed');
    highlighted = null;

    setTimeout(() => {
      el.classList.remove('la-confirmed');
      const selector = el.id ? `#${el.id}` : buildSelector(el);
      chrome.storage.local.set({ chatSelector: selector }, () => {
        cfg.chatSelector = selector;
        attachObserver(el, 'Selecionado manualmente');
        chrome.runtime.sendMessage({ type: 'PICK_DONE', payload: { selector } });
      });
    }, 750);
  }

  function buildSelector(el) {
    // Tenta classe única, senão usa tag + posição
    const classes = Array.from(el.classList).filter(c => !c.match(/^(active|open|hover|focus|selected)$/i));
    if (classes.length) return '.' + classes.slice(0, 2).join('.');
    const tag = el.tagName.toLowerCase();
    const parent = el.parentElement;
    if (!parent) return tag;
    const idx = Array.from(parent.children).indexOf(el) + 1;
    return `${buildSelector(parent)} > ${tag}:nth-child(${idx})`;
  }

  // ─── Mensagens vindas do popup ────────────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'ALERT_REACTION') {
      showAlertReaction(msg.payload);
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === 'START_PICK') {
      enterPickMode();
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'CLEAR_SELECTOR') {
      cfg.chatSelector = null;
      chrome.storage.local.remove('chatSelector');
      if (chatEl) { chatEl.style.outline = ''; chatEl = null; }
      if (observer) { observer.disconnect(); observer = null; }
      monitorState = { monitoring: false, label: 'Não detectado', preScan: null };
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'FORCE_RESCAN') {
      if (chatEl && monitorState.monitoring) {
        seen.clear();
        initialScan(chatEl, monitorState.label);
        sendResponse({ ok: true, msg: 'rescan iniciado' });
      } else {
        sendResponse({ ok: false, msg: 'chat não monitorado' });
      }
      return;
    }

    if (msg.type === 'GET_STATUS') {
      sendResponse({
        monitoring: monitorState.monitoring,
        label: monitorState.label,
        keywords: cfg.keywords.length,
        historyCount: chatHistory.length,
        history: chatHistory.slice(-50),
        preScan: monitorState.preScan,
        sessionUrl: location.href,
        sessionTitle: document.title,
      });
      return;
    }
  });

  // ─── Bootstrap ───────────────────────────────────────────────────────────
  function init() {
    chrome.storage.local.get(['keywords', 'apiToken', 'chatSelector', 'extensionMonitors'], (data) => {
      cfg.keywords     = data.keywords     || [];
      cfg.apiToken     = data.apiToken     || '';

      // Seletor manual da aba Apontar Chat (legado) OU seletor da aba Pregões
      cfg.chatSelector = data.chatSelector || null;

      // Verifica se algum monitor da aba Pregões aponta para esta URL
      const monitors = data.extensionMonitors || {};
      if (!cfg.chatSelector) {
        const currentBase = location.href.split('?')[0];
        for (const m of Object.values(monitors)) {
          if (m.selector && m.url && location.href.startsWith(m.url.split('?')[0])) {
            cfg.chatSelector = m.selector;
            break;
          }
        }
      }

      const found = autoDetect();

      // Se não achou de primeira, aguarda a página terminar de renderizar (SPAs)
      if (!found) {
        let tries = 0;
        const retry = setInterval(() => {
          if (autoDetect() || ++tries > 20) clearInterval(retry);
        }, 500);
      }

      // Avisa background da sessão ativa
      chrome.runtime.sendMessage({
        type: 'SESSION_ACTIVE',
        payload: { sessionUrl: location.href, sessionTitle: document.title },
      });
    });

    // Atualiza config ao vivo quando popup salvar
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;

      if (changes.keywords) {
        cfg.keywords = changes.keywords.newValue || [];
        if (cfg.keywords.length > 0) {
          if (chatEl && monitorState.monitoring) {
            seen.clear();
            initialScan(chatEl, monitorState.label);
          } else if (cfg.apiToken) {
            // Chat ainda não detectado — tenta detectar agora e escanear
            autoDetect();
          }
        }
      }

      if (changes.apiToken) {
        cfg.apiToken = changes.apiToken.newValue;
        if (cfg.apiToken && cfg.keywords.length > 0) {
          if (chatEl && monitorState.monitoring) {
            seen.clear();
            initialScan(chatEl, monitorState.label);
          } else {
            autoDetect();
          }
        }
      }

      if (changes.chatSelector) cfg.chatSelector = changes.chatSelector.newValue;
    });

    // Auto-sync periódico: re-tenta detectar chat a cada 30s se ainda não monitorando
    setInterval(() => {
      if (!monitorState.monitoring && cfg.apiToken && cfg.keywords.length > 0) {
        autoDetect();
      }
    }, 30_000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
