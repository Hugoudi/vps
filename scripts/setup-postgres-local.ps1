# Configurar PostgreSQL Local para Desenvolvimento
Write-Host "=== CONFIGURANDO POSTGRESQL LOCAL ===" -ForegroundColor Cyan

# Verifica se Docker está instalado
$dockerVersion = docker --version 2>$null
if (-not $?) {
    Write-Host "❌ Docker não encontrado!" -ForegroundColor Red
    Write-Host "Instale Docker Desktop: https://www.docker.com/products/docker-desktop" -ForegroundColor Yellow
    exit 1
}

Write-Host "✅ Docker encontrado: $dockerVersion" -ForegroundColor Green

# Cria container PostgreSQL local (se não existir)
$containerName = "liciteagora-postgres"
$existingContainer = docker ps -a -q -f "name=$containerName" 2>$null

if ($existingContainer) {
    Write-Host "🔄 Container já existe. Iniciando..." -ForegroundColor Yellow
    docker start $containerName | Out-Null
} else {
    Write-Host "🆕 Criando novo container PostgreSQL..." -ForegroundColor Green
    docker run -d `
        --name $containerName `
        -e POSTGRES_USER=postgres `
        -e POSTGRES_PASSWORD=postgres `
        -e POSTGRES_DB=liciteagora `
        -p 5432:5432 `
        -v pgdata:/var/lib/postgresql/data `
        postgres:15-alpine | Out-Null
}

# Aguarda PostgreSQL iniciar
Write-Host "⏳ Aguardando PostgreSQL iniciar..." -ForegroundColor Yellow
Start-Sleep 5

# Cria arquivo .env.local com conexão local
$envLocalContent = @"
# Banco de dados local
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/liciteagora"

# Turnstile desativado para desenvolvimento
NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA

# Ambiente de desenvolvimento
NODE_ENV=development
"@

# Remove arquivo antigo se existir
if (Test-Path ".env.local") {
    Remove-Item ".env.local" -Force
}

# Cria novo arquivo
$envLocalContent | Out-File -FilePath ".env.local" -Encoding UTF8

Write-Host "✅ Arquivo .env.local criado com conexão local" -ForegroundColor Green
Write-Host "" -ForegroundColor White
Write-Host "🗄️  Banco de dados: liciteagora" -ForegroundColor Cyan
Write-Host "🔌 Host: localhost:5432" -ForegroundColor Cyan
Write-Host "👤 Usuário: postgres" -ForegroundColor Cyan
Write-Host "🔑 Senha: postgres" -ForegroundColor Cyan
Write-Host "" -ForegroundColor White
Write-Host "📋 Próximos passos:" -ForegroundColor Yellow
Write-Host "   1. Reinicie o servidor: npm run dev" -ForegroundColor White
Write-Host "   2. Rode as migrations: npx prisma migrate dev" -ForegroundColor White
Write-Host "   3. (Opcional) Seed: npx prisma db seed" -ForegroundColor White
