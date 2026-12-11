# Implementação 100% Node.js - LiciteAgora Intelligence

## 🎯 Visão Geral

Transformar toda a inteligência de mercado para Node.js/TypeScript rodando inteiramente na Vercel.

```
┌─────────────────────────────────────────────────────────┐
│                    VERCEL ONLY                          │
│  ┌─────────────────┐  ┌─────────────────┐  ┌───────────┐ │
│  │   Next.js App   │  │  Serverless     │  │  Edge     │ │
│  │   (Frontend)    │  │  Functions      │  │  Functions│ │
│  └─────────────────┘  └─────────────────┘  └───────────┘ │
│           │                    │                    │   │
│           ▼                    ▼                    ▼   │
│  ┌─────────────────┐  ┌─────────────────┐  ┌───────────┐ │
│  │  Web Scraping   │  │  ML Models      │  │  Graph    │ │
│  │  Puppeteer      │  │  TensorFlow.js  │  │  Cytoscape│ │
│  └─────────────────┘  └─────────────────┘  └───────────┘ │
└─────────────────────────────────────────────────────────┘
```

## 📦 Stack Node.js Completo

### Web Scraping (Puppeteer/Cheerio)
- ✅ **Puppeteer**: Browser automation para PDFs
- ✅ **Cheerio**: HTML parsing rápido
- ✅ **pdf-parse**: Extração de texto de PDFs
- ✅ **node-fetch**: Requisições HTTP

### Machine Learning (TensorFlow.js)
- ✅ **@tensorflow/tfjs-node**: ML no servidor
- ✅ **@tensorflow/tfjs-node-cpu**: CPU optimization
- ✅ **ml-regression**: Regressão linear simples
- ✅ **simple-statistics**: Análise estatística

### Graph Analysis (Cytoscape.js)
- ✅ **cytoscape**: Análise de grafos no servidor
- ✅ **graphology**: Biblioteca de grafos
- ✅ **ngraph**: Algoritmos de rede

### Data Processing
- ✅ **lodash**: Manipulação de dados
- ✅ **date-fns**: Manipulação de datas
- ✅ **csv-parser**: Processamento de CSV
- ✅ **xlsx**: Planilhas Excel

## 🏗️ Estrutura de Diretórios

```
app/
├── api/                          # API Routes (Vercel)
│   ├── scraping/
│   │   ├── gazettes/route.ts     # Diários municipais
│   │   ├── comprasnet/route.ts   # Comprasnet
│   │   └── pncp/route.ts         # PNCP
│   ├── intelligence/
│   │   ├── cnpj-validate/route.ts # Validação CNPJ
│   │   ├── price-anomaly/route.ts # Detecção anomalias
│   │   └── relationship/route.ts  # Análise relacionamentos
│   └── ml/
│       ├── train/route.ts        # Treinar modelos
│       └── predict/route.ts      # Predições
├── lib/
│   ├── scraping/                 # Web scraping
│   │   ├── gazette-scraper.ts
│   │   ├── pdf-parser.ts
│   │   └── text-extractor.ts
│   ├── ml/                       # Machine Learning
│   │   ├── anomaly-detector.ts
│   │   ├── price-predictor.ts
│   │   └── model-trainer.ts
│   ├── graph/                    # Análise de grafos
│   │   ├── relationship-analyzer.ts
│   │   ├── cartel-detector.ts
│   │   └── network-builder.ts
│   └── validation/               # Validação de dados
│       ├── cnpj-validator.ts
│       └── data-crossref.ts
└── components/                   # Frontend React
    ├── intelligence/
    ├── scraping/
    └── analytics/
```

## 🕷️ Web Scraping Node.js

### Gazette Scraper
```typescript
// lib/scraping/gazette-scraper.ts
import puppeteer from 'puppeteer-core'
import { parse } from 'pdf-parse'
import * as cheerio from 'cheerio'

export class GazetteScraper {
  async scrapeMunicipality(uf: string, municipio: string) {
    const browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    })
    
    try {
      const page = await browser.newPage()
      
      // Acessa portal do município
      await page.goto(`https://diario.${municipio}.${uf}.gov.br`)
      
      // Busca diários recentes
      const gazettes = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href*=".pdf"]'))
        return links.map(link => ({
          url: link.href,
          date: link.textContent?.match(/\d{2}\/\d{2}\/\d{4}/)?.[0],
          title: link.textContent?.trim()
        }))
      })
      
      // Processa cada PDF
      const results = []
      for (const gazette of gazettes) {
        const content = await this.extractPDFContent(page, gazette.url)
        const licitations = this.extractLicitations(content, gazette)
        results.push(...licitations)
      }
      
      return results
    } finally {
      await browser.close()
    }
  }
  
  private async extractPDFContent(page: any, url: string) {
    const response = await page.goto(url)
    const pdfBuffer = await response?.buffer()
    
    if (pdfBuffer) {
      const data = await parse(pdfBuffer)
      return data.text
    }
    
    return ''
  }
  
  private extractLicitations(content: string, gazette: any) {
    const licitations = []
    
    // Padrões regex para licitações
    const patterns = {
      pregao: /PREGÃO.*?Nº\s*(\d+\/\d+).*?OBJETO:\s*(.*?)(?=PREGAO|$)/gis,
      concorrencia: /CONCORRÊNCIA.*?Nº\s*(\d+\/\d+).*?OBJETO:\s*(.*?)(?=CONCORRÊNCIA|$)/gis,
      cnpj: /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g,
      valor: /R\$\s*([\d\.]+,\d{2})/g
    }
    
    // Processa cada tipo de licitação
    for (const [tipo, pattern] of Object.entries(patterns)) {
      if (tipo !== 'cnpj' && tipo !== 'valor') {
        let match
        while ((match = pattern.exec(content)) !== null) {
          const licitation = {
            tipo: tipo.toUpperCase(),
            numero: match[1],
            objeto: match[2].trim(),
            data: gazette.date,
            url: gazette.url,
            cnpjs: this.extractValues(content, patterns.cnpj),
            valores: this.extractValues(content, patterns.valor)
          }
          licitations.push(licitation)
        }
      }
    }
    
    return licitations
  }
  
  private extractValues(content: string, pattern: RegExp): string[] {
    const matches = content.match(pattern) || []
    return matches
  }
}
```

## 🤖 Machine Learning Node.js

### Anomaly Detector
```typescript
// lib/ml/anomaly-detector.ts
import * as tf from '@tensorflow/tfjs-node'
import { mean, standardDeviation } from 'simple-statistics'

export class AnomalyDetector {
  private model: tf.LayersModel | null = null
  
  async trainModel(historicalData: MarketPrice[]) {
    // Prepara dados
    const features = this.prepareFeatures(historicalData)
    const { X, y } = this.createTrainingData(features)
    
    // Cria modelo
    this.model = tf.sequential({
      layers: [
        tf.layers.dense({ inputShape: [X.shape[1]], units: 32, activation: 'relu' }),
        tf.layers.dropout({ rate: 0.2 }),
        tf.layers.dense({ units: 16, activation: 'relu' }),
        tf.layers.dense({ units: 1, activation: 'sigmoid' })
      ]
    })
    
    // Compila
    this.model.compile({
      optimizer: 'adam',
      loss: 'binaryCrossentropy',
      metrics: ['accuracy']
    })
    
    // Treina
    await this.model.fit(X, y, {
      epochs: 50,
      batchSize: 32,
      validationSplit: 0.2
    })
    
    console.log('Model trained successfully')
  }
  
  async detectAnomalies(newData: MarketPrice[]): Promise<AnomalyResult[]> {
    if (!this.model) {
      throw new Error('Model not trained')
    }
    
    const features = this.prepareFeatures(newData)
    const X = tf.tensor2d(features)
    
    const predictions = await this.model.predict(X) as tf.Tensor
    const scores = await predictions.data()
    
    const results: AnomalyResult[] = []
    for (let i = 0; i < newData.length; i++) {
      const isAnomaly = scores[i] > 0.5
      if (isAnomaly) {
        results.push({
          item: newData[i],
          anomalyScore: scores[i],
          severity: this.calculateSeverity(scores[i]),
          justification: this.generateJustification(newData[i], features[i])
        })
      }
    }
    
    X.dispose()
    predictions.dispose()
    
    return results
  }
  
  private prepareFeatures(data: MarketPrice[]): number[][] {
    return data.map(item => [
      Math.log1p(item.price), // Log do preço
      new Date(item.createdAt).getMonth(), // Mês
      new Date(item.createdAt).getFullYear(), // Ano
      this.encodeCategory(item.descricao), // Categoria
      item.descricao.length, // Comprimento da descrição
      this.countKeywords(item.descricao) // Palavras-chave
    ])
  }
  
  private encodeCategory(descricao: string): number {
    const categories = {
      'material_escritorio': 1,
      'informatica': 2,
      'mobiliario': 3,
      'servico_limpeza': 4,
      'servico_manutencao': 5,
      'alimentacao': 6,
      'medico': 7,
      'construcao': 8,
      'transporte': 9,
      'comunicacao': 10
    }
    
    const desc = descricao.toLowerCase()
    for (const [category, keywords] of Object.entries({
      material_escritorio: ['papel', 'caneta', 'lapis', 'caderno'],
      informatica: ['computador', 'notebook', 'impressora'],
      mobiliario: ['mesa', 'cadeira', 'armario'],
      servico_limpeza: ['limpeza', 'higienizacao'],
      servico_manutencao: ['manutencao', 'conserto'],
      alimentacao: ['alimento', 'refeicao'],
      medico: ['medicamento', 'hospital'],
      construcao: ['construcao', 'obra'],
      transporte: ['veiculo', 'transporte'],
      comunicacao: ['telefone', 'internet']
    })) {
      if (keywords.some(keyword => desc.includes(keyword))) {
        return categories[category as keyof typeof categories] || 0
      }
    }
    
    return 0 // outros
  }
  
  private countKeywords(descricao: string): number {
    const keywords = ['urgente', 'emergencial', 'imediato', 'rapido']
    return keywords.filter(keyword => 
      descricao.toLowerCase().includes(keyword)
    ).length
  }
  
  private calculateSeverity(score: number): 'baixa' | 'media' | 'alta' {
    if (score > 0.8) return 'alta'
    if (score > 0.6) return 'media'
    return 'baixa'
  }
  
  private generateJustification(item: MarketPrice, features: number[]): string {
    const justifications = []
    
    // Compara com média histórica
    const avgPrice = this.getHistoricalAverage(item.descricao)
    if (avgPrice && item.price > avgPrice * 1.5) {
      justifications.push(`Preço ${(item.price / avgPrice - 1) * 100}% acima da média`)
    }
    
    // Verifica categoria
    if (features[3] === 0) { // categoria "outros"
      justifications.push('Categoria não identificada')
    }
    
    // Verifica keywords
    if (features[5] > 0) {
      justifications.push('Contém palavras de urgência')
    }
    
    return justifications.join('; ') || 'Padrão incomum detectado'
  }
  
  private getHistoricalAverage(descricao: string): number | null {
    // Implementar busca no banco
    return null
  }
  
  private createTrainingData(features: number[][]): { X: tf.Tensor2D, y: tf.Tensor2D } {
    // Simular dados de treinamento
    const X = tf.tensor2d(features)
    const y = tf.tensor2d(features.map(() => [Math.random() > 0.9 ? 1 : 0])) // 10% anomalias
    
    return { X, y }
  }
}

interface MarketPrice {
  price: number
  descricao: string
  createdAt: string
}

interface AnomalyResult {
  item: MarketPrice
  anomalyScore: number
  severity: 'baixa' | 'media' | 'alta'
  justification: string
}
```

## 🕸️ Graph Analysis Node.js

### Relationship Analyzer
```typescript
// lib/graph/relationship-analyzer.ts
import { Graph } from 'graphology'
import { connectedComponents } from 'graphology-components'
import { clique } from 'graphology-cliques'

export class RelationshipAnalyzer {
  private graph: Graph = new Graph()
  
  buildRelationshipGraph(companies: CompanyData[]) {
    // Adiciona nós
    companies.forEach(company => {
      this.graph.addNode(company.cnpj, {
        razaoSocial: company.razaoSocial,
        socios: company.socios
      })
    })
    
    // Adiciona arestas (relacionamentos)
    for (let i = 0; i < companies.length; i++) {
      for (let j = i + 1; j < companies.length; j++) {
        const company1 = companies[i]
        const company2 = companies[j]
        
        // Verifica sócios em comum
        const commonPartners = this.findCommonPartners(company1, company2)
        
        if (commonPartners.length > 0) {
          this.graph.addEdge(company1.cnpj, company2.cnpj, {
            type: 'shared_partner',
            partners: commonPartners,
            strength: commonPartners.length
          })
        }
      }
    }
  }
  
  analyzeCompetition(bidId: string, competitorCNPJs: string[]): CompetitionAnalysis {
    const subgraph = this.graph.subgraph(competitorCNPJs)
    
    const analysis: CompetitionAnalysis = {
      bidId,
      totalCompetitors: competitorCNPJs.length,
      relatedCompetitors: 0,
      relationships: [],
      cartelSuspects: [],
      riskLevel: 'baixo'
    }
    
    // Analisa relacionamentos diretos
    for (let i = 0; i < competitorCNPJs.length; i++) {
      for (let j = i + 1; j < competitorCNPJs.length; j++) {
        const cnpj1 = competitorCNPJs[i]
        const cnpj2 = competitorCNPJs[j]
        
        if (this.graph.hasEdge(cnpj1, cnpj2)) {
          const edge = this.graph.getEdgeAttributes(cnpj1, cnpj2)
          analysis.relatedCompetitors++
          analysis.relationships.push({
            empresa1: cnpj1,
            empresa2: cnpj2,
            tipo: edge.type,
            forca: edge.strength,
            sociosComuns: edge.partners
          })
        }
      }
    }
    
    // Detecta cliques (possíveis cartéis)
    const cliques = clique.maximalCliques(subgraph)
    for (const cliqueGroup of cliques) {
      if (cliqueGroup.length >= 3) {
        analysis.cartelSuspects.push({
          empresas: cliqueGroup,
          grauConexao: this.calculateConnectionStrength(cliqueGroup)
        })
      }
    }
    
    // Calcula nível de risco
    const relationshipRatio = analysis.relatedCompetitors / analysis.totalCompetitors
    if (relationshipRatio >= 0.5) {
      analysis.riskLevel = 'alto'
    } else if (relationshipRatio >= 0.25) {
      analysis.riskLevel = 'medio'
    }
    
    return analysis
  }
  
  private findCommonPartners(company1: CompanyData, company2: CompanyData): Partner[] {
    const partners1 = new Map(company1.socios.map(p => [p.documento, p]))
    const partners2 = new Map(company2.socios.map(p => [p.documento, p]))
    
    const common: Partner[] = []
    for (const [doc, partner] of partners1) {
      if (partners2.has(doc)) {
        common.push(partner)
      }
    }
    
    return common
  }
  
  private calculateConnectionStrength(cnpjs: string[]): number {
    let totalStrength = 0
    let possibleConnections = 0
    
    for (let i = 0; i < cnpjs.length; i++) {
      for (let j = i + 1; j < cnpjs.length; j++) {
        possibleConnections++
        if (this.graph.hasEdge(cnpjs[i], cnpjs[j])) {
          totalStrength += this.graph.getEdgeAttribute(cnpjs[i], cnpjs[j], 'strength')
        }
      }
    }
    
    return possibleConnections > 0 ? totalStrength / possibleConnections : 0
  }
}

interface CompanyData {
  cnpj: string
  razaoSocial: string
  socios: Partner[]
}

interface Partner {
  documento: string
  nome: string
  qualificacao: string
  tipo: 'PF' | 'PJ'
}

interface CompetitionAnalysis {
  bidId: string
  totalCompetitors: number
  relatedCompetitors: number
  relationships: Relationship[]
  cartelSuspects: CartelSuspect[]
  riskLevel: 'baixo' | 'medio' | 'alto'
}

interface Relationship {
  empresa1: string
  empresa2: string
  tipo: string
  forca: number
  sociosComuns: Partner[]
}

interface CartelSuspect {
  empresas: string[]
  grauConexao: number
}
```

## 📋 API Routes Vercel

### Validação CNPJ
```typescript
// app/api/intelligence/cnpj-validate/route.ts
import { NextRequest, NextResponse } from 'next/server'

export async function POST(request: NextRequest) {
  try {
    const { cnpjs } = await request.json()
    
    const results = await Promise.all(
      cnpjs.map(async (cnpj: string) => {
        const cleanCNPJ = cnpj.replace(/\D/g, '')
        
        if (!isValidCNPJ(cleanCNPJ)) {
          return { cnpj, valid: false, reason: 'CNPJ inválido' }
        }
        
        // Consulta APIs externas
        const [receitaData, brasilData] = await Promise.allSettled([
          queryReceitaFederal(cleanCNPJ),
          queryBrasilAPI(cleanCNPJ)
        ])
        
        const data = receitaData.status === 'fulfilled' ? receitaData.value :
                    brasilData.status === 'fulfilled' ? brasilData.value : null
        
        return {
          cnpj,
          valid: !!data,
          data: data || null,
          source: receitaData.status === 'fulfilled' ? 'receita' : 'brasil'
        }
      })
    )
    
    return NextResponse.json({ results })
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

function isValidCNPJ(cnpj: string): boolean {
  // Implementar validação de dígitos
  return cnpj.length === 14
}

async function queryReceitaFederal(cnpj: string) {
  // Implementar consulta à Receita Federal
  return null
}

async function queryBrasilAPI(cnpj: string) {
  // Implementar consulta à Brasil API
  return null
}
```

## 🚀 Vantagens Node.js Only

### ✅ 100% Vercel
- Single deployment
- Sem gerenciar múltiplos serviços
- CDN global automático
- Serverless scaling

### ✅ TypeScript Everywhere
- Type safety completo
- Single language stack
- Melhor developer experience
- Refactoring seguro

### ✅ Performance
- Cold start otimizado
- Edge functions para queries simples
- Cache integrado
- Menos latência entre serviços

### ✅ Simplicidade
- Menos complexidade operacional
- Debugging mais fácil
- Logs centralizados
- Monitoramento unificado

## ⚠️ Limitações a Considerar

### Machine Learning
- **Modelos mais simples**: TensorFlow.js tem menos algoritmos
- **Performance CPU**: Sem otimizações GPU específicas
- **Memória**: Limitada a 1GB por função

### Web Scraping
- **Puppeteer Edge**: Limitações em edge functions
- **Timeout**: Máximo 60 segundos em funções normais
- **Recursos**: CPU/memory limitados

### Graph Analysis
- **Algoritmos simples**: Sem bibliotecas tão maduras quanto Python
- **Performance**: Grafos grandes podem ser lentos
- **Memória**: Limitações para grafos complexos

## 📈 Estratégia de Migração

### Fase 1 (Semana 1)
- Setup estrutura Node.js
- Implementar validação CNPJ básica
- API routes simples

### Fase 2 (Semana 2)
- Web scraping com Puppeteer
- Extração de PDFs
- Parser de licitações

### Fase 3 (Semana 3)
- Modelo ML básico (TensorFlow.js)
- Detecção de anomalias simples
- API de predição

### Fase 4 (Semana 4)
- Análise de grafos
- Detecção de relacionamentos
- Dashboard completo

## 💰 Custo

### Vercel Pro Plan
- **$20/mês**: Frontend + API functions
- **$0/extra**: Serverless scaling
- **Sem custos extras**: Tudo incluso

### Economia vs Python
- **Python**: $50-70/mês (Railway + extras)
- **Node.js**: $20/mês (apenas Vercel)
- **Economia**: $30-50/mês (60-70% mais barato)

## 🎯 Recomendação

**Vá com Node.js only se:**
- ✅ Quer simplicidade máxima
- ✅ Precisa rodar só na Vercel
- ✅ Modelos ML podem ser mais simples
- ✅ Quer economizar significativamente

**Mantenha Python se:**
- ✅ Precisa de ML avançado
- ✅ Quer os modelos exatos dos repositórios
- ✅ Não se importa com serviço extra
- ✅ Prefere performance de ML máxima

A implementação Node.js é **totalmente viável** e oferece simplicidade e economia incríveis!
