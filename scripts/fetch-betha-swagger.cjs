const https = require("https");
const zlib  = require("zlib");
const fs    = require("fs");

const url = "https://prod-studio-aplicacoes-documentacoes.s3.sa-east-1.amazonaws.com/e-nota-integracao-bi.yaml?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=20260507T235241Z&X-Amz-SignedHeaders=host&X-Amz-Expires=3600&X-Amz-Credential=AKIA6HHAOUWKAJHNC3XT%2F20260507%2Fsa-east-1%2Fs3%2Faws4_request&X-Amz-Signature=bd8200ec894e87a66d90b82b33fe1105ca08975e2181bab6f80a6eb0e71814a2";

https.get(url, { headers: { "Accept-Encoding": "identity" }, timeout: 15000 }, res => {
  console.log("STATUS:", res.statusCode);
  console.log("ENCODING:", res.headers["content-encoding"]);
  console.log("TYPE:", res.headers["content-type"]);

  const chunks = [];
  res.on("data", d => chunks.push(d));
  res.on("end", () => {
    const raw = Buffer.concat(chunks);
    // Tenta decompressão gzip
    let text;
    try {
      text = zlib.gunzipSync(raw).toString("utf8");
    } catch {
      text = raw.toString("utf8");
    }
    fs.writeFileSync("scripts/betha-api.yaml", text);
    console.log("SIZE:", text.length, "chars");
    console.log("\n--- PRIMEIROS 4000 CHARS ---\n");
    console.log(text.slice(0, 4000));
  });
}).on("error", e => console.error(e.code, e.message));
