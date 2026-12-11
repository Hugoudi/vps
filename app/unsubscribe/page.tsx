"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

/**
 * /unsubscribe — página pública de descadastro.
 *
 * Links antigos de follow-up apontavam para cá (a página não existia e o
 * middleware jogava o usuário para /login — opt-out quebrado).
 *
 * Comportamento:
 *  - ?e=<base64url(email)> → redireciona para /api/email/unsubscribe?e=
 *    (página de confirmação com formulário de motivo — opt-out real só no POST)
 *  - sem params → formulário genérico: usuário digita o email e confirma
 *  - ?token= (legado) → mesmo formulário genérico
 */
function UnsubscribeContent() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"form" | "sending" | "done" | "error">("form");
  const [error, setError] = useState("");

  useEffect(() => {
    const e = searchParams.get("e");
    if (e) {
      window.location.replace(`/api/email/unsubscribe?e=${encodeURIComponent(e)}`);
    }
  }, [searchParams]);

  const handleConfirm = async () => {
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError("Informe um e-mail válido.");
      return;
    }
    setStatus("sending");
    setError("");
    try {
      await fetch("/api/email/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value, source: "unsubscribe_page" }),
      });
      setStatus("done");
    } catch {
      setStatus("error");
      setError("Erro ao descadastrar. Tente novamente.");
    }
  };

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" }}>
      <div style={{ background: "#fff", borderRadius: 12, maxWidth: 480, width: "100%", padding: 32, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" }}>
        {status === "done" ? (
          <>
            <div style={{ color: "#16a34a", fontSize: 48, marginBottom: 8 }}>✓</div>
            <h2 style={{ fontSize: 22, color: "#0f172a", margin: "0 0 8px" }}>Descadastrado</h2>
            <p style={{ color: "#475569", fontSize: 14, lineHeight: 1.6 }}>
              Email removido com sucesso. Você não receberá mais mensagens do LiciteAgora.
            </p>
          </>
        ) : (
          <>
            <h2 style={{ fontSize: 22, color: "#0f172a", margin: "0 0 8px" }}>Descadastro de emails</h2>
            <p style={{ color: "#475569", fontSize: 14, lineHeight: 1.6, marginBottom: 16 }}>
              Informe o email que deseja remover da nossa lista. Você não receberá mais
              alertas de licitações nem mensagens de prospecção.
            </p>
            <input
              type="email"
              value={email}
              onChange={(ev) => setEmail(ev.target.value)}
              placeholder="seu@email.com.br"
              style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", fontSize: 14, boxSizing: "border-box" }}
            />
            {error && <p style={{ color: "#dc2626", fontSize: 13, marginTop: 8 }}>{error}</p>}
            <button
              onClick={handleConfirm}
              disabled={status === "sending"}
              style={{ width: "100%", background: status === "sending" ? "#94a3b8" : "#dc2626", color: "#fff", border: "none", borderRadius: 8, padding: 12, fontSize: 14, fontWeight: 600, cursor: "pointer", marginTop: 16 }}
            >
              {status === "sending" ? "Descadastrando..." : "Confirmar descadastro"}
            </button>
            <p style={{ marginTop: 24, fontSize: 12, color: "#94a3b8" }}>
              © {new Date().getFullYear()} LiciteAgora ·{" "}
              <a href="https://www.liciteagora.com.br/privacidade" style={{ color: "#94a3b8" }}>Privacidade</a>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense>
      <UnsubscribeContent />
    </Suspense>
  );
}
