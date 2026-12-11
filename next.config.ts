import type { NextConfig } from "next";

const securityHeaders = [
  // Impede que a página seja embutida em iframes (clickjacking)
  { key: "X-Frame-Options", value: "DENY" },
  // Impede MIME type sniffing
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Remove referrer em navegações cross-origin
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Força HTTPS por 1 ano (ativo em produção com HTTPS confirmado)
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  // Restringe acesso a APIs do navegador
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // Content Security Policy — permite recursos do próprio domínio + Vercel
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      process.env.NODE_ENV === "development"
        ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://sdk.mercadopago.com https://*.mlstatic.com https://embed.tawk.to https://*.tawk.to https://www.clarity.ms https://*.clarity.ms"
        : "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://sdk.mercadopago.com https://*.mlstatic.com https://embed.tawk.to https://*.tawk.to https://www.clarity.ms https://*.clarity.ms",
      "style-src 'self' 'unsafe-inline' https://sdk.mercadopago.com https://*.mlstatic.com https://*.tawk.to",
      "img-src 'self' data: blob: https://randomuser.me https://images.unsplash.com https://*.gov.br https://*.in.gov.br https://*.mercadopago.com https://*.mercadopago.com.br https://*.mercadolivre.com https://*.mercadolibre.com https://*.mlstatic.com https://*.tawk.to https://*.clarity.ms",
      "font-src 'self' https://*.tawk.to https://*.mlstatic.com",
      "connect-src 'self' https://challenges.cloudflare.com https://api.mercadopago.com https://www.mercadopago.com https://*.mercadopago.com https://*.mercadopago.com.br https://*.mercadolivre.com https://*.mercadolibre.com https://*.mlstatic.com https://*.tawk.to wss://*.tawk.to https://*.clarity.ms",
      "frame-src https://challenges.cloudflare.com https://*.mercadopago.com https://*.mlstatic.com https://*.tawk.to",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  // Gera output mínimo para rodar em Docker (node server.js sem depender do Next CLI).
  // Na Vercel, NÃO usar standalone — bug do @vercel/next com Next.js 16
  // causa "Unable to find lambda for route" (vercel/next.js#96646).
  output: process.env.VERCEL ? undefined : ("standalone" as const),
  // Forçar transpilação de pacotes ESM que o Turbopack tem dificuldade em resolver
  transpilePackages: ["lucide-react"],
  // Evitar que o webpack bundle estes pacotes nativos/browser-dependentes;
  // o Node.js os carrega via require() nativo, permitindo polyfills de globals.
  // puppeteer/canvas/pdfjs/mammoth/xlsx so sao usados em lib/ e scripts/, nao em rotas API
  serverExternalPackages: [
    "pdfjs-dist",
    "canvas",
    "puppeteer",
    "puppeteer-core",
    "pdf-parse",
    "mammoth",
    "xlsx",
  ],
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      {
        source: "/alerts/portais",
        destination: "/alerts?tab=portais",
        permanent: false,
      },
      {
        source: "/alerts/diarios",
        destination: "/alerts?tab=diarios",
        permanent: false,
      },
      {
        source: "/alerts/monitor",
        destination: "/alerts?tab=monitor",
        permanent: false,
      },
      {
        // Typo comum em links externos — leva para a rota correta
        source: "/sgnup",
        destination: "/signup",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  experimental: {
    // Permite upload de PDFs grandes via Server Actions (padrão é 4MB)
    serverActions: {
      bodySizeLimit: "100mb",
    },
    // Permite upload de PDFs grandes via Route Handlers (padrão é 10MB)
    // O middleware clona o body com este limite antes de passar ao route handler
    proxyClientMaxBodySize: "100mb",
    // Reduz o bundle de bibliotecas grandes (tree-shaking por import)
    optimizePackageImports: [
      "lucide-react",
      "@radix-ui/react-icons",
      "@radix-ui/react-dialog",
      "@radix-ui/react-select",
      "@radix-ui/react-tabs",
      "@radix-ui/react-toast",
      "@radix-ui/react-dropdown-menu",
      "@radix-ui/react-checkbox",
      "@radix-ui/react-popover",
      "@radix-ui/react-tooltip",
      "recharts",
      "date-fns",
    ],
  },
  // TODO:SCALING — Para Vercel, adicionar maxDuration nas rotas que chamam a OpenAI.
  // O timeout padrão do Vercel é 10s (Hobby) ou 300s (Pro).
  // Rotas afetadas: /api/import-jobs/[id]/parse, /api/import-jobs/[id]/confirm
  // Quando migrar para Vercel, adicionar no topo de cada rota afetada:
  //   export const maxDuration = 300; // segundos (requer plano Pro)
  // Documentação: https://vercel.com/docs/functions/configuring-functions/duration
};

export default nextConfig;
