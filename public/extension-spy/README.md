# Tech Spy - Extensão para Reverse Engineering

Extensão Chrome para capturar a arquitetura técnica de plataformas (Effecti, concorrentes, etc).

## O que captura

- **Tráfego de rede**: todas as requisições HTTP/HTTPS com headers, body, response
- **WebSocket**: mensagens enviadas/recebidas em tempo real
- **DOM mutations**: mudanças no DOM (para entender como detectam chat)
- **Eventos de usuário**: cliques, inputs, formulários
- **Storage**: localStorage/sessionStorage changes
- **Scripts carregados**: lista de scripts da página

## Como instalar

1. Abra o Chrome e vá em `chrome://extensions/`
2. Ative "Modo do desenvolvedor" (canto superior direito)
3. Clique em "Carregar sem compactação"
4. Selecione a pasta `public/extension-spy`
5. A extensão aparecerá na lista

## Como usar

### Passo 1: Navegue até a plataforma alvo
- Abra a Effecti, LicitaIA, Camaleon Pro, etc
- Faça login se necessário

### Passo 2: Abra a extensão
- Clique no ícone da extensão na barra do Chrome
- Você verá 3 abas:
  - **🌐 Network**: requisições HTTP/HTTPS
  - **📡 WebSocket**: mensagens WebSocket
  - **🎯 DOM**: eventos de DOM e interações

### Passo 3: Interaja com a plataforma
- Abra o monitoramento de chat
- Envie uma mensagem no chat
- Use o robô de lances
- Navegue pelas páginas

### Passo 4: Analise os dados capturados
- Use o filtro para buscar por URLs específicas
- Clique em cada evento para ver detalhes (headers, body, response)
- Exporte os dados em JSON para análise posterior

## O que procurar

### Para descobrir como fazem o monitoramento de chat:

1. **Abas WebSocket** → veja se usam WebSocket para receber mensagens
2. **Abas Network** → procure por endpoints como:
   - `/api/chat/`
   - `/ws/`
   - `/monitor/`
3. **Abas DOM** → veja qual seletor CSS usam para encontrar o container do chat

### Para descobrir como fazem resposta integrada:

1. **Abas Network** → filtre por `POST`
2. Procure por requisições quando você clica em "Enviar" no chat
3. Veja o endpoint, headers e body

### Para descobrir como fazem o robô de lances:

1. **Abas Network** → procure por endpoints de lance
2. Veja o payload (limites, valores, estratégia)
3. **Abas WebSocket** → veja se usam WebSocket para lances em tempo real

## Exportar dados

Clique em "📥 Exportar JSON" para baixar todos os eventos capturados. O arquivo é salvo na pasta Downloads.

## Limpar dados

Clique em "🗑️ Limpar" para apagar todos os eventos capturados.

## Limitações

- Não captura requisições feitas por service workers
- Não captura requisições de iframes de origem diferente (CORS)
- WebSocket interception pode não funcionar em alguns casos

## Segurança

Esta extensão é para uso interno de pesquisa competitiva. Não capture dados de usuários reais ou use para fins ilegais.
