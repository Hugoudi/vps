"use client";

import Script from "next/script";

// ID público do projeto (visível no source de qualquer forma — não é segredo).
// NEXT_PUBLIC_CLARITY_ID pode sobrescrever se um dia mudar de projeto.
const CLARITY_ID = process.env.NEXT_PUBLIC_CLARITY_ID || "yjjefa18vv";

export function Clarity() {
  if (!CLARITY_ID) return null;

  return (
    <Script id="ms-clarity" strategy="afterInteractive">
      {`
        (function(c,l,a,r,i,t,y){
          c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
          t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
          y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
        })(window, document, "clarity", "script", "${CLARITY_ID}");
      `}
    </Script>
  );
}
