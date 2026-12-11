function escapeHtml(t) {
  var d = document.createElement("div");
  d.textContent = t;
  return d.innerHTML;
}
var BASE_URL = "https://www.liciteagora.com.br"; // URL fixa de producao
function showToast(msg) {
  var t = document.getElementById("toast");
  t.textContent = msg;
  t.className = "toast show";
  setTimeout(function() { t.className = "toast"; }, 2500);
}
function openSettings() {
  chrome.tabs.create({ url: chrome.runtime.getURL("options.html") });
}
function openDashboard() {
  chrome.tabs.create({ url: BASE_URL + "/monitor" });
}
function getBase(cfg) {
  return BASE_URL;
}

//  Selecao de area: envia START_PICK para o content script da aba 
function doPickArea(tabId, btn) {
  btn.disabled = true;
  btn.textContent = "Aguardando...";
  chrome.tabs.sendMessage(Number(tabId), { type: "START_PICK" }, function(resp) {
    if (chrome.runtime.lastError || !resp) {
      showToast("Nao foi possivel contatar a aba. Recarregue a pagina.");
      btn.disabled = false;
      btn.textContent = "\uD83C\uDFAF Selecionar area";
      return;
    }
    // O popup sera fechado automaticamente quando o usuario interagir com a pagina.
    // Ao reabrir, loadSessions consultara GET_STATUS e exibira a selecao.
    showToast("Clique na area do chat na pagina");
    window.close();
  });
}

//  Limpar selecao manual 
function doClearPick(tabId, li) {
  chrome.tabs.sendMessage(Number(tabId), { type: "CLEAR_SELECTOR" }, function(resp) {
    if (chrome.runtime.lastError) {
      showToast("Erro ao limpar selecao");
      return;
    }
    var badge = li.querySelector(".monitor-badge");
    var btnClear = li.querySelector(".btn-clear-pick");
    var btnPick = li.querySelector(".btn-pick");
    if (badge) { badge.className = "monitor-badge idle"; badge.textContent = "\u00B7 nao monitorando"; }
    if (btnClear) btnClear.style.display = "none";
    if (btnPick) { btnPick.disabled = false; btnPick.textContent = "\uD83C\uDFAF Selecionar area"; }
    showToast("Selecao removida");
  });
}

//  Ativar monitor no servidor 
function setMonitorSynced(btn, li, monitorId) {
  if (li) li.dataset.monitorId = monitorId;
  btn.textContent = "Ativo \u2014 remover";
  btn.className = "btn-monitor synced";
  btn.disabled = false;
}
function setMonitorIdle(btn, li) {
  if (li) delete li.dataset.monitorId;
  btn.textContent = "Monitorar";
  btn.className = "btn-monitor";
  btn.disabled = false;
}

function apiPost(base, token, label, sessionUrl) {
  return fetch(base + "/api/extension-monitors", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
    body: JSON.stringify({ label: label, sessionUrl: sessionUrl })
  }).then(function(r) { return r.json(); });
}
function apiDelete(base, token, monitorId) {
  return fetch(base + "/api/extension-monitors?id=" + encodeURIComponent(monitorId), {
    method: "DELETE",
    headers: { "Authorization": "Bearer " + token }
  }).then(function(r) { return r.json(); });
}

function syncMonitor(label, sessionUrl, btn) {
  var li = btn.closest("li");
  btn.disabled = true;
  btn.textContent = "...";
  chrome.storage.local.get(["apiToken", "serverUrl"], function(cfg) {
    if (!cfg.apiToken) { showToast("Faca login nas configuracoes"); setMonitorIdle(btn, li); return; }
    apiPost(getBase(cfg), cfg.apiToken, label, sessionUrl)
    .then(function(data) {
      if (data.ok && data.monitorId) { setMonitorSynced(btn, li, data.monitorId); showToast("Monitor ativado!"); loadMonitors(); }
      else { setMonitorIdle(btn, li); showToast(data.error || "Erro ao ativar"); }
    }).catch(function() { setMonitorIdle(btn, li); showToast("Erro de conexao"); });
  });
}
function removeMonitor(monitorId, btn, li, onSuccess) {
  btn.disabled = true; btn.textContent = "...";
  chrome.storage.local.get(["apiToken", "serverUrl"], function(cfg) {
    apiDelete(getBase(cfg), cfg.apiToken, monitorId)
    .then(function(data) {
      if (data.ok) { showToast("Monitor removido"); if (onSuccess) onSuccess(); else { setMonitorIdle(btn, li); loadMonitors(); } }
      else { setMonitorSynced(btn, li, monitorId); showToast(data.error || "Erro ao remover"); }
    }).catch(function() { setMonitorSynced(btn, li, monitorId); showToast("Erro de conexao"); });
  });
}

//  Adicionar URL manualmente 
function doAddMonitor() {
  var label = document.getElementById("addLabel").value.trim();
  var url = document.getElementById("addUrl").value.trim();
  var btn = document.getElementById("btnAddMonitor");
  if (!label) { showToast("Informe o nome do pregao"); return; }
  if (!url || !/^https?:\/\/.+/.test(url)) { showToast("URL invalida"); return; }
  btn.disabled = true; btn.textContent = "Aguarde...";
  chrome.storage.local.get(["apiToken", "serverUrl"], function(cfg) {
    if (!cfg.apiToken) { showToast("Faca login primeiro"); btn.disabled = false; btn.textContent = "+ Adicionar Monitor"; return; }
    apiPost(getBase(cfg), cfg.apiToken, label, url)
    .then(function(data) {
      btn.disabled = false; btn.textContent = "+ Adicionar Monitor";
      if (data.ok && data.monitorId) {
        document.getElementById("addLabel").value = "";
        document.getElementById("addUrl").value = "";
        showToast("Monitor adicionado!");
        loadMonitors();
      } else { showToast(data.error || "Erro ao adicionar"); }
    }).catch(function() { btn.disabled = false; btn.textContent = "+ Adicionar Monitor"; showToast("Erro de conexao"); });
  });
}

//  Lista de monitores salvos no servidor 
function loadMonitors() {
  chrome.storage.local.get(["apiToken", "serverUrl"], function(cfg) {
    if (!cfg.apiToken) return;
    fetch(getBase(cfg) + "/api/extension-monitors", { headers: { "Authorization": "Bearer " + cfg.apiToken } })
    .then(function(r) { return r.json(); })
    .then(function(d) {
      var monitors = (d.monitors || []).filter(function(m) { return m.isActive; });
      var list = document.getElementById("monitorsList");
      var empty = document.getElementById("emptyMonitors");
      list.innerHTML = "";
      if (!monitors.length) { empty.style.display = "block"; return; }
      empty.style.display = "none";
      monitors.forEach(function(m) {
        var li = document.createElement("li");
        li.className = "monitor-item";
        li.innerHTML =
          "<div class=\"monitor-info\">" +
            "<div class=\"session-label\">" + escapeHtml(m.label) + "</div>" +
            "<div class=\"session-url\">" + escapeHtml(m.sessionUrl) + "</div>" +
          "</div>" +
          "<button class=\"btn-del-monitor\" data-id=\"" + escapeHtml(m.id) + "\" title=\"Remover\">\uD83D\uDDD1</button>";
        list.appendChild(li);
      });
      list.querySelectorAll(".btn-del-monitor").forEach(function(btn) {
        btn.addEventListener("click", function() {
          var mid = btn.getAttribute("data-id");
          var li = btn.closest("li");
          removeMonitor(mid, btn, null, function() {
            li.remove();
            if (!list.querySelectorAll("li").length) empty.style.display = "block";
          });
        });
      });
    }).catch(function() {});
  });
}

//  Consulta estado atual do content script em cada aba 
function getTabStatus(tabId) {
  return new Promise(function(resolve) {
    try {
      chrome.tabs.sendMessage(Number(tabId), { type: "GET_STATUS" }, function(resp) {
        if (chrome.runtime.lastError) { chrome.runtime.lastError; resolve(null); return; }
        resolve(resp || null);
      });
    } catch(e) { resolve(null); }
  });
}

//  Carrega sessoes e estados 
function loadSessions() {
  var loading = document.getElementById("loading");
  var mainBox = document.getElementById("mainBox");
  var sessionsList = document.getElementById("sessionsList");
  var emptyState = document.getElementById("emptyState");
  var loginBox = document.getElementById("loginBox");

  loading.style.display = "block";
  mainBox.style.display = "none";
  loginBox.style.display = "none";

  chrome.storage.local.get(["apiToken", "serverUrl"], function(cfg) {
    if (!cfg.apiToken) {
      loading.style.display = "none";
      loginBox.style.display = "block";
      return;
    }
    var base = getBase(cfg);

    var sessionsP = new Promise(function(resolve) {
      chrome.runtime.sendMessage({ type: "GET_SESSIONS" }, function(resp) {
        resolve(resp ? (resp.sessions || {}) : {});
      });
    });
    var monitorsP = fetch(base + "/api/extension-monitors", { headers: { "Authorization": "Bearer " + cfg.apiToken } })
      .then(function(r) { return r.json(); }).then(function(d) { return d.monitors || []; }).catch(function() { return []; });

    Promise.all([sessionsP, monitorsP]).then(function(res) {
      var sessions = res[0];
      var monitors = res[1];
      var list = Object.keys(sessions).map(function(tid) {
        return { tabId: Number(tid), label: sessions[tid].title || "Sessao ativa", url: sessions[tid].url || "" };
      });

      // Mapa URL  monitorId para servidor
      var monitorMap = {};
      monitors.forEach(function(m) { if (m.isActive) monitorMap[m.sessionUrl] = m.id; });

      // Consulta estado actual de cada aba (monitora qual elemento?)
      var statusPromises = list.map(function(s) { return getTabStatus(s.tabId); });
      Promise.all(statusPromises).then(function(statuses) {
        loading.style.display = "none";
        mainBox.style.display = "block";
        sessionsList.innerHTML = "";

        if (list.length > 0) {
          list.forEach(function(s, i) {
            var status = statuses[i]; // { monitoring, label } ou null
            var isMonitoring = status && status.monitoring;
            var monLabel = isMonitoring ? status.label : null;
            var mid = monitorMap[s.url] || null;
            var preScan = status && status.preScan ? status.preScan : null;

            var li = document.createElement("li");
            li.className = "session-item";
            if (mid) li.dataset.monitorId = mid;

            var badgeClass = isMonitoring ? "monitor-badge active" : "monitor-badge idle";
            var badgeText = isMonitoring
              ? ("\u25CF " + escapeHtml(monLabel || "Monitorando"))
              : "\u00B7 nao monitorando";

            var pickBtnDisabled = isMonitoring ? "" : "";
            var pickBtnLabel = isMonitoring ? "\uD83D\uDD04 Mudar area" : "\uD83C\uDFAF Selecionar area";

            // Bloco de historico com keywords
            var preScanHtml = "";
            if (preScan && preScan.matches && preScan.matches.length > 0) {
              var matchItems = preScan.matches.slice(0, 5).map(function(m) {
                var kws = m.keywords.map(function(k) { return "<strong>" + escapeHtml(k) + "</strong>"; }).join(", ");
                return "<li style=\"margin-bottom:3px\">" + kws + ": <span style=\"color:#6b7280\">" + escapeHtml(m.text.slice(0, 80)) + (m.text.length > 80 ? "\u2026" : "") + "</span></li>";
              }).join("");
              preScanHtml =
                "<div style=\"margin-top:7px;background:#fef9c3;border:1px solid #fde047;border-radius:6px;padding:6px 8px;font-size:11px;\">" +
                  "<div style=\"font-weight:700;color:#854d0e;margin-bottom:3px\">\uD83D\uDD0D Keyword(s) no hist\u00f3rico (" + preScan.matches.length + " ocorr\u00eancia" + (preScan.matches.length > 1 ? "s" : "") + ")</div>" +
                  "<ul style=\"list-style:none;padding:0;margin:0;color:#78350f\">" + matchItems + "</ul>" +
                "</div>";
            } else if (preScan && preScan.total > 0) {
              preScanHtml =
                "<div style=\"margin-top:5px;font-size:10px;color:#9ca3af\">" +
                  "\uD83D\uDCCB Hist\u00f3rico: " + preScan.total + " msg(s) — nenhuma keyword encontrada" +
                "</div>";
            }

            li.innerHTML =
              "<div class=\"session-header\">" +
                "<div class=\"session-info\">" +
                  "<div class=\"session-label\">" + escapeHtml(s.label) + "</div>" +
                  "<div class=\"session-url\">" + escapeHtml(s.url) + "</div>" +
                  "<div class=\"monitoring-state\">" +
                    "<span class=\"" + badgeClass + "\">" + badgeText + "</span>" +
                    (isMonitoring ? "<button class=\"btn-clear-pick\" data-tab=\"" + s.tabId + "\">\u2715 limpar</button>" : "") +
                  "</div>" +
                  preScanHtml +
                "</div>" +
                "<button class=\"btn-remove\" data-tab=\"" + s.tabId + "\">\u2715</button>" +
              "</div>" +
              "<div class=\"session-controls\">" +
                "<button class=\"btn-pick\" data-tab=\"" + s.tabId + "\">" + pickBtnLabel + "</button>" +
                "<span class=\"spacer\"></span>" +
                "<button class=\"btn-monitor" + (mid ? " synced" : "") + "\" data-tab=\"" + s.tabId + "\" data-url=\"" + escapeHtml(s.url) + "\" data-label=\"" + escapeHtml(s.label) + "\">" +
                  (mid ? "Ativo \u2014 remover" : "Monitorar") +
                "</button>" +
              "</div>";

            sessionsList.appendChild(li);

            // Pick area
            li.querySelector(".btn-pick").addEventListener("click", function(e) {
              doPickArea(s.tabId, e.currentTarget);
            });
            // Clear pick
            var btnClear = li.querySelector(".btn-clear-pick");
            if (btnClear) btnClear.addEventListener("click", function() { doClearPick(s.tabId, li); });
            // Monitor servidor
            li.querySelector(".btn-monitor").addEventListener("click", function(e) {
              var btn = e.currentTarget;
              var mId = li.dataset.monitorId;
              if (mId) removeMonitor(mId, btn, li, function() { setMonitorIdle(btn, li); loadMonitors(); });
              else syncMonitor(s.label, s.url, btn);
            });
          });
          emptyState.style.display = "none";
        } else {
          emptyState.style.display = "block";
        }

        // Sessoes: delegacao para remover sessao local
        sessionsList.addEventListener("click", function(e) {
          var btn = e.target.closest(".btn-remove");
          if (!btn) return;
          var tabId = Number(btn.getAttribute("data-tab"));
          chrome.runtime.sendMessage({ type: "REMOVE_SESSION", tabId: tabId }, loadSessions);
        });

        loadMonitors();
      });
    });
  });
}

document.addEventListener("DOMContentLoaded", function() {
  document.getElementById("btnDashboard").addEventListener("click", openDashboard);
  document.getElementById("btnSettings").addEventListener("click", openSettings);
  document.getElementById("btnLoginSettings").addEventListener("click", openSettings);
  document.getElementById("btnRefresh").addEventListener("click", loadSessions);

  // Selecionar area na aba atual (mesmo sem sessao detectada)
  document.getElementById("btnPickCurrent").addEventListener("click", function() {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      var tab = tabs[0];
      if (!tab || !tab.id) { showToast("Nenhuma aba ativa"); return; }
      if (!tab.url || !tab.url.startsWith("http")) { showToast("Abra um site de licitacao primeiro"); return; }
      chrome.scripting.executeScript(
        { target: { tabId: tab.id }, files: ["content.js"] },
        function() {
          setTimeout(function() {
            chrome.tabs.sendMessage(tab.id, { type: "START_PICK" }, function() {
              if (chrome.runtime.lastError) { /* ignorar - content.js pode ja estar la */ }
              showToast("Clique na area do chat na pagina");
              window.close();
            });
          }, 300);
        }
      );
    });
  });

  loadSessions();
});
