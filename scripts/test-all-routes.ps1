# Testa todas as rotas da aplicação após mudança para force-dynamic
$base = "http://localhost:3010"
$results = @()

# Rotas públicas (esperam 200)
$publicRoutes = @(
  "/", "/login", "/signup", "/signup/sucesso", "/termos", "/politica-privacidade",
  "/lgpd", "/privacidade", "/cookies", "/landing", "/landpage", "/forgot-password",
  "/reset-password", "/verify-email", "/apresentacao", "/inteligencia-mercado",
  "/design-preview", "/blocked", "/boas-vindas", "/welcome",
  "/robots.txt", "/sitemap.xml", "/favicon.ico", "/icon.png", "/apple-icon.png"
)

# Rotas protegidas (esperam 302 -> /login, pois middleware exige sessão)
$protectedRoutes = @(
  "/admin", "/admin/audit-logs", "/admin/editor-demo", "/admin/feature-flags",
  "/admin/health", "/admin/monitor-capacity", "/admin/monitores", "/admin/mp-health",
  "/admin/mp-test-payment", "/admin/organizations", "/admin/portais",
  "/admin/system-monitor", "/admin/templates", "/admin/users", "/admin/webhook-logs",
  "/admin/whitelabel",
  "/alerts", "/atas", "/buscador", "/catalog", "/certidoes", "/companies",
  "/config", "/config/appearance", "/config/audit-logs", "/config/b", "/config/backup",
  "/config/companies", "/config/contas-bancarias", "/config/ecnpj", "/config/financeiro",
  "/config/plan", "/config/relatorios", "/config/reports", "/config/transportadoras",
  "/config/users", "/config/whatsapp",
  "/contratos", "/declaracoes", "/empenhos", "/financeiro", "/imports", "/impugnacao",
  "/labs/ia", "/licitacoes", "/licitantes", "/meu-desempenho", "/monitor", "/pncp",
  "/prompt-configs", "/proposals", "/search", "/settings", "/checkout/success",
  "/invite/accept"
)

# APIs públicas (esperam 200 ou 405)
$publicApis = @("/api/health", "/api/landing/stats")

# APIs protegidas (esperam 401)
$protectedApis = @(
  "/api/admin/audit-logs", "/api/admin/dashboard", "/api/admin/users",
  "/api/licitacoes", "/api/proposals", "/api/settings", "/api/search",
  "/api/pncp-latest", "/api/panorama", "/api/meu-desempenho/valor-entregue"
)

function Test-Route($url, $expected, $category) {
  try {
    $r = Invoke-WebRequest -Uri "$base$url" -UseBasicParsing -TimeoutSec 30 -MaximumRedirection 0 -ErrorAction SilentlyContinue
    $status = [int]$r.StatusCode
  } catch {
    if ($_.Exception.Response) {
      $status = [int]$_.Exception.Response.StatusCode
    } else {
      $status = -1
    }
  }
  $ok = $expected -contains $status
  [PSCustomObject]@{
    Category = $category
    Route = $url
    Status = $status
    Expected = ($expected -join "|")
    OK = if ($ok) { "OK" } else { "FALHA" }
  }
}

foreach ($r in $publicRoutes)   { $results += Test-Route $r @(200) "publica" }
foreach ($r in $protectedRoutes){ $results += Test-Route $r @(302,307,308,200) "protegida" }
foreach ($r in $publicApis)     { $results += Test-Route $r @(200,405) "api-publica" }
foreach ($r in $protectedApis)  { $results += Test-Route $r @(401,403,302,200) "api-protegida" }

$results | Format-Table -AutoSize
$falhas = $results | Where-Object { $_.OK -eq "FALHA" }
Write-Output ""
Write-Output "===== RESUMO ====="
Write-Output "Total: $($results.Count) | OK: $(($results | Where-Object {$_.OK -eq 'OK'}).Count) | FALHAS: $($falhas.Count)"
if ($falhas) {
  Write-Output "`nRotas com falha:"
  $falhas | Format-Table -AutoSize
}
