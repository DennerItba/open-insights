import { readFile } from "node:fs/promises";
import process from "node:process";
import postgres from "postgres";
import {
  AnsgError, ansgBatchLimit, ansgEndpoint, ansgSourceFailure, discoverAnsg, parseAnsgMapping, validateAnsgMapping,
} from "./ansg-adapter.js";
import { createAnsgStore, migrateAnsgStore, syncAnsgBatch } from "./ansg-adapter-db.js";

const messages = {
  usage: "Uso: npm run fiscal:ansg -- check | migrate | discover <schema> | validate <mapa.json> | sync <mapa.json> [limite]",
  connection_config: "Configure a conexão PostgreSQL indicada na documentação, sem parâmetros na URL e com TLS validado.",
  local_config: "Configure FISCAL_ANSG_LOCAL_DATABASE, FISCAL_ANSG_LOCAL_USER e FISCAL_ANSG_LOCAL_PASSWORD. Não combine com FISCAL_ANSG_DATABASE_URL. A porta local padrão é 5432.",
  local_role: "A importação local não aceita uma conta administrativa. Use um login dedicado de leitura no ANSG.",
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

const verifiedTls = { rejectUnauthorized: true };
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

function sourceConfig() {
  const {
    FISCAL_ANSG_DATABASE_URL: url,
    FISCAL_ANSG_LOCAL_DATABASE: database,
    FISCAL_ANSG_LOCAL_USER: user,
    FISCAL_ANSG_LOCAL_PASSWORD: password,
    FISCAL_ANSG_LOCAL_PORT: localPort,
    FISCAL_ANSG_LOCAL_ALLOW_PLAINTEXT: localPlaintext,
  } = process.env;
  const local = [database, user, password, localPort, localPlaintext].some((value) => value !== undefined);
  if (!local) return { url, local, ssl: verifiedTls };
  const port = localPort ?? "5432";
  if (url !== undefined || !database || !/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,62}$/.test(database) ||
      !user || !password || user.includes("\0") || password.includes("\0") ||
      !/^[0-9]{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535 ||
      (localPlaintext !== undefined && !["SIM", "NAO"].includes(localPlaintext))) {
    throw new AnsgError("local_config");
  }
  // Codifica cada credencial como um componente da URL, inclusive senhas com @, # ou %.
  return {
    url: `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:${Number(port)}/${database}`,
    local,
    ssl: localPlaintext === "SIM" ? false : verifiedTls,
  };
}

function sameDatabase(left, right) {
  const sameHost = left.host === right.host || (loopbackHosts.has(left.host) && loopbackHosts.has(right.host));
  return sameHost && left.port === right.port && left.database === right.database;
}

function connect(value, migration = false, ssl = verifiedTls) {
  return postgres(value, { max: 1, prepare: false, connect_timeout: 10,
    ssl,
    connection: { statement_timeout: migration ? 30000 : 10000, lock_timeout: 3000 },
  });
}

async function checkSource(sql, endpoint) {
  try {
    const result = await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      const [row] = await tx`
        select pg_catalog.current_database() as database,
          (r.rolname = 'postgres' or r.rolsuper or r.rolbypassrls or r.rolcreaterole
            or r.rolcreatedb or r.rolreplication) as privileged
        from pg_catalog.pg_roles r where r.rolname = session_user`;
      return row;
    });
    if (result?.database !== endpoint.database) throw new AnsgError("invalid_data");
    return { readOnlyTransaction: true, privilegedLogin: result.privileged };
  } catch (error) {
    throw new AnsgError(ansgSourceFailure(error));
  }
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
  const check = command === "check" && arg === undefined;
  const inspect = ["discover", "validate"].includes(command) && arg && size === undefined;
  const sync = command === "sync" && arg && !rest.length;
  if (!migrate && !check && !inspect && !sync) throw new AnsgError("usage");
  const origin = sourceConfig();
  const appUrl = process.env.FISCAL_ANSG_APP_DATABASE_URL;
  let source, app;
  try {
    if (migrate) {
      const appEndpoint = ansgEndpoint(appUrl);
      if (origin.url && sameDatabase(ansgEndpoint(origin.url), appEndpoint)) throw new AnsgError("same_database");
      app = connect(appUrl, true);
      await migrateAnsgStore(app);
      console.log("Estrutura de leitura ANSG instalada no banco do aplicativo.");
      return;
    }
    const endpoint = ansgEndpoint(origin.url);
    if (check) {
      source = connect(origin.url, false, origin.ssl);
      const result = await checkSource(source, endpoint);
      console.log("Conexão com o ANSG confirmada em transação de somente leitura.");
      if (result.privilegedLogin) console.warn("Login privilegiado detectado. Use uma conta dedicada de leitura para importar produtos.");
      return;
    }
    if (sync) {
      if (process.env.FISCAL_ANSG_ALLOW_APP_SYNC !== "SIM") throw new AnsgError("transfer_denied");
      if (sameDatabase(ansgEndpoint(appUrl), endpoint)) throw new AnsgError("same_database");
      const limit = size === undefined ? ansgBatchLimit : Number(size);
      if (!Number.isInteger(limit) || limit < 1 || limit > ansgBatchLimit) throw new AnsgError("mapping_invalid");
      const mapping = await mappingFile(arg);
      app = connect(appUrl);
      source = connect(origin.url, false, origin.ssl);
      let privilegedLogin = false;
      const readLocalBatch = origin.local ? async (sql, profile, address, options) => {
        const verified = await checkSource(sql, address);
        if (verified.privilegedLogin) {
          privilegedLogin = true;
          throw new AnsgError("source_query");
        }
        return readAnsgBatch(sql, profile, address, options);
      } : undefined;
      const result = await syncAnsgBatch(createAnsgStore(app), source, mapping, endpoint, limit, readLocalBatch);
      if (privilegedLogin) throw new AnsgError("local_role");
      console.log(JSON.stringify(result));
      if (result.failure) process.exitCode = 1;
      return;
    }
    const mapping = command === "validate" ? await mappingFile(arg) : null;
    source = connect(origin.url, false, origin.ssl);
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
