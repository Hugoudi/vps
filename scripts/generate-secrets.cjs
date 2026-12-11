const crypto = require("crypto");

function makeHex(bytes = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

function makeBase64url(bytes = 48) {
  return crypto
    .randomBytes(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function main() {
  const output = {
    CRON_SECRET: makeHex(32),
    SCRAPER_WORKER_SECRET: makeHex(32),
    SESSION_SECRET: makeBase64url(48),
    JWT_SECRET: makeBase64url(48),
  };

  console.log("# Segredos gerados (não versionar)");
  for (const [k, v] of Object.entries(output)) {
    console.log(`${k}=${v}`);
  }
}

main();
