"use client";

import Script from "next/script";
import { useUser } from "@/lib/user-context";

const TAWK_PROPERTY_ID = process.env.NEXT_PUBLIC_TAWK_PROPERTY_ID;
const TAWK_WIDGET_ID = process.env.NEXT_PUBLIC_TAWK_WIDGET_ID;

export function TawkTo() {
  const { user } = useUser();

  if (!TAWK_PROPERTY_ID || !TAWK_WIDGET_ID) return null;

  return (
    <>
      {/* Widget maximizado cobre metade do viewport em telas ~1366px —
          o iframe vive no nosso DOM, então limitamos aqui. O iframe do chat
          tem src="about:blank" (só o title identifica); no mobile ele chegava
          a 536x812 e interceptava os toques no CTA fixo do /convite. */}
      <style>{`
        iframe[src*="tawk.to"], iframe[title="Widget de chat"], iframe[title="chat widget"] {
          max-width: min(420px, calc(100vw - 16px)) !important;
          max-height: min(560px, calc(100vh - 120px)) !important;
        }
      `}</style>
      <Script
        id="tawk-to"
        strategy="afterInteractive"
        src={`https://embed.tawk.to/${TAWK_PROPERTY_ID}/${TAWK_WIDGET_ID}`}
      />
      <Script id="tawk-to-attrs" strategy="afterInteractive">
        {`
          window.Tawk_API = window.Tawk_API || {};
          window.Tawk_API.onLoad = function() {
            ${user ? `
            window.Tawk_API.setAttributes({
              name: '${(user.name || "").replace(/'/g, "\\'")}',
              email: '${(user.email || "").replace(/'/g, "\\'")}',
              userId: '${user.id}',
            }, function(error) { if (error) console.warn('[tawk] setAttributes error', error); });
            ` : ""}
            // Remove "Powered by Tawk.to" branding sem afetar o widget
            try {
              var removeBranding = function() {
                // Branding no documento pai
                document.querySelectorAll('a[href*="tawk.to"], .tawk-branding, .tawk-powering, [class*="branding"]').forEach(function(el) {
                  if (el && el.closest && !el.closest('iframe')) {
                    var style = el.style;
                    style.display = 'none';
                    style.visibility = 'hidden';
                    style.opacity = '0';
                    style.pointerEvents = 'none';
                  }
                });
                // Tentar acessar o iframe do chat (mesmo domínio embed.tawk.to)
                document.querySelectorAll('iframe[src*="tawk.to"]').forEach(function(iframe) {
                  try {
                    var doc = iframe.contentDocument || iframe.contentWindow.document;
                    if (doc) {
                      var selectors = [
                        'a[href*="tawk.to"]',
                        '.tawk-branding',
                        '.tawk-powering',
                        '.tawk-powered-by',
                        '[class*="branding"]',
                        '[id*="branding"]',
                        'footer',
                        '.tawk-footer'
                      ];
                      selectors.forEach(function(sel) {
                        doc.querySelectorAll(sel).forEach(function(el) {
                          el.style.display = 'none';
                          el.style.visibility = 'hidden';
                          el.style.opacity = '0';
                          el.style.pointerEvents = 'none';
                        });
                      });
                    }
                  } catch(e) {
                    // CORS bloqueia acesso ao iframe — esperado
                  }
                });
              };
              removeBranding();
              // Re-executar periodicamente pois o widget re-renderiza
              setInterval(removeBranding, 2000);
              // Re-executar quando o widget abrir/fechar
              if (window.Tawk_API.onChatMaximized) {
                var origMax = window.Tawk_API.onChatMaximized;
                window.Tawk_API.onChatMaximized = function() {
                  removeBranding();
                  if (typeof origMax === 'function') origMax();
                };
              }
            } catch(e) {
              console.warn('[tawk] branding removal error', e);
            }
          };
        `}
      </Script>
    </>
  );
}
