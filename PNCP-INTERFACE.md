# Como as Licitações do PNCP Aparecerão no Sistema

## 📍 Acesso
**URL:** `/pncp` (nova página criada)

## 🎨 Interface

### Header (Azul)
```
┌─────────────────────────────────────────────────────────┐
│ PORTAL NACIONAL                                         │
│ Licitações PNCP                                         │
│ 23 licitações disponíveis                               │
│                                    [🔄 Buscar Próximas] │
└─────────────────────────────────────────────────────────┘
```

### Card de Licitação
```
┌─────────────────────────────────────────────────────────┐
│ PREFEITURA MUNICIPAL DE TAUBATÉ           [⏰ 6 dias]   │
│                                           [🔑 veículo]   │
│ 📍 SP    💰 R$ 1.170.000                                │
│                                         15/03/2026 10:00 │
│ ┌─────────────────────────────────────────────────────┐ │
│ │ Alienação de veículos, caminhões, ônibus e          │ │
│ │ maquinários, equipamentos os quais se encontram...  │ │
│ └─────────────────────────────────────────────────────┘ │
│                                                          │
│ Prazo: 27 de março de 2026 10:00                        │
│                                    [🔗 Ver no PNCP]     │
└─────────────────────────────────────────────────────────┘
```

## 🔔 Badges de Urgência

| Prazo | Badge | Cor |
|-------|-------|-----|
| Encerrado | `Encerrado` | 🔴 Vermelho |
| 1 dia | `Hoje` | 🔴 Vermelho |
| 2 dias | `Amanhã` | 🔴 Vermelho |
| 3-7 dias | `X dias` | ⚫ Preto |
| 8-15 dias | `X dias` | ⚪ Cinza |
| 16+ dias | `X dias` | ⚪ Outline |

## ⚡ Funcionalidades

### 1. Buscar Próximas
- Botão no header
- Chama `POST /api/pncp-scan`
- Mostra toast com resultado
- Atualiza lista automaticamente

### 2. Ver no PNCP
- Abre link externo
- URL: `https://pncp.gov.br/app/editais/{cnpj}/{ano}/{seq}`

### 3. Filtros Automáticos
- ✅ Apenas licitações com prazo aberto (próximos 30 dias)
- ✅ Keywords opcionais (se cadastradas, filtra; senão, tudo)
- ✅ Ordenação por prazo (mais urgentes primeiro)

## 📊 Informações Exibidas

Para cada licitação:
- ✅ Órgão/Entidade
- ✅ UF (Estado)
- ✅ Valor estimado
- ✅ Objeto/Descrição
- ✅ Prazo de encerramento
- ✅ Keyword que deu match (se houver)
- ✅ Data de captura
- ✅ Link para PNCP

## 🔄 Fluxo de Uso

1. **Usuário entra em `/pncp`**
2. Sistema carrega notificações salvas (GET `/api/pncp-notifications`)
3. **Usuário clica "Buscar Próximas"**
4. Sistema busca no PNCP (POST `/api/pncp-scan`)
5. Novas licitações são salvas no banco
6. Lista é atualizada automaticamente
7. **Usuário clica "Ver no PNCP"**
8. Abre página do PNCP em nova aba

## 💾 Banco de Dados

Tabela: `PncpNotification`
```
id                        String
organizationId            String
pncpId                    String (único por org)
keyword                   String?
orgaoNome                 String
orgaoCnpj                 String
objeto                    String
valorEstimado             Decimal
uf                        String?
dataPublicacao            DateTime
dataEncerramentoProposta  DateTime
urlEdital                 String?
pncpUrl                   String
isRead                    Boolean
isImported                Boolean
createdAt                 DateTime
```

## 🎯 Exemplo Real

```json
{
  "id": "abc123",
  "pncpId": "04279238000159-2026-68",
  "keyword": "computador",
  "orgaoNome": "PREFEITURA MUNICIPAL DE SÃO PAULO",
  "objetoCompra": "Aquisição de 100 computadores desktop",
  "valorEstimado": 150000,
  "uf": "SP",
  "dataEncerramentoProposta": "2026-04-15T14:00:00",
  "pncpUrl": "https://pncp.gov.br/app/editais/04279238000159/2026/00000068",
  "createdAt": "2026-03-22T10:00:00"
}
```

Será exibido como:
```
PREFEITURA MUNICIPAL DE SÃO PAULO         [⏰ 24 dias]
                                          [🔑 computador]
📍 SP    💰 R$ 150.000

┌────────────────────────────────────────────┐
│ Aquisição de 100 computadores desktop     │
└────────────────────────────────────────────┘

Prazo: 15 de abril de 2026 14:00
                              [🔗 Ver no PNCP]
```
