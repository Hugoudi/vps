# 📍 Onde as Informações Ficam Disponíveis na Aplicação

## 🎯 NEW COMPANY INFORMÁTICA LTDA ME (CNPJ: 05.207.997/0001-79)

---

## 1️⃣ Página `/welcome` (Onboarding Inicial)
**URL:** `https://www.liciteagora.com.br/welcome`

### O que o usuário vê:

#### 📊 **Dashboard de Boas-Vindas**
- ✅ **15 contratos** históricos encontrados
- ✅ **R$ 915.000** em valor total
- ✅ **14 órgãos** diferentes
- ✅ **5 keywords** configuradas automaticamente
- ✅ **3 concorrentes** identificados

#### 📋 **Abas Disponíveis:**

**ABA 1: Contratos**
- Lista de todos os 15 contratos
- Filtros por órgão, UF, valor
- Detalhes: objeto, valor, data, vigência

**ABA 2: Editais Abertos**
- Licitações em andamento
- Baseadas nas keywords configuradas

**ABA 3: PCA (Plano de Contratações)**
- Futuras licitações planejadas
- Órgãos que vão licitar produtos similares

---

## 2️⃣ Página `/alerts` (Alertas de Licitações)
**URL:** `https://www.liciteagora.com.br/alerts`

### O que o usuário vê:

#### 🔔 **Alertas Automáticos**
- Novas licitações com as 5 keywords configuradas:
  - equipamentos de informática
  - notebooks
  - impressoras
  - computadores
  - manutenção

#### 📌 **Filtros:**
- Por UF
- Por órgão
- Por valor
- Por data de publicação

**Fonte dos dados:** Tabela `PncpNotification`

---

## 3️⃣ Página `/config` (Configurações)
**URL:** `https://www.liciteagora.com.br/config`

### O que o usuário vê:

#### 🏷️ **Keywords Configuradas**
Lista das 5 keywords salvas automaticamente:
1. equipamentos de informática
2. notebooks
3. impressoras
4. computadores
5. manutenção

**Ações disponíveis:**
- ✏️ Editar keywords
- ➕ Adicionar novas
- 🗑️ Remover
- ⏸️ Ativar/Desativar

**Fonte dos dados:** Tabela `PncpKeyword`

---

## 4️⃣ Página `/inteligencia-mercado` (Análise de Mercado)
**URL:** `https://www.liciteagora.com.br/inteligencia-mercado`

### O que o usuário vê:

#### 🎯 **Concorrentes Identificados**
Top 3 concorrentes que vendem para os mesmos órgãos:

1. **TECH SOLUTIONS LTDA**
   - 22 contratos nos mesmos órgãos
   - 5 órgãos em comum

2. **INFO SYSTEMS BRASIL LTDA**
   - 15 contratos nos mesmos órgãos
   - 4 órgãos em comum

3. **DIGITAL COMPANY LTDA**
   - 10 contratos nos mesmos órgãos
   - 3 órgãos em comum

#### 📊 **Análises Disponíveis:**
- Benchmark de preços
- Órgãos em comum
- Histórico de vitórias
- Segmentos de atuação

**Fonte dos dados:** Tabela `PncpContratoCache` (query de concorrentes)

---

## 5️⃣ Página `/homologacao/[cnpj]/[ano]/[seq]` (Detalhes do Contrato)
**URL:** `https://www.liciteagora.com.br/homologacao/05207997000179/2024/000001`

### O que o usuário vê:

#### 📄 **Detalhes Completos do Contrato**
- Objeto completo
- Valor global
- Órgão contratante
- Itens da compra (se disponível)
- Marca e modelo dos produtos
- Vigência do contrato
- Link para o PNCP

#### 🔗 **Ações:**
- Ver no PNCP
- Exportar PDF
- Adicionar à proposta

**Fonte dos dados:** Tabela `PncpContratoCache`

---

## 6️⃣ Página `/licitantes/prospeccao-pncp` (Prospecção)
**URL:** `https://www.liciteagora.com.br/licitantes/prospeccao-pncp`

### O que o usuário vê:

#### 📧 **Contratos para Prospecção**
- Contratos de outros fornecedores
- Filtrados por segmento (informática)
- Com email extraído do PDF
- Prontos para envio de proposta

**Fonte dos dados:** Tabela `PncpContratoCache`

---

## 7️⃣ API Endpoints (Para Integrações)

### `/api/pncp-keywords`
Retorna as keywords configuradas

### `/api/welcome/auto-setup`
Retorna todo o setup inicial (usado pela página /welcome)

### `/api/alerts`
Retorna alertas de novas licitações

### `/api/pca/historico`
Retorna histórico de contratos por órgão

---

## 📊 Resumo da Jornada do Usuário

```
1. Usuário acessa /welcome
   ↓
2. Sistema busca contratos no PNCP
   ↓
3. Salva em PncpContratoCache
   ↓
4. Extrai keywords automaticamente
   ↓
5. Salva em PncpKeyword
   ↓
6. Detecta concorrentes
   ↓
7. Mostra dashboard completo
   ↓
8. Usuário navega para:
   - /alerts (ver licitações)
   - /config (ajustar keywords)
   - /inteligencia-mercado (ver concorrentes)
   - /homologacao/[cnpj]/[ano]/[seq] (detalhes)
```

---

## 🗄️ Banco de Dados (Neon PostgreSQL)

### Tabelas Principais:

1. **PncpContratoCache**
   - Todos os 15 contratos da NEW COMPANY
   - Contratos de concorrentes
   - Usado em: /welcome, /homologacao, /inteligencia-mercado

2. **PncpKeyword**
   - 5 keywords configuradas
   - Usado em: /config, /alerts

3. **PncpNotification**
   - Alertas de novas licitações
   - Usado em: /alerts

4. **Organization**
   - Dados da empresa (CNPJ, razão social)
   - Usado em: todas as páginas

---

## 🎯 Conclusão

**Todas as informações salvas ficam disponíveis em múltiplas páginas da aplicação!**

✅ Dashboard inicial: `/welcome`  
✅ Alertas: `/alerts`  
✅ Configurações: `/config`  
✅ Inteligência: `/inteligencia-mercado`  
✅ Detalhes: `/homologacao/[cnpj]/[ano]/[seq]`  
✅ Prospecção: `/licitantes/prospeccao-pncp`  

**Os dados são persistentes e atualizados automaticamente via cron jobs!**
