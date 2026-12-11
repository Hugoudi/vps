var SERVER_URL = "https://www.liciteagora.com.br"; // URL fixa de producao

function showStatus(msg, type) {
  var el = document.getElementById("statusMsg");
  el.textContent = msg;
  el.className = "status-msg show " + type;
  if (type === "success") {
    setTimeout(function() { el.className = "status-msg"; }, 4000);
  }
}

function setLoggedIn(yes) {
  document.getElementById("loggedInInfo").className = yes ? "logged-in-info show" : "logged-in-info";
  document.getElementById("btnTest").disabled = !yes;
  var ls = document.getElementById("loginSection");
  ls.style.opacity = yes ? "0.5" : "1";
  ls.style.pointerEvents = yes ? "none" : "auto";
  if (!yes) {
    document.getElementById("tokenDisplay").value = "";
  }
}

function doLogin() {
  var email = document.getElementById("email").value.trim();
  var password = document.getElementById("password").value;
  if (!email || !password) {
    showStatus("Preencha e-mail e senha.", "error");
    return;
  }
  var btn = document.getElementById("btnLogin");
  btn.disabled = true;
  btn.innerHTML = "<span class=\"spinner-inline\"></span> Entrando...";
  showStatus("", "");

  fetch(SERVER_URL + "/api/extension-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email, password: password })
  })
  .then(function(r) {
    if (!r.ok && r.status === 0) throw new Error("sem_resposta");
    return r.text().then(function(txt) {
      try { return JSON.parse(txt); }
      catch(e) { throw new Error("resposta_invalida:" + r.status + ":" + txt.slice(0, 80)); }
    });
  })
  .then(function(data) {
    btn.disabled = false;
    btn.innerHTML = "&#128275; Entrar e Sincronizar";
    if (data.ok && data.token) {
      // Remove serverUrl incorreto (ex: localhost de sessao de dev anterior)
      chrome.storage.local.remove(["serverUrl"], function() {
        chrome.storage.local.set({ apiToken: data.token }, function() {
          setLoggedIn(true);
          document.getElementById("tokenDisplay").value = data.token;
          showStatus("&#10003; Login realizado com sucesso! Token sincronizado.", "success");
          // Notificar background
          chrome.runtime.sendMessage({ type: "CONFIG_UPDATED" });
        });
      });
    } else {
      showStatus(data.error || "Erro ao autenticar.", "error");
    }
  })
  .catch(function(err) {
    btn.disabled = false;
    btn.innerHTML = "&#128275; Entrar e Sincronizar";
    var msg = err && err.message || "";
    if (msg.startsWith("resposta_invalida:")) {
      var parts = msg.split(":");
      showStatus("Erro " + parts[1] + " do servidor. Tente novamente.", "error");
      console.error("[ext-login]", msg);
    } else {
      showStatus("Erro de conex&#227;o. Verifique sua internet.", "error");
      console.error("[ext-login] fetch error:", msg);
    }
  });
}

function doTest() {
  var btn = document.getElementById("btnTest");
  btn.disabled = true;
  btn.textContent = "Testando...";
  chrome.storage.local.get(["apiToken", "serverUrl"], function(cfg) {
    var url = SERVER_URL;
    fetch(url + "/api/extension-monitors", {
      headers: { "Authorization": "Bearer " + (cfg.apiToken || "") }
    })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      btn.disabled = false;
      btn.innerHTML = "&#128268; Testar Conex&#227;o";
      if (data.ok) {
        showStatus("&#10003; Conex&#227;o OK! " + (data.count || 0) + " monitor(es) no servidor.", "success");
      } else {
        showStatus("Erro: " + (data.error || "Resposta inesperada do servidor."), "error");
      }
    })
    .catch(function() {
      btn.disabled = false;
      btn.innerHTML = "&#128268; Testar Conex&#227;o";
      showStatus("Falha na conex&#227;o com o servidor.", "error");
    });
  });
}

function doSaveKeywords() {
  var text = document.getElementById("keywords").value.trim();
  var keywords = text ? text.split("\n").map(function(k) { return k.trim(); }).filter(function(k) { return k.length > 0; }) : [];
  chrome.storage.local.set({ keywords: keywords }, function() {
    showStatus("&#10003; Palavras-chave salvas!", "success");
    chrome.runtime.sendMessage({ type: "CONFIG_UPDATED" });
  });
}

function doLogout() {
  chrome.storage.local.remove(["apiToken"], function() {
    setLoggedIn(false);
    document.getElementById("email").value = "";
    document.getElementById("password").value = "";
    showStatus("Sess&#227;o encerrada. Fa&#231;a login novamente.", "info");
  });
}

function doFetchToken() {
  var btn = document.getElementById("btnFetchToken");
  btn.disabled = true;
  btn.textContent = "Buscando...";
  // Usa credenciais do navegador (cookie de sessao do site)
  fetch(SERVER_URL + "/api/extension-token", {
    method: "GET",
    credentials: "include"
  })
  .then(function(r) { return r.json(); })
  .then(function(data) {
    btn.disabled = false;
    btn.innerHTML = "&#127760; Buscar token do site (j&#225; estou logado)";
    if (data.token) {
      document.getElementById("tokenDisplay").value = data.token;
      showStatus("&#10003; Token obtido do servidor. Clique em Salvar Token para aplicar.", "success");
    } else if (data.error) {
      // Tenta gerar um novo token via POST
      fetch(SERVER_URL + "/api/extension-token", { method: "POST", credentials: "include" })
      .then(function(r2) { return r2.json(); })
      .then(function(d2) {
        if (d2.token) {
          document.getElementById("tokenDisplay").value = d2.token;
          showStatus("&#10003; Token gerado. Clique em Salvar Token para aplicar.", "success");
        } else {
          showStatus("Fa&#231;a login em liciteagora.com.br no navegador primeiro.", "error");
        }
      })
      .catch(function() { showStatus("Erro ao gerar token. Fa&#231;a login no site.", "error"); });
    } else {
      showStatus("Fa&#231;a login em liciteagora.com.br no navegador primeiro.", "error");
    }
  })
  .catch(function() {
    btn.disabled = false;
    btn.innerHTML = "&#127760; Buscar token do site (j&#225; estou logado)";
    showStatus("Erro de conex&#227;o com o servidor.", "error");
  });
}

function doSaveToken() {
  var token = document.getElementById("tokenDisplay").value.trim();
  if (!token) {
    showStatus("Informe um token v&#225;lido.", "error");
    return;
  }
  chrome.storage.local.set({ apiToken: token }, function() {
    setLoggedIn(true);
    showStatus("&#10003; Token salvo e sincronizado com o monitor!", "success");
    chrome.runtime.sendMessage({ type: "CONFIG_UPDATED" });
  });
}

document.addEventListener("DOMContentLoaded", function() {
  // Limpa serverUrl obsoleto do storage (pode estar como www. ou localhost)
  chrome.storage.local.remove(["serverUrl"]);

  document.getElementById("btnLogin").addEventListener("click", doLogin);
  document.getElementById("btnTest").addEventListener("click", doTest);
  document.getElementById("btnSaveKeywords").addEventListener("click", doSaveKeywords);
  document.getElementById("btnLogout").addEventListener("click", doLogout);
  document.getElementById("btnSaveToken").addEventListener("click", doSaveToken);
  document.getElementById("btnFetchToken").addEventListener("click", doFetchToken);
  document.getElementById("btnCopyToken").addEventListener("click", function() {
    var val = document.getElementById("tokenDisplay").value;
    if (!val) { showStatus("Nenhum token para copiar. Fa&#231;a login primeiro.", "error"); return; }
    navigator.clipboard.writeText(val).then(function() {
      showStatus("&#10003; Token copiado!", "success");
    }).catch(function() {
      showStatus("Erro ao copiar. Selecione e copie manualmente.", "error");
    });
  });

  // Permitir Enter no campo senha
  document.getElementById("password").addEventListener("keydown", function(e) {
    if (e.key === "Enter") doLogin();
  });

  // Carregar estado salvo
  chrome.storage.local.get(["apiToken", "keywords"], function(data) {
    if (data.apiToken) {
      setLoggedIn(true);
      document.getElementById("tokenDisplay").value = data.apiToken;
    }
    if (data.keywords && Array.isArray(data.keywords)) {
      document.getElementById("keywords").value = data.keywords.join("\n");
    }
  });
});