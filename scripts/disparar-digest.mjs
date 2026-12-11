const { runDigestScan } = await import("../lib/pncp-digest-scan.ts");
const r = await runDigestScan({ log: (m) => console.log(m) });
console.log("\nRESULTADO:", JSON.stringify(r, null, 2));
process.exit(0);
