import { readFile } from "node:fs/promises";
import process from "node:process";
import postgres from "postgres";
import {
  AnsgError, ansgBatchLimit, ansgEndpoint, ansgSourceFailure, discoverAnsg, parseAnsgMapping, validateAnsgMapping,
} from "./ansg-adapter.js";
import { createAnsgStore, migrateAnsgStore, syncAnsgBatch } from "./ansg-adapter-db.js";

const messages = {
  usage: "Uso: npm run fiscal:ansg -- migrate | discover <schema> | validate <mapa.json> | sync <mapa.json> [limite]",
  connection_config: "Configure a conexão PostgreSQL indicada na documentação, sem parâmetros na URL e com TLS validado.",
  same_database: "Use bancos distintos para o espelho do aplicativo e o ERP.",
  transfer_denied: "A transferência ao banco do aplicativo exige autorização explícita (FISCAL_ANSG_ALLOW_APP_SYNC=SIM).",
  binding_denied: "Empresa, conector, login ou mapeamento sem vínculo ativo e aprovado no banco do aplicativo.",
  mapping_invalid: "Mapeamento, tipos de colunas ou limite de lote inválidos.",
  not_app_database: "A migração exige o banco do aplicativo com as migrações fiscais existentes.",
  profile_file: "Não foi possível ler o arquivo JSON de mapeamento.",
  source_unavailable: "Falha de conexão, autenticação ou TLS no PostgreSQL de origem.",
  source_query: "Falha na consulta de leitura ao ANSG. Verifique permissões, índices e limites de tempo.",
  schema_drift: "Estrutura da tabela ANSG diferente da aprovada. Revise o mapeamento antes de retomar.",
  invalid_data: "Dados ou checkpoint não atendem ao contrato. O espelho não avançou.",
  PZ001: "O vínculo foi desativado ou alterado antes de confirmar o lote.",
  PZ002: "Outro processo avançou o cursor ou mudou a aprovação; inicie um novo lote.",
};

function connect(value, migration = false) {
  return postgres(value, { max: 1, prepare: false, connect_timeout: 10,
    ssl: { rejectUnauthorized: true },
    connection: { statement_timeout: migration ? 30000 : 10000, lock_timeout: 3000 },
  });
}

async function mappingFile(path) {
  let input;
  try {
    const bytes = await readFile(path);
    if (bytes.length > 32768) throw new Error();
    input = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new AnsgError("profile_file");
  }
  return parseAnsgMapping(input);
}

async function main([command, arg, size, ...rest]) {
  const migrate = command === "migrate" && arg === undefined;
  const inspect = ["discover", "validate"].includes(command) && arg && size === undefined;
  const sync = command === "sync" && arg && !rest.length;
  if (!migrate && !inspect && !sync) throw new AnsgError("usage");
  const sourceUrl = process.env.FISCAL_ANSG_DATABASE_URL;
  const appUrl = process.env.FISCAL_ANSG_APP_DATABASE_URL;
  let source, app;
  try {
    if (migrate) {
      const appEndpoint = ansgEndpoint(appUrl);
      if (sourceUrl && JSON.stringify(ansgEndpoint(sourceUrl)) === JSON.stringify(appEndpoint)) throw new AnsgError("same_database");
      app = connect(appUrl, true);
      await migrateAnsgStore(app);
      console.log("Estrutura de leitura ANSG instalada no banco do aplicativo.");
      return;
    }
    const endpoint = ansgEndpoint(sourceUrl);
    if (sync) {
      if (process.env.FISCAL_ANSG_ALLOW_APP_SYNC !== "SIM") throw new AnsgError("transfer_denied");
      if (JSON.stringify(ansgEndpoint(appUrl)) === JSON.stringify(endpoint)) throw new AnsgError("same_database");
      const limit = size === undefined ? ansgBatchLimit : Number(size);
      if (!Number.isInteger(limit) || limit < 1 || limit > ansgBatchLimit) throw new AnsgError("mapping_invalid");
      const mapping = await mappingFile(arg);
      app = connect(appUrl);
      source = connect(sourceUrl);
      const result = await syncAnsgBatch(createAnsgStore(app), source, mapping, endpoint, limit);
      console.log(JSON.stringify(result));
      if (result.failure) process.exitCode = 1;
      return;
    }
    const mapping = command === "validate" ? await mappingFile(arg) : null;
    source = connect(sourceUrl);
    try {
      const result = mapping ? await validateAnsgMapping(source, mapping, endpoint) : await discoverAnsg(source, arg);
      console.log(JSON.stringify(result, null, 2));
    } catch (error) {
      throw new AnsgError(ansgSourceFailure(error));
    }
  } finally {
    await Promise.allSettled([source, app].filter(Boolean).map((connection) => connection.end({ timeout: 5 })));
  }
}

main(process.argv.slice(2)).catch((error) => {
  // Não exiba DSNs, parâmetros, mensagens brutas do driver ou dados do ERP.
  console.error(Object.hasOwn(messages, error?.code) ? messages[error.code] : "Falha operacional no banco do aplicativo. Confira a conexão, a migração e as permissões.");
  process.exitCode = 1;
});
