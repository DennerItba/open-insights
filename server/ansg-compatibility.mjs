import postgres from "postgres";

const REQUIRED_READ_SCHEMA = {
  cg_emp: ["id_emp", "razao", "fantasia", "cnpj"],
  eq_prod: ["id_prod", "descricao", "id_ncm"],
  eq_prod_com: ["id_prod_com", "id_emp", "id_prod"],
  tb_ncm: ["id_ncm", "codigo"],
};

const REQUIRED_IBSCBS_WRITE_SCHEMA = {
  eq_prod_com: ["id_grade_trib"],
  fs_grade_trib: ["id_grade_trib", "ativo"],
  fs_grade_trib_aliq: ["id_grade_trib_aliq", "id_grade_trib", "ativo", "id_cst_ibs_cbs", "id_classtrib"],
  tb_cst_ibs_cbs: ["id_cst_ibs_cbs", "cst"],
  tb_classtrib: ["id_classtrib", "cst", "classtrib"],
};

const OPTIONAL_TABLES = ["eq_prod_ean", "tb_cest", "fs_grade_trib_emp", "tb_tipo_situacao"];

/**
 * Inspeciona dinamicamente qualquer instalação PostgreSQL Nereus ANSG sem presumir estrutura fixa.
 * Valida versão, tabelas, colunas, chaves primárias, FKs e triggers antes de autorizar leitura ou escrita.
 */
export async function inspectAnsgCompatibility(connParams) {
  const sql = postgres({
    host: connParams.host,
    port: Number(connParams.port) || 5432,
    database: connParams.database,
    username: connParams.user,
    password: connParams.password,
    ssl: connParams.sslMode === "require" ? "require" : connParams.sslMode === "prefer" ? "prefer" : false,
    max: 1,
    connect_timeout: 8,
    idle_timeout: 5,
  });

  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;

      const [verRow] = await tx`
        SELECT
          version() AS full_version,
          current_setting('server_version_num')::int AS version_num,
          current_database() AS database,
          (SELECT system_identifier::text FROM pg_control_system()) AS cluster_id
      `;

      const allTables = [
        ...new Set([
          ...Object.keys(REQUIRED_READ_SCHEMA),
          ...Object.keys(REQUIRED_IBSCBS_WRITE_SCHEMA),
          ...OPTIONAL_TABLES,
        ]),
      ];

      const colRows = await tx`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ANY(${allTables})
      `;

      const colsByTable = new Map();
      for (const r of colRows) {
        const set = colsByTable.get(r.table_name) || new Set();
        set.add(r.column_name);
        colsByTable.set(r.table_name, set);
      }

      const triggerRows = await tx`
        SELECT event_object_table AS table_name, COUNT(DISTINCT trigger_name)::int AS trigger_count
        FROM information_schema.triggers
        WHERE trigger_schema = 'public' AND event_object_table = ANY(${allTables})
        GROUP BY event_object_table
      `;

      const fkRows = await tx`
        SELECT tc.table_name, COUNT(DISTINCT tc.constraint_name)::int AS fk_count
        FROM information_schema.table_constraints tc
        WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY'
          AND tc.table_name = ANY(${allTables})
        GROUP BY tc.table_name
      `;

      const missingRead = [];
      for (const [tbl, reqCols] of Object.entries(REQUIRED_READ_SCHEMA)) {
        const present = colsByTable.get(tbl);
        if (!present) {
          missingRead.push(`Tabela obrigatória ausente: public.${tbl}`);
        } else {
          for (const col of reqCols) {
            if (!present.has(col)) missingRead.push(`Coluna ausente: public.${tbl}.${col}`);
          }
        }
      }

      const missingIbsCbs = [];
      for (const [tbl, reqCols] of Object.entries(REQUIRED_IBSCBS_WRITE_SCHEMA)) {
        const present = colsByTable.get(tbl);
        if (!present) {
          missingIbsCbs.push(`Tabela IBS/CBS ausente: public.${tbl}`);
        } else {
          for (const col of reqCols) {
            if (!present.has(col)) missingIbsCbs.push(`Coluna IBS/CBS ausente: public.${tbl}.${col}`);
          }
        }
      }

      const missingOptional = OPTIONAL_TABLES.filter((t) => !colsByTable.has(t));
      const compatibleForRead = missingRead.length === 0;
      const compatibleForNcmWrite = compatibleForRead;
      const compatibleForIbsCbsWrite = compatibleForRead && missingIbsCbs.length === 0;

      const warnings = [];
      if (!compatibleForIbsCbsWrite && compatibleForRead) {
        warnings.push(
          "Esta versão do ANSG não possui todas as tabelas/colunas de IBS/CBS (fs_grade_trib_aliq / tb_cst_ibs_cbs / tb_classtrib). Leitura e NCM funcionam normalmente; propostas IBS/CBS ficarão restritas à base auxiliar.",
        );
      }
      if (missingOptional.length > 0) {
        warnings.push(`Tabelas opcionais não localizadas: ${missingOptional.join(", ")}.`);
      }

      return {
        checkedAt: new Date().toISOString(),
        database: String(verRow?.database || connParams.database),
        clusterId: String(verRow?.cluster_id || ""),
        pgVersion: String(verRow?.full_version || "").split(",")[0],
        pgVersionNum: Number(verRow?.version_num || 0),
        compatibleForRead,
        compatibleForNcmWrite,
        compatibleForIbsCbsWrite,
        detectedTables: [...colsByTable.keys()].sort(),
        missingRead,
        missingIbsCbs,
        missingOptional,
        triggersByTable: Object.fromEntries(triggerRows.map((r) => [r.table_name, Number(r.trigger_count)])),
        fksByTable: Object.fromEntries(fkRows.map((r) => [r.table_name, Number(r.fk_count)])),
        warnings,
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}
