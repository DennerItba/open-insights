import { readFile } from "node:fs/promises";
import process from "node:process";
import postgres from "postgres";
import { importReviewedVersion, monitorArchiveSource } from "./fiscal-archive.js";
import { createFiscalArchiveStore, migrateFiscalArchive } from "./fiscal-archive-db.js";

async function main([command, first, second, ...rest]) {
  const migrate = command === "migrate" && first === undefined;
  const monitor = command === "monitor" && first && second && !rest.length;
  const ingest = command === "import" && first && second && !rest.length;
  if (!migrate && !monitor && !ingest) {
    throw new Error("Uso: npm run fiscal:archive -- migrate | monitor <empresa-uuid> <fonte-uuid> | import <revisao.json> <assinatura.b64>");
  }
  const connection = process.env.FISCAL_APP_DATABASE_URL;
  if (!connection) throw new Error("Defina FISCAL_APP_DATABASE_URL com a conexão do banco do aplicativo, nunca com a conexão do ERP.");
  const sql = postgres(connection, { max: 1, prepare: false, connect_timeout: 10 });
  try {
    if (migrate) {
      console.log(await migrateFiscalArchive(sql) ? "Migração do acervo aplicada." : "Migração do acervo já aplicada.");
      return;
    }
    const store = createFiscalArchiveStore(sql);
    if (monitor) {
      const result = await monitorArchiveSource(store, { companyId: first, sourceId: second });
      console.log(JSON.stringify(result));
      if (result.state === "indisponivel") process.exitCode = 1;
      return;
    }
    const keyPath = process.env.FISCAL_ARCHIVE_REVIEW_PUBLIC_KEY_FILE;
    if (!keyPath) throw new Error("Defina FISCAL_ARCHIVE_REVIEW_PUBLIC_KEY_FILE com a chave pública Ed25519 do revisor autorizado.");
    const [bytes, signatureText, publicKeyPem] = await Promise.all([
      readFile(first), readFile(second, "utf8"), readFile(keyPath),
    ]);
    console.log(JSON.stringify(await importReviewedVersion(store, { bytes, signatureText, publicKeyPem })));
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main(process.argv.slice(2)).catch((error) => {
  // Do not print raw driver errors, filesystem paths, bindings or connection strings.
  if (error?.name === "ZodError") {
    console.error(`Manifesto ou escopo inválido: ${error.issues.map((issue) => issue.path.join(".") || "valor").join(", ")}.`);
  } else if (typeof error?.code === "string" && /^[A-Z0-9_]+$/.test(error.code)) {
    console.error(`Falha operacional (${error.code}). Verifique o banco, a migração, as permissões e os arquivos locais.`);
  } else {
    console.error(error instanceof Error ? error.message : "Falha operacional no acervo fiscal.");
  }
  process.exitCode = 1;
});
