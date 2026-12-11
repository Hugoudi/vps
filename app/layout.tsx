import type { Metadata } from "next";
import { Manrope, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import React from "react";
import { SidebarLayout } from "@/components/layout";
import { QueryProvider } from "@/components/query-provider";
import { UserProvider } from "@/lib/user-context";
import { TawkTo } from "@/components/TawkTo";
import { Clarity } from "@/components/Clarity";
import { LegalBanner } from "@/components/LegalBanner";
import { ActivityTracker } from "@/components/ActivityTracker";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "LiciteAgora",
  description: "LiciteAgora — gestão completa de licitações públicas",
  icons: {
    icon: [
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon.png", sizes: "32x32", type: "image/png" },
    ],
    shortcut: "/favicon.png",
    apple: "/apple-touch-icon.png",
  },
};

// Workaround: bug do builder @vercel/next@4.20.x com Next.js 16.2.x causa
// "Unable to find lambda for route" (NEXT_MISSING_LAMBDA) em rotas SSG do
// App Router durante o build na Vercel. Forcar SSR em todas as paginas
// evita o bug. As paginas ja dependem de sessao via middleware, entao
// o cache estatico do shell nao trazia beneficio real.
// Ref: https://github.com/vercel/vercel/issues/16364
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-br">
      <body className={`${manrope.variable} ${jetbrainsMono.variable} bg-transparent text-slate-900 antialiased`}>
        <QueryProvider>
          <UserProvider>
            <SidebarLayout>{children}</SidebarLayout>
            <React.Suspense fallback={null}>
              <ActivityTracker />
            </React.Suspense>
          </UserProvider>
        </QueryProvider>
        <TawkTo />
        <Clarity />
        <LegalBanner />
      </body>
    </html>
  );
}
