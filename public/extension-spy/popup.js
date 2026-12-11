/**
 * popup.js - Lógica da interface da extensão Tech Spy
 */

let allEvents = [];
let currentTab = 'network';

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
  loadEvents();
  setupTabs();
  setupFilters();
  setupButtons();
  updateStats();
});

// Carrega eventos do background
function loadEvents() {
  chrome.runtime.sendMessage({ type: 'GET_REQUESTS' }, (response) => {
    if (response && response.requests) {
      allEvents = response.requests;
      renderEvents();
      updateStats();
      document.getElementById('status').textContent = `${allEvents.length} eventos`;
    }
  });
  
  // Também pede eventos do content script
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, { type: 'GET_EVENTS' }, (response) => {
        if (response && response.events) {
          allEvents = [...allEvents, ...response.events];
          renderEvents();
          updateStats();
        }
      });
    }
  });
}

// Configura abas
function setupTabs() {
  const tabs = document.querySelectorAll('.tab');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentTab = tab.dataset.tab;
      renderEvents();
    });
  });
}

// Configura filtros
function setupFilters() {
  const filterInput = document.getElementById('filter-input');
  const filterType = document.getElementById('filter-type');
  
  filterInput.addEventListener('input', renderEvents);
  filterType.addEventListener('change', renderEvents);
}

// Configura botões
function setupButtons() {
  document.getElementById('btn-refresh').addEventListener('click', () => {
    loadEvents();
  });
  
  document.getElementById('btn-export').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'EXPORT_REQUESTS' }, () => {
      alert('Exportado para Downloads!');
    });
  });
  
  document.getElementById('btn-clear').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'CLEAR_REQUESTS' }, () => {
      allEvents = [];
      renderEvents();
      updateStats();
      document.getElementById('status').textContent = 'Limpo';
    });
  });
}

// Atualiza estatísticas
function updateStats() {
  const networkCount = allEvents.filter(e => 
    e.type !== 'websocket' && e.type !== 'dom_event' && e.type !== 'websocket_message'
  ).length;
  const wsCount = allEvents.filter(e => 
    e.type === 'websocket' || e.type === 'websocket_message'
  ).length;
  const domCount = allEvents.filter(e => 
    e.type === 'dom_event' || e.type === 'dom_mutation'
  ).length;
  
  document.getElementById('stat-network').textContent = networkCount;
  document.getElementById('stat-ws').textContent = wsCount;
  document.getElementById('stat-dom').textContent = domCount;
}

// Renderiza eventos
function renderEvents() {
  const container = document.getElementById('events-container');
  const filterText = document.getElementById('filter-input').value.toLowerCase();
  const filterType = document.getElementById('filter-type').value;
  
  let filtered = allEvents.filter(event => {
    // Filtro por aba
    if (currentTab === 'network' && (event.type === 'websocket' || event.type === 'websocket_message')) return false;
    if (currentTab === 'websocket' && event.type !== 'websocket' && event.type !== 'websocket_message') return false;
    if (currentTab === 'dom' && event.type !== 'dom_event' && event.type !== 'dom_mutation') return false;
    
    // Filtro por tipo
    if (filterType !== 'all' && event.type !== filterType) return false;
    
    // Filtro por texto
    if (filterText) {
      const json = JSON.stringify(event).toLowerCase();
      return json.includes(filterText);
    }
    
    return true;
  });
  
  // Mostra os 50 mais recentes
  filtered = filtered.slice(-50).reverse();
  
  container.innerHTML = filtered.map(event => {
    const typeClass = event.type === 'websocket' || event.type === 'websocket_message' ? 'websocket' : 
                      event.type === 'dom_event' || event.type === 'dom_mutation' ? 'dom_event' : 'fetch';
    
    const time = new Date(event.timestamp).toLocaleTimeString();
    const details = formatEventDetails(event);
    
    return `
      <div class="event-item ${typeClass}">
        <div class="event-header">
          <span class="event-type">${event.type}</span>
          <span>${time}</span>
        </div>
        ${event.url ? `<div style="color:#94a3b8;font-size:11px;margin-bottom:4px;word-break:break-all">${event.url}</div>` : ''}
        ${details ? `<div class="event-details">${details}</div>` : ''}
      </div>
    `;
  }).join('');
  
  if (filtered.length === 0) {
    container.innerHTML = '<div style="text-align:center;color:#64748b;padding:20px">Nenhum evento encontrado</div>';
  }
}

// Formata detalhes do evento para exibição
function formatEventDetails(event) {
  try {
    if (event.bodyJson) {
      return JSON.stringify(event.bodyJson, null, 2);
    }
    if (event.responseJson) {
      return JSON.stringify(event.responseJson, null, 2);
    }
    if (event.bodyString) {
      return event.bodyString;
    }
    if (event.formData) {
      return JSON.stringify(event.formData, null, 2);
    }
    if (event.message) {
      return JSON.stringify(event.message, null, 2);
    }
    if (event.event) {
      return JSON.stringify(event.event, null, 2);
    }
    if (event.requestHeaders) {
      const relevant = event.requestHeaders.filter(h => 
        h.name.toLowerCase().includes('auth') || 
        h.name.toLowerCase().includes('token') ||
        h.name.toLowerCase().includes('content-type')
      );
      return relevant.length ? JSON.stringify(relevant, null, 2) : JSON.stringify(event.requestHeaders, null, 2);
    }
    return null;
  } catch (e) {
    return '[Erro ao formatar]';
  }
}
