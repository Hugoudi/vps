import { runWaJourneyDaily } from "./lib/wa-journey";
runWaJourneyDaily().then(r => { console.log("RESULT:", JSON.stringify(r)); process.exit(0); }).catch(e => { console.error("ERR:", e); process.exit(1); });
