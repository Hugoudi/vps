# Arquitetura Híbrida Node.js + Python

## Visão Geral

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Next.js App   │    │  Python APIs    │    │  Banco de Dados │
│   (Node.js)     │◄──►│   (FastAPI)     │◄──►│  PostgreSQL     │
└─────────────────┘    └─────────────────┘    └─────────────────┘
         │                       │                       │
         ▼                       ▼                       ▼
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│  Frontend UI    │    │  ML & Scraping  │    │  Prisma ORM     │
│  React/TSX      │    │  Python Scripts │    │  TypeScript     │
└─────────────────┘    └─────────────────┘    └─────────────────┘
```

## Divisão de Responsabilidades

### Node.js (Next.js) - Camada Principal
- **Frontend**: React components, UI/UX
- **API Routes**: Autenticação, CRUD principal
- **Database**: Prisma ORM, PostgreSQL
- **Auth**: Sessões, RBAC, middleware
- **Deployment**: Vercel, otimizado para web

### Python (FastAPI) - Camada de Inteligência
- **Web Scraping**: Scrapy spiders para diários municipais
- **Machine Learning**: Modelos de detecção de fraudes
- **Data Processing**: Análise de grafos, cruzamento de dados
- **External APIs**: Integração com Receita Federal
- **Background Jobs**: Processamento pesado, cron jobs

## Comunicação Entre Serviços

### 1. API REST (FastAPI)
```python
# python/api/main.py
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="LiciteAgora Intelligence API")

class CNPJValidationRequest(BaseModel):
    cnpjs: List[str]

@app.post("/api/validate-cnpj")
async def validate_cnpj_batch(request: CNPJValidationRequest):
    # Valida CNPJs usando scripts Python
    pass

@app.post("/api/detect-anomalies")
async def detect_price_anomalies(bids: List[Dict]):
    # Detecta anomalias de preço
    pass

@app.post("/api/analyze-relationships")
async def analyze_competition(bid_id: str):
    # Analisa relacionamentos societários
    pass
```

### 2. Client Node.js
```typescript
// lib/python-client.ts
export class PythonAPIClient {
  private baseURL = process.env.PYTHON_API_URL || 'http://localhost:8000'
  
  async validateCNPJs(cnpjs: string[]) {
    const response = await fetch(`${this.baseURL}/api/validate-cnpj`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cnpjs })
    })
    return response.json()
  }
  
  async detectAnomalies(bids: Bid[]) {
    const response = await fetch(`${this.baseURL}/api/detect-anomalies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bids)
    })
    return response.json()
  }
}
```

## Deployment

### Opção 1: Docker Compose (Desenvolvimento)
```yaml
# docker-compose.yml
version: '3.8'
services:
  node-app:
    build: .
    ports:
      - "3000:3000"
    environment:
      - PYTHON_API_URL=http://python-api:8000
    depends_on:
      - python-api
      - postgres
  
  python-api:
    build: ./python
    ports:
      - "8000:8000"
    environment:
      - DATABASE_URL=postgresql://user:pass@postgres:5432/db
    depends_on:
      - postgres
  
  postgres:
    image: postgres:15
    environment:
      - POSTGRES_DB=liciteagora
      - POSTGRES_USER=user
      - POSTGRES_PASSWORD=pass
    volumes:
      - postgres_data:/var/lib/postgresql/data

volumes:
  postgres_data:
```

### Opção 2: Produção Separada
- **Node.js**: Vercel (como está hoje)
- **Python API**: Railway/Render/DigitalOcean
- **Banco**: Supabase/Neon/PostgreSQL dedicado

## Setup do Projeto

### Estrutura de Diretórios
```
liciteagora/
├── app/                    # Next.js (Node.js)
│   ├── api/               # API routes Node.js
│   ├── components/        # React components
│   └── lib/               # Utilitários TS
├── python/                # Python services
│   ├── api/               # FastAPI
│   ├── scrapers/          # Scrapy spiders
│   ├── ai/                # ML models
│   └── lib/               # Utilitários Python
├── docker-compose.yml     # Development
├── Dockerfile.node        # Node.js container
├── Dockerfile.python      # Python container
└── package.json           # Dependencies Node.js
```

### Dockerfile Python
```dockerfile
# python/Dockerfile
FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8000

CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

## Fluxo de Trabalho

### 1. Scraping (Python → Node.js)
```python
# Python coleta dados de diários municipais
# Salva no PostgreSQL via Prisma (Python client)
```

### 2. Validação (Node.js → Python → Node.js)
```typescript
// Node.js dispara validação
const results = await pythonClient.validateCNPJs(cnpjs)
// Node.js processa resultados e atualiza UI
```

### 3. ML Processing (Python → Node.js)
```python
# Python processa dados e gera alertas
# Envia webhook para Node.js
# Node.js exibe notificações ao usuário
```

## Vantagens desta Abordagem

### ✅ Melhor dos dois mundos
- **Performance web**: Next.js otimizado
- **ML poderoso**: Ecossistema Python maduro

### ✅ Escalabilidade independente
- **Frontend**: Escala horizontal no Vercel
- **Python**: Escala separada para jobs pesados

### ✅ Manutenibilidade
- **Código separado**: Cada time no seu ecossistema
- **Deploy independente**: Atualizar ML sem afetar frontend

### ✅ Custo otimizado
- **Node.js**: Serverless, paga só o que usa
- **Python**: Container dedicado só quando necessário

## Migração Gradual

### Fase 1 (Mês 1)
- Setup Docker Compose
- FastAPI básica com 1 endpoint
- Integração CNPJ validation

### Fase 2 (Mês 2)
- Migrate scraping scripts
- API de anomaly detection
- Background jobs

### Fase 3 (Mês 3)
- Deploy produção separada
- Monitoramento e logging
- Otimização de performance

## Considerações

### Segurança
- API keys em environment variables
- Rate limiting entre serviços
- VPN/private network em produção

### Performance
- Cache Redis para resultados ML
- Queue system para jobs pesados
- Connection pooling PostgreSQL

### Monitoramento
- Health checks em ambos serviços
- Metrics separadas
- Logs centralizados
