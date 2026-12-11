// Backfill: preenche dataEncerramentoProposta/valorEstimado faltantes
// consultando o detalhe aberto de cada contratação na API do PNCP.
// Uso: node scripts/backfill-notif-prazo.cjs  (roda na VPS, usa psql local)
const { execSync } = require('child_process');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const q = (sql) => execSync(`sudo -u postgres psql -d liciteagora -tA -c "${sql.replace(/"/g, '\\"')}"`, { encoding: 'utf8' }).trim();

(async () => {
  const ids = q(`SELECT DISTINCT "pncpId" FROM "PncpNotification" WHERE ("dataEncerramentoProposta" IS NULL OR "valorEstimado" IS NULL) AND "pncpId" ~ '^[0-9]{14}-[0-9]{4}-[0-9]+$'`).split('\n').filter(Boolean);
  console.log('pncpIds a enriquecer:', ids.length);
  let ok = 0, sem = 0, erro = 0;
  for (const pid of ids) {
    const m = pid.match(/^(\d{14})-(\d{4})-(\d+)$/);
    if (!m) { erro++; continue; }
    try {
      // node fetch trava em IPv6 nessa VPS — curl resolve IPv4 limpo
      const raw = execSync(`curl -s --max-time 30 -o /tmp/bf.json -w '%{http_code}' 'https://pncp.gov.br/api/consulta/v1/orgaos/${m[1]}/compras/${m[2]}/${m[3]}'`, { encoding: 'utf8' }).trim();
      if (raw !== '200') { erro++; await sleep(300); continue; }
      const d = JSON.parse(require('fs').readFileSync('/tmp/bf.json', 'utf8'));
      const sets = [];
      if (d.dataEncerramentoProposta) sets.push(`"dataEncerramentoProposta"='${d.dataEncerramentoProposta}'`);
      const valor = d.valorTotalEstimado ?? d.valorTotalHomologado;
      if (valor != null) sets.push(`"valorEstimado"=COALESCE("valorEstimado",${Number(valor)})`);
      if (sets.length) {
        q(`UPDATE "PncpNotification" SET ${sets.join(',')} WHERE "pncpId"='${pid}'`);
        ok++;
      } else sem++;
      await sleep(250);
    } catch (e) { erro++; await sleep(500); }
    const done = ok + sem + erro;
    if (done % 50 === 0) console.log(`progresso: ${done}/${ids.length} ok=${ok}`);
  }
  console.log(`FIM: enriquecidos=${ok} sem-dado=${sem} erros=${erro}`);
})();
