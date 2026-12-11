import { prisma } from "@/lib/db";
import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import { spawn } from "child_process";

export type BackupPayload = {
  meta: {
    version: string;
    createdAt: string;
    source: string;
    scope: string[];
  };
  data: {
    companies: any[];
    promptConfigs: any[];
    reportTemplates: any[];
    appSettings: any[];
  };
};

export type FullBackupResult = {
  backupSetName: string;
  backupSetPath: string;
  configFilePath: string;
  databaseFilePath: string;
  databaseMode: "sql" | "logical-json";
  applicationArchivePath: string;
  manifestPath: string;
  warning?: string;
};

const BACKUP_VERSION = "1.0.0";

function buildTimestamp(date: Date) {
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

export function getBackupDirectoryPath() {
  return path.join(process.cwd(), "backup");
}

function runProcess(command: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderr = "";

    child.stderr.on("data", (chunk) => {
      stderr += String(chunk || "");
    });

    child.on("error", (error) => {
      reject(error);
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(stderr || `Falha ao executar comando: ${command}`));
    });
  });
}

function runProcessToFile(command: string, args: string[], outputFilePath: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const output = fsSync.createWriteStream(outputFilePath, { encoding: "utf8" });
    let stderr = "";

    child.stdout.pipe(output);
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk || "");
    });

    child.on("error", (error) => {
      output.close();
      reject(error);
    });

    child.on("close", (code) => {
      output.close();
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(stderr || `Falha ao executar comando: ${command}`));
    });
  });
}

function parseDatabaseUrl(databaseUrl: string) {
  const parsed = new URL(databaseUrl);
  return {
    user: decodeURIComponent(parsed.username || "postgres"),
    password: decodeURIComponent(parsed.password || ""),
    host: parsed.hostname || "localhost",
    port: parsed.port || "5432",
    database: (parsed.pathname || "/").replace(/^\//, "") || "postgres",
  };
}

async function createDatabaseDumpViaDockerCompose(databaseUrl: string, outputFilePath: string) {
  const db = parseDatabaseUrl(databaseUrl);

  const commonPgDumpArgs = [
    "exec",
    "-T",
    "-e",
    `PGPASSWORD=${db.password}`,
    "db",
    "pg_dump",
    "-U",
    db.user,
    "-d",
    db.database,
    "--format=plain",
    "--no-owner",
    "--no-privileges",
  ];

  let dockerComposeError = "";
  try {
    await runProcessToFile("docker", ["compose", ...commonPgDumpArgs], outputFilePath);
    return;
  } catch (error: any) {
    dockerComposeError = String(error?.message || "");
  }

  try {
    await runProcessToFile("docker-compose", commonPgDumpArgs, outputFilePath);
    return;
  } catch (legacyError: any) {
    const legacyMessage = String(legacyError?.message || "");
    throw new Error(
      `docker compose falhou: ${dockerComposeError || "erro desconhecido"} | docker-compose falhou: ${legacyMessage || "erro desconhecido"}`
    );
  }
}

async function createDatabaseDump(databaseUrl: string, outputFilePath: string) {
  // pg_dump não aceita query params da URL (ex: ?schema=, ?sslmode=) — remove antes
  const cleanUrl = databaseUrl.split("?")[0];
  let localErrorMessage = "";
  try {
    await runProcess("pg_dump", [
      "--file",
      outputFilePath,
      "--format=plain",
      "--no-owner",
      "--no-privileges",
      cleanUrl,
    ]);
    return;
  } catch (error: any) {
    localErrorMessage = String(error?.message || "erro desconhecido");
  }

  try {
    await createDatabaseDumpViaDockerCompose(databaseUrl, outputFilePath);
    return;
  } catch (dockerError: any) {
    const dockerMessage = String(dockerError?.message || "erro desconhecido");
    throw new Error(
      `Falha ao gerar dump do banco. Local pg_dump: ${localErrorMessage}. Fallback Docker: ${dockerMessage}. Verifique pg_dump local ou serviço 'db' do Docker Compose em execução.`
    );
  }
}

async function createDatabaseLogicalDump(outputFilePath: string) {
  const [
    users,
    companies,
    promptConfigs,
    appSettings,
    reportTemplates,
    importJobs,
    fileAssets,
    licitacoes,
    bids,
    bidItems,
    products,
    proposals,
    proposalItems,
    atas,
    ataItems,
    commitments,
    commitmentItems,
    commitmentDeliveries,
    ataAlerts,
    auditLogs,
  ] = await Promise.all([
    prisma.user.findMany(),
    prisma.company.findMany(),
    prisma.promptConfig.findMany(),
    prisma.appSettings.findMany(),
    prisma.reportTemplate.findMany(),
    prisma.importJob.findMany(),
    prisma.fileAsset.findMany(),
    prisma.licitacoes.findMany(),
    prisma.bid.findMany(),
    prisma.bidItem.findMany(),
    prisma.productCatalog.findMany(),
    prisma.proposal.findMany(),
    prisma.proposalItem.findMany(),
    prisma.ata.findMany(),
    prisma.ataItem.findMany(),
    prisma.commitment.findMany(),
    prisma.commitmentItem.findMany(),
    prisma.commitmentDelivery.findMany(),
    prisma.ataAlert.findMany(),
    prisma.auditLog.findMany(),
  ]);

  const payload = {
    meta: {
      type: "logical-database-backup",
      createdAt: new Date().toISOString(),
      source: "prisma",
    },
    data: {
      users,
      companies,
      promptConfigs,
      appSettings,
      reportTemplates,
      importJobs,
      fileAssets,
      licitacoes,
      bids,
      bidItems,
      products,
      proposals,
      proposalItems,
      atas,
      ataItems,
      commitments,
      commitmentItems,
      commitmentDeliveries,
      ataAlerts,
      auditLogs,
    },
  };

  await fs.writeFile(outputFilePath, JSON.stringify(payload, null, 2), "utf8");
}

async function createApplicationArchive(archivePath: string) {
  const root = process.cwd();

  const candidatePaths = [
    "app",
    "components",
    "lib",
    "prisma",
    "public",
    "scripts",
    "tests",
    "types",
    "uploads",
    "docker-compose.yml",
    "package.json",
    "package-lock.json",
    "next.config.ts",
    "tsconfig.json",
    "tailwind.config.ts",
    "postcss.config.mjs",
    "eslint.config.mjs",
    ".env",
    ".env.local",
    "README.md",
  ];

  const existingAbsolutePaths: string[] = [];
  for (const relativePath of candidatePaths) {
    const absolutePath = path.join(root, relativePath);
    try {
      await fs.access(absolutePath);
      existingAbsolutePaths.push(absolutePath);
    } catch {
      // ignora caminho inexistente
    }
  }

  if (existingAbsolutePaths.length === 0) {
    throw new Error("Nenhum arquivo/pasta da aplicação encontrado para compactar.");
  }

  if (process.platform === "win32") {
    const quotedPaths = existingAbsolutePaths
      .map((item) => `'${item.replace(/'/g, "''")}'`)
      .join(", ");
    const script = `$paths = @(${quotedPaths}); Compress-Archive -Path $paths -DestinationPath '${archivePath.replace(/'/g, "''")}' -CompressionLevel Optimal -Force`;
    await runProcess("powershell", ["-NoProfile", "-Command", script]);
  } else {
    const relPaths = existingAbsolutePaths.map((p) => path.relative(root, p));
    await runProcess("tar", ["-czf", archivePath, "-C", root, ...relPaths]);
  }
}

export async function buildBackupPayload(): Promise<BackupPayload> {
  const [companies, promptConfigs, reportTemplates, appSettings] = await Promise.all([
    prisma.company.findMany(),
    prisma.promptConfig.findMany(),
    prisma.reportTemplate.findMany(),
    prisma.appSettings.findMany(),
  ]);

  return {
    meta: {
      version: BACKUP_VERSION,
      createdAt: new Date().toISOString(),
      source: "controle-app",
      scope: ["companies", "promptConfigs", "reportTemplates", "appSettings"],
    },
    data: {
      companies,
      promptConfigs,
      reportTemplates,
      appSettings,
    },
  };
}

export async function saveBackupToDisk(payload?: BackupPayload) {
  const backupPayload = payload || (await buildBackupPayload());
  const backupDir = getBackupDirectoryPath();
  await fs.mkdir(backupDir, { recursive: true });

  const now = new Date();
  const fileName = `backup-config-${buildTimestamp(now)}.json`;
  const filePath = path.join(backupDir, fileName);

  await fs.writeFile(filePath, JSON.stringify(backupPayload, null, 2), "utf8");

  return {
    fileName,
    filePath,
  };
}

export async function saveFullBackupToDisk(): Promise<FullBackupResult> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL não configurado.");
  }

  const backupDir = getBackupDirectoryPath();
  await fs.mkdir(backupDir, { recursive: true });

  const stamp = buildTimestamp(new Date());
  const backupSetName = `full-backup-${stamp}`;
  const backupSetPath = path.join(backupDir, backupSetName);
  await fs.mkdir(backupSetPath, { recursive: true });

  const payload = await buildBackupPayload();
  const configFilePath = path.join(backupSetPath, "config-backup.json");
  let databaseFilePath = path.join(backupSetPath, "database.sql");
  let databaseMode: "sql" | "logical-json" = "sql";
  let warning: string | undefined;
  const applicationArchivePath = path.join(
    backupSetPath,
    process.platform === "win32" ? "application.zip" : "application.tar.gz"
  );
  const manifestPath = path.join(backupSetPath, "manifest.json");

  await fs.writeFile(configFilePath, JSON.stringify(payload, null, 2), "utf8");
  try {
    await createDatabaseDump(databaseUrl, databaseFilePath);
  } catch (dumpError: any) {
    databaseFilePath = path.join(backupSetPath, "database-logical.json");
    databaseMode = "logical-json";
    warning = `Dump SQL indisponível, backup lógico gerado via Prisma. Motivo: ${String(dumpError?.message || "erro desconhecido")}`;
    await createDatabaseLogicalDump(databaseFilePath);
  }
  await createApplicationArchive(applicationArchivePath);

  const manifest = {
    type: "full",
    createdAt: new Date().toISOString(),
    backupSetName,
    databaseMode,
    warning: warning || null,
    files: {
      config: path.basename(configFilePath),
      database: path.basename(databaseFilePath),
      application: path.basename(applicationArchivePath),
    },
  };

  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  return {
    backupSetName,
    backupSetPath,
    configFilePath,
    databaseFilePath,
    databaseMode,
    applicationArchivePath,
    manifestPath,
    warning,
  };
}
