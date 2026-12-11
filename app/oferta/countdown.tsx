"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// Countdown do fim do trial. Quando zera, router.refresh() re-renderiza a
// página no servidor — que detecta o trial vencido e redireciona pro
// WhatsApp (os dados "morrem" ao vivo, na frente do usuário).
export function OfertaCountdown({ trialEndsAt }: { trialEndsAt: string }) {
  const router = useRouter();
  const target = new Date(trialEndsAt).getTime();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (now >= target) router.refresh();
  }, [now, target, router]);

  const diff = Math.max(0, target - now);
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");

  const parts = [
    d > 0 ? `${d}d` : null,
    `${pad(h)}h`,
    `${pad(m)}m`,
    `${pad(s)}s`,
  ].filter(Boolean).join(" ");

  return (
    <div
      className="rounded-lg px-4 py-3 font-mono text-xl font-bold tracking-wider"
      style={{ background: "#01182e", color: "#38d9a9", fontVariantNumeric: "tabular-nums" }}
    >
      {parts}
    </div>
  );
}
