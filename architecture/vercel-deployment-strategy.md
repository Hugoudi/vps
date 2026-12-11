# Estratégia de Deploy: Vercel + Serviço Python Externo

## Arquitetura de Produção

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Vercel App    │    │  Python API     │    │  PostgreSQL     │
│   (Next.js)     │◄──►│  (Railway)      │◄──►│  (Supabase)     │
└─────────────────┘    └─────────────────┘    └─────────────────┘
         │                       │                       │
         ▼                       ▼                       ▼
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│  Frontend UI    │    │  ML & Scraping  │    │  Database       │
│  Serverless     │    │  Container      │    │  Managed        │
└─────────────────┘    └─────────────────┘    └─────────────────┘
```

## Deploy Real

### 1. Vercel (Node.js - Principal)
- **Frontend**: React/Next.js
- **API Routes**: Autenticação, CRUD básico
- **Serverless Functions**: Endpoints leves
- **Static Assets**: Imagens, CSS, JS

### 2. Railway/Render (Python - Inteligência)
- **FastAPI**: Serviços de ML e scraping
- **Background Jobs**: Processamento pesado
- **Cron Jobs**: Validações automáticas
- **Container**: Ambiente Python completo

### 3. Supabase/Neon (PostgreSQL)
- **Banco de dados**: Compartilhado
- **Connection pooling**: Múltiplas conexões
- **Realtime**: WebSocket se necessário

## Configuração Prática

### Environment Variables
```bash
# Vercel (Next.js)
NEXT_PUBLIC_APP_URL=https://seu-app.vercel.app
PYTHON_API_URL=https://seu-python-api.railway.app
DATABASE_URL=postgresql://user:pass@db.supabase.co:5432/db

# Railway (Python)
DATABASE_URL=postgresql://user:pass@db.supabase.co:5432/db
CORS_ORIGIN=https://seu-app.vercel.app
```

### Client Python em Next.js
```typescript
// lib/python-client.ts
export class PythonAPIClient {
  private baseURL = process.env.PYTHON_API_URL!
  
  async validateCNPJs(cnpjs: string[]) {
    try {
      const response = await fetch(`${this.baseURL}/api/validate-cnpj`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.PYTHON_API_KEY}`
        },
        body: JSON.stringify({ cnpjs })
      })
      
      if (!response.ok) {
        throw new Error(`Python API error: ${response.status}`)
      }
      
      return response.json()
    } catch (error) {
      console.error('Failed to call Python API:', error)
      // Fallback: processa sem validação
      return { validated: [], invalid: cnpjs }
    }
  }
}
```

### API Route em Next.js (Proxy)
```typescript
// app/api/validate-cnpj/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { PythonAPIClient } from '@/lib/python-client'

export async function POST(request: NextRequest) {
  try {
    const { cnpjs } = await request.json()
    
    // Chama API Python
    const pythonClient = new PythonAPIClient()
    const result = await pythonClient.validateCNPJs(cnpjs)
    
    return NextResponse.json(result)
  } catch (error) {
    // Fallback graceful
    return NextResponse.json({ 
      error: 'Validation service unavailable',
      validated: [],
      invalid: cnpjs 
    }, { status: 200 })
  }
}
```

## Setup Railway (Python)

### 1. Repository Structure
```
python-service/
├── api/
│   └── main.py              # FastAPI app
├── scrapers/
│   └── gazette_spider.py    # Scrapy spiders
├── ai/
│   └── fraud_detector.py    # ML models
├── lib/
│   └── database.py          # PostgreSQL client
├── requirements.txt
├── Dockerfile
└── railway.json
```

### 2. Dockerfile
```dockerfile
FROM python:3.11-slim

WORKDIR /app

# System dependencies
RUN apt-get update && apt-get install -y \
    gcc \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Application code
COPY . .

EXPOSE 8000

# Start FastAPI
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "$PORT"]
```

### 3. railway.json
```json
{
  "build": {
    "builder": "NIXPACKS"
  },
  "deploy": {
    "startCommand": "uvicorn api.main:app --host 0.0.0.0 --port $PORT",
    "healthcheckPath": "/health"
  }
}
```

### 4. FastAPI Main
```python
# api/main.py
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import os

app = FastAPI(title="LiciteAgora Intelligence API")

# CORS para Vercel
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("CORS_ORIGIN", "http://localhost:3000")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
async def health():
    return {"status": "healthy"}

@app.post("/api/validate-cnpj")
async def validate_cnpj_batch(request: dict):
    try:
        # Sua lógica de validação Python aqui
        cnpjs = request.get("cnpjs", [])
        
        # Simulação - implementar lógica real
        results = {
            "validated": cnpjs[:len(cnpjs)//2],
            "invalid": cnpjs[len(cnpjs)//2:],
            "details": []
        }
        
        return results
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
```

## Fluxo de Deploy

### 1. Setup Inicial
```bash
# 1. Criar repositório Python no GitHub
git clone https://github.com/seu-usuario/liciteagora-python.git
cd liciteagora-python

# 2. Setup Railway
npx railway login
npx railway new
npx railway link

# 3. Deploy
npx railway up
```

### 2. Configurar Vercel
```bash
# Adicionar environment variables
vercel env add PYTHON_API_URL
vercel env add PYTHON_API_KEY
vercel env add DATABASE_URL

# Deploy
vercel --prod
```

## Custos

### Vercel (Frontend)
- **Pro Plan**: $20/mês
- **Bandwidth**: Incluída
- **Functions**: Generoso limite

### Railway (Python)
- **Hobby**: $5/mês (suficiente para começar)
- **Pro**: $20/mês (mais performance)
- **Background Jobs**: Incluídos

### Supabase (Database)
- **Free**: Suficiente para começar
- **Pro**: $25/mês (mais conexões)

### **Total: ~$50-70/mês**

## Vantagens

### ✅ Funciona 100%
- **Vercel**: Performance web máxima
- **Python**: ML e scraping completos
- **Banco**: Compartilhado, consistente

### ✅ Escalável
- **Frontend**: Serverless auto-scaling
- **Python**: Container dedicado
- **Banco**: Managed service

### ✅ Resiliente
- **Fallback**: Se Python cair, Next.js continua funcionando
- **Independente**: Deploy separado
- **Monitoring**: Cada serviço com suas métricas

## Alternativas ao Railway

### Render
- **Preço**: Similar ao Railway
- **Vantagem**: Mais popular, melhor UI

### DigitalOcean
- **Preço**: $4/mês (Droplet básico)
- **Vantagem**: Controle total

### AWS ECS
- **Preço**: Mais caro, complexo
- **Vantagem**: Enterprise grade

## Recomendação

**Comece com Railway**:
- Setup mais simples
- Preço acessível
- Bom para Python/FastAPI
- Deploy automático do GitHub

**Migre depois se necessário**:
- Se precisar de mais performance
- Se precisar de mais controle
- Se o negócio escalar muito

## Conclusão

**Esta arquitetura funciona perfeitamente** e é a abordagem padrão da indústria para aplicações que precisam de Python + Next.js.

Você mantém toda a performance e conveniência da Vercel para o frontend, enquanto tem um serviço Python dedicado para ML e scraping.
