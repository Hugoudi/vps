# Plano de Implementação - LiciteAgora Intelligence Platform

## Fase 1: Extração de Dados Municipais (Querido Diário)

### 1.1 Estrutura de Diretórios
```
scrapers/municipal-gazettes/
├── spiders/
│   ├── template_gazette.py
│   └── [uf]_[municipio].py
├── pipelines.py
├── settings.py
└── requirements.txt
```

### 1.2 Implementação
- Fork do repositório Querido Diário
- Adaptação dos spiders para focar em licitações
- Pipeline de extração: PDF → texto → entidades CNPJ/valor
- Armazenamento em `MarketPrice` e `Bid` tables

## Fase 2: Motor de Cruzamento (Base dos Dados)

### 2.1 Scripts de Cruzamento
```
scripts/cross-reference/
├── cnpj_validation.py      # Valida CNPJs na Receita Federal
├── price_analysis.py       # Compara com preços de mercado
├── company_relationships.py # Detecta relações entre empresas
└── anomaly_detection.py    # Identifica padrões suspeitos
```

### 2.2 Integração com Prisma
- Novas tabelas: `CompanyRelationship`, `FraudAlert`, `PriceAnomaly`
- Jobs diários de cruzamento automático
- API endpoints para consulta de relacionamentos

## Fase 3: Detecção de Fraudes (Serenata/Rosie)

### 3.1 Modelo de Machine Learning
```
ai/fraud-detection/
├── models/
│   ├── price_outlier.py
│   ├── company_pattern.py
│   └── cartel_detection.py
├── training/
│   └── historical_fraud_cases.py
└── alerts/
    └── alert_generator.py
```

### 3.2 Tipos de Alerta
- **Preço Suspeito**: 50% acima da média do mercado
- **Cartel Detectado**: Mesmos sócios em empresas concorrentes
- **Empresa Fantasma**: Endereço não existe ou é terreno baldio
- **Conflito de Interesse**: Servidor público como sócio

## Fase 4: Grafo Societário (Sócios Brasil)

### 4.1 Banco de Dados de Relacionamentos
```sql
-- Novas tabelas
CREATE TABLE company_owners (
    cnpj_empresa TEXT,
    documento_socio TEXT,
    nome_socio TEXT,
    qualificacao TEXT
);

CREATE TABLE company_relationships (
    cnpj_origem TEXT,
    cnpj_destino TEXT,
    tipo_relacao TEXT,
    FORCA INTEGER
);
```

### 4.2 Queries de Inteligência
- Empresas com sócios em comum na mesma licitação
- Rede de relacionamentos entre vencedores
- Detecção de holdings e grupos econômicos

## Oportunidades de Monetização

### 1. **Inteligência Premium**
- Alertas personalizados por CNPJ/segmento
- Relatórios de concorrência por região
- Análise de preços e margens

### 2. **API para Terceiros**
- Dados enriquecidos para outras plataformas
- Consulta de relacionamentos societários
- Histórico de preços e tendências

### 3. **Monitoramento Automático**
- Alertas de novas licitações por perfil
- Notificação de concorrentes
- Análise de chances de sucesso

## Vantagem Competitiva

1. **Dados Exclusivos**: Licitações municipais não disponíveis em outro lugar
2. **Inteligência Real**: ML que aprende com cada nova licitação
3. **Relacionamentos**: Único grafo societário do mercado
4. **Velocidade**: Processamento em tempo real

## Timeline

- **Mês 1**: Implementação extração municipal (10 municípios piloto)
- **Mês 2**: Motor de cruzamento e validação CNPJ
- **Mês 3**: Modelo de detecção de fraudes básico
- **Mês 4**: Grafo societário completo
- **Mês 5**: Dashboard de inteligência avançada

## Investimento Necessário

- **Infraestrutura**: $500/mês (GPU para ML, banco de dados)
- **Dados**: $200/mês (APIs externas, mirrors)
- **Desenvolvimento**: 2 desenvolvedores full-time por 5 meses

## ROI Estimado

- **Mês 6**: 50 empresas pagando $200/mês = $10k/mês
- **Mês 12**: 200 empresas = $40k/mês
- **Mês 18**: 500 empresas = $100k/mês

## Próximos Passos

1. Clonar repositório Querido Diário
2. Implementar spider para 5 municípios piloto
3. Criar pipeline de extração para banco LiciteAgora
4. Desenvolver primeiro modelo de detecção de anomalias
5. Testar com dados históricos existentes
