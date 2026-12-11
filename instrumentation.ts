export async function register() {
  // O VPS tem rota IPv6 quebrada: cada fetch tentava IPv6 primeiro e só
  // caía pro IPv4 após ~15s de stall, estourando os timeouts de 12s do
  // PNCP. ipv4first faz o fetch ir direto pro IPv4 (~3s por request).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const dns = await import("node:dns");
    dns.setDefaultResultOrder("ipv4first");
  }
}
