/**
 * content.js - Versão simplificada para teste
 */

console.log('[Tech Spy] Content script loaded', location.href);
console.log('[Tech Spy] Document ready:', document.readyState);
console.log('[Tech Spy] Body exists:', !!document.body);

// Teste simples: muda o fundo da página para confirmar injeção
document.body.style.border = '5px solid red';

// Envia mensagem para o background
chrome.runtime.sendMessage({
  type: 'DOM_EVENT',
  event: {
    type: 'test',
    url: location.href,
    timestamp: Date.now()
  }
}, (response) => {
  console.log('[Tech Spy] Response from background:', response);
});
