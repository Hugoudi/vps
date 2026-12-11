/**
 * background.js - Service Worker para captura de tráfego de rede
 * Intercepta todas as requisições HTTP/HTTPS e WebSocket
 */

console.log('[Tech Spy] Background service worker loaded');

const capturedRequests = [];
const MAX_REQUESTS = 500;

// Mantém service worker ativo (Manifest V3 workaround)
let keepAlive = setInterval(() => {
  chrome.runtime.getPlatformInfo(() => {});
}, 20000);

chrome.runtime.onStartup.addListener(() => {
  keepAlive = setInterval(() => {
    chrome.runtime.getPlatformInfo(() => {});
  }, 20000);
});

// Intercepta requisições de rede
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.method === 'GET' || details.method === 'POST' || details.method === 'PUT' || details.method === 'DELETE') {
      const request = {
        id: details.requestId,
        url: details.url,
        method: details.method,
        type: details.type,
        timestamp: Date.now(),
        requestHeaders: details.requestHeaders,
        requestBody: details.requestBody,
        tabId: details.tabId
      };
      
      // Captura body para POST/PUT
      if (details.requestBody && details.requestBody.raw) {
        try {
          const decoder = new TextDecoder('utf-8');
          const bodyParts = details.requestBody.raw.map(part => decoder.decode(part.bytes));
          request.bodyString = bodyParts.join('');
          
          // Tenta parsear como JSON
          try {
            request.bodyJson = JSON.parse(request.bodyString);
          } catch {}
          
          // Tenta parsear como FormData
          if (details.requestBody.formData) {
            request.formData = details.requestBody.formData;
          }
        } catch (e) {
          console.error('Error decoding request body:', e);
        }
      }
      
      capturedRequests.push(request);
      if (capturedRequests.length > MAX_REQUESTS) capturedRequests.shift();
    }
  },
  { urls: ['<all_urls>'] },
  ['requestBody', 'extraHeaders']
);

// Intercepta headers de resposta
chrome.webRequest.onCompleted.addListener(
  (details) => {
    const request = capturedRequests.find(r => r.id === details.requestId);
    if (request) {
      request.statusCode = details.statusCode;
      request.responseHeaders = details.responseHeaders;
      
      // Tenta capturar response body via fetch
      if (details.statusCode === 200) {
        fetch(details.url, {
          headers: details.requestHeaders
        }).then(response => response.text()).then(text => {
          request.responseText = text;
          try {
            request.responseJson = JSON.parse(text);
          } catch {}
        }).catch(() => {});
      }
    }
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders', 'extraHeaders']
);

// Intercepta WebSocket handshake
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.url.startsWith('ws://') || details.url.startsWith('wss://')) {
      const wsRequest = {
        id: details.requestId,
        url: details.url,
        type: 'websocket',
        timestamp: Date.now(),
        tabId: details.tabId,
        requestHeaders: details.requestHeaders
      };
      capturedRequests.push(wsRequest);
      if (capturedRequests.length > MAX_REQUESTS) capturedRequests.shift();
    }
  },
  { urls: ['<all_urls>'] },
  ['requestHeaders']
);

// Mensagens do content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'DOM_EVENT') {
    capturedRequests.push({
      type: 'dom_event',
      tabId: sender.tab?.id,
      url: sender.tab?.url,
      timestamp: Date.now(),
      event: message.event
    });
    if (capturedRequests.length > MAX_REQUESTS) capturedRequests.shift();
  }
  
  if (message.type === 'WEBSOCKET_MESSAGE') {
    capturedRequests.push({
      type: 'websocket_message',
      tabId: sender.tab?.id,
      url: sender.tab?.url,
      timestamp: Date.now(),
      message: message.message
    });
    if (capturedRequests.length > MAX_REQUESTS) capturedRequests.shift();
  }
  
  if (message.type === 'GET_REQUESTS') {
    sendResponse({ requests: capturedRequests });
  }
  
  if (message.type === 'CLEAR_REQUESTS') {
    capturedRequests.length = 0;
    sendResponse({ ok: true });
  }
  
  if (message.type === 'EXPORT_REQUESTS') {
    const blob = new Blob([JSON.stringify(capturedRequests, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    chrome.downloads.download({
      url: url,
      filename: `tech-spy-${Date.now()}.json`
    });
    sendResponse({ ok: true });
  }
});
