# Proteção Anti-Reverse Engineering

Medidas para proteger o LiciteAgora de ser espionado por extensões Chrome e ferramentas de engenharia reversa.

## 1. Content Security Policy (CSP)

Adicione CSP restritivo no `next.config.ts`:

```typescript
const cspHeader = `
  default-src 'self';
  script-src 'self' 'unsafe-eval' 'unsafe-inline';
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: https:;
  font-src 'self';
  connect-src 'self' https://*.liciteagora.com.br wss://*.liciteagora.com.br;
  frame-src 'none';
  object-src 'none';
  base-uri 'self';
  form-action 'self';
  frame-ancestors 'none';
  upgrade-insecure-requests;
`;

const nextConfig = {
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: cspHeader.replace(/\n/g, ''),
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'geolocation=(), microphone=(), camera=()',
          },
        ],
      },
    ];
  },
};
```

## 2. Detectar e Bloquear Extensões

### Detectar DevTools aberto

```typescript
// lib/devtools-detector.ts
export function detectDevTools() {
  const threshold = 160;
  
  const detect = () => {
    const widthThreshold = window.outerWidth - window.innerWidth > threshold;
    const heightThreshold = window.outerHeight - window.innerHeight > threshold;
    
    if (widthThreshold || heightThreshold) {
      // DevTools aberto - tomar ação
      console.warn('DevTools detected');
      // Opcional: redirecionar para página de erro
      // window.location.href = '/security-error';
    }
  };
  
  setInterval(detect, 1000);
}
```

### Detectar extensões injetando scripts

```typescript
// lib/extension-detector.ts
export function detectExtensionInjections() {
  const originalSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function(key, value) {
    if (key.includes('extension') || key.includes('chrome')) {
      console.warn('Extension detected via storage');
      // Reportar ao backend
      fetch('/api/security/report', {
        method: 'POST',
        body: JSON.stringify({ type: 'extension_storage', key })
      });
    }
    return originalSetItem.call(this, key, value);
  };
}
```

### Detectar manipulação do DOM

```typescript
// lib/dom-integrity.ts
export function protectDOM() {
  const originalQuerySelector = document.querySelector;
  document.querySelector = function(selector) {
    // Bloqueia seletores suspeitos usados por scrapers
    if (selector.includes('extension') || selector.includes('chrome')) {
      return null;
    }
    return originalQuerySelector.call(this, selector);
  };
  
  // Protege contra MutationObserver externo
  const originalObserve = MutationObserver.prototype.observe;
  MutationObserver.prototype.observe = function(target, options) {
    // Verifica se o observer vem de código externo
    const stack = new Error().stack || '';
    if (stack.includes('extension') || stack.includes('chrome')) {
      console.warn('External MutationObserver blocked');
      return;
    }
    return originalObserve.call(this, target, options);
  };
}
```

## 3. Obfuscation de Código

Use `next-obfuscator` ou `javascript-obfuscator` para ofuscar código JavaScript crítico:

```bash
npm install --save-dev javascript-obfuscator
```

```javascript
// next.config.ts
import JavaScriptObfuscator from 'javascript-obfuscator';

const nextConfig = {
  webpack(config) {
    config.optimization.minimizer.forEach((minimizer) => {
      if (minimizer.constructor.name === 'TerserPlugin') {
        minimizer.options.terserOptions = {
          ...minimizer.options.terserOptions,
          mangle: {
            properties: {
              regex: /^_/,
            },
          },
        };
      }
    });
    return config;
  },
};
```

## 4. Proteção de API Endpoints

### Rate Limiting por IP

```typescript
// lib/rate-limit.ts
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

const ratelimit = new Ratelimit({
  redis: Redis.fromEnv(),
  limiter: Ratelimit.slidingWindow(10, '1 s'),
  analytics: true,
});

export async function checkRateLimit(ip: string) {
  const { success } = await ratelimit.limit(ip);
  return success;
}
```

### Validar User-Agent e Headers

```typescript
// lib/request-validator.ts
export function validateRequest(req: Request) {
  const userAgent = req.headers.get('user-agent') || '';
  
  // Bloqueia user-agents suspeitos
  const suspicious = [
    'python',
    'curl',
    'wget',
    'headless',
    'phantom',
    'selenium',
    'puppeteer'
  ];
  
  if (suspicious.some(s => userAgent.toLowerCase().includes(s))) {
    return false;
  }
  
  // Bloqueia sem referer para endpoints sensíveis
  const referer = req.headers.get('referer') || '';
  if (!referer && req.url.includes('/api/')) {
    return false;
  }
  
  return true;
}
```

### CSRF Tokens Dinâmicos

```typescript
// lib/csrf.ts
import { randomBytes } from 'crypto';

export function generateCSRFToken() {
  return randomBytes(32).toString('hex');
}

export function validateCSRFToken(token: string, sessionToken: string) {
  // Valida se o token corresponde à sessão
  // Implementar lógica de verificação
  return true;
}
```

## 5. Proteção WebSocket

### Autenticação WebSocket

```typescript
// lib/websocket-auth.ts
export function authenticateWebSocket(token: string) {
  // Valida JWT token
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    return decoded.userId;
  } catch {
    return null;
  }
}
```

### Criptografar Mensagens WebSocket

```typescript
// lib/websocket-encrypt.ts
import crypto from 'crypto';

const algorithm = 'aes-256-cbc';
const key = Buffer.from(process.env.WS_ENCRYPTION_KEY!, 'hex');

export function encryptMessage(message: string) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(algorithm, key, iv);
  let encrypted = cipher.update(message, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return iv.toString('hex') + ':' + encrypted;
}

export function decryptMessage(encrypted: string) {
  const parts = encrypted.split(':');
  const iv = Buffer.from(parts[0], 'hex');
  const encryptedData = parts[1];
  const decipher = crypto.createDecipheriv(algorithm, key, iv);
  let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}
```

## 6. Detectar Comportamento Anômalo

### Monitorar padrões de requisição

```typescript
// lib/anomaly-detection.ts
interface RequestPattern {
  endpoint: string;
  interval: number;
  count: number;
}

const patterns = new Map<string, RequestPattern>();

export function detectAnomaly(ip: string, endpoint: string) {
  const key = `${ip}:${endpoint}`;
  const now = Date.now();
  const pattern = patterns.get(key);
  
  if (!pattern) {
    patterns.set(key, { endpoint, interval: now, count: 1 });
    return false;
  }
  
  const timeDiff = now - pattern.interval;
  
  // Se muitas requisições em pouco tempo
  if (timeDiff < 1000 && pattern.count > 10) {
    return true; // Anomalia detectada
  }
  
  pattern.count++;
  pattern.interval = now;
  patterns.set(key, pattern);
  
  return false;
}
```

### Fingerprint do Navegador

```typescript
// lib/browser-fingerprint.ts
import FingerprintJS from '@fingerprintjs/fingerprintjs';

export async function getFingerprint() {
  const fp = await FingerprintJS.load();
  const result = await fp.get();
  return result.visitorId;
}
```

## 7. Não Expor Lógica Crítica no Frontend

### Mover lógica para backend

**Antes (vulnerável):**
```typescript
// Frontend calcula preço
const calculatePrice = (basePrice: number, margin: number) => {
  return basePrice * (1 + margin);
};
```

**Depois (seguro):**
```typescript
// Backend calcula preço
app.post('/api/proposals/calculate', async (req, res) => {
  const { basePrice, margin } = req.body;
  const price = await calculatePrice(basePrice, margin);
  res.json({ price });
});
```

### Usar Service Workers

```typescript
// public/sw.js
self.addEventListener('fetch', (event) => {
  if (event.request.url.includes('/api/sensitive')) {
    event.respondWith(
      fetch(event.request, {
        headers: {
          'X-SW-Auth': getAuthToken()
        }
      })
    );
  }
});
```

## 8. Monitoramento e Alertas

### Logar atividades suspeitas

```typescript
// lib/security-logger.ts
export async function logSecurityEvent(event: {
  type: string;
  ip: string;
  userAgent: string;
  details: any;
}) {
  await prisma.securityLog.create({
    data: {
      type: event.type,
      ip: event.ip,
      userAgent: event.userAgent,
      details: event.details,
      timestamp: new Date(),
    },
  });
  
  // Alerta se padrão suspeito
  if (event.type === 'extension_detected' || event.type === 'devtools_detected') {
    await sendAlertToSlack(event);
  }
}
```

### Dashboard de Segurança

```typescript
// app/admin/security/page.tsx
export default async function SecurityDashboard() {
  const events = await prisma.securityLog.findMany({
    orderBy: { timestamp: 'desc' },
    take: 100,
  });
  
  const stats = {
    extensionDetected: events.filter(e => e.type === 'extension_detected').length,
    devtoolsDetected: events.filter(e => e.type === 'devtools_detected').length,
    rateLimitExceeded: events.filter(e => e.type === 'rate_limit').length,
  };
  
  return <SecurityDashboardView events={events} stats={stats} />;
}
```

## 9. Proteção contra Scraping

### CAPTCHA em endpoints sensíveis

```typescript
// lib/captcha.ts
import hcaptcha from 'hcaptcha';

export async function verifyCaptcha(token: string) {
  const response = await hcaptcha.verify(token, process.env.HCAPTCHA_SECRET!);
  return response.success;
}
```

### Bloquear IPs repetitivos

```typescript
// lib/ip-blocklist.ts
const blockedIPs = new Set<string>();

export function blockIP(ip: string, duration: number = 3600000) {
  blockedIPs.add(ip);
  setTimeout(() => blockedIPs.delete(ip), duration);
}

export function isIPBlocked(ip: string) {
  return blockedIPs.has(ip);
}
```

## 10. Implementação Imediata (Prioridade Alta)

1. ✅ Adicionar CSP headers no `next.config.ts`
2. ✅ Implementar rate limiting em todos os endpoints da API
3. ✅ Validar user-agent e headers
4. ✅ Adicionar CSRF tokens em formulários
5. ✅ Mover lógica crítica para backend
6. ✅ Implementar logging de eventos de segurança
7. ✅ Criar dashboard de segurança no admin

## Resumo

Nenhuma medida é 100% eficaz, mas a combinação de múltiplas camadas torna a engenharia reversa muito mais difícil:

- **CSP** → impede scripts externos
- **Detecção de extensões** → identifica ferramentas de spy
- **Obfuscation** → dificulta leitura de código
- **Rate limiting** → impede scraping massivo
- **Validação de headers** → bloqueia bots
- **CSRF dinâmico** → impede replay attacks
- **WebSocket criptografado** → oculta mensagens
- **Monitoramento** → alerta em tempo real
- **Backend-first** → lógica crítica não exposta
