# Script para desativar Cloudflare Turnstile no ambiente local
# Execute: .\scripts\disable-turnstile-local.ps1

Write-Host "Desativando Cloudflare Turnstile para ambiente local..." -ForegroundColor Yellow

# Define variáveis de ambiente temporárias (chaves de teste que sempre passam)
$env:NEXT_PUBLIC_TURNSTILE_SITE_KEY = "1x00000000000000000000AA"
$env:TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA"

Write-Host "Turnstile desativado!" -ForegroundColor Green
Write-Host "Chaves de teste configuradas (sempre passam)" -ForegroundColor Gray
Write-Host ""
Write-Host "Agora inicie o servidor:" -ForegroundColor Cyan
Write-Host "  npm run dev" -ForegroundColor White
Write-Host ""
Write-Host "E acesse:" -ForegroundColor Cyan
Write-Host "  http://localhost:3000/login" -ForegroundColor White
