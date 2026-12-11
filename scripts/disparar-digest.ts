import { runDigestScan } from "../lib/pncp-digest-scan";
const r = await runDigestScan({ log: (m) => console.log(m) });
console.log("\nRESULTADO:", JSON.stringify(r, null, 2));
process.exit(0);
