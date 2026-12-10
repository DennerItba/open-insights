import postgres from "postgres";

function connectAnsg(connParams) {
  const ssl = connParams.sslMode === "require" ? { rejectUnauthorized: true } : connParams.sslMode === "prefer" ? "prefer" : false;
  return postgres({
    host: connParams.host,
    port: Number(connParams.port) || 5432,
    database: connParams.database || "ansg",
    username: connParams.user,
    password: connParams.password,
    ssl,
    max: 1,
    prepare: false,
    connect_timeout: 8,
    connection: {
      statement_timeout: 15000,
      lock_timeout: 4000,
      application_name: "ANSETUP",
    },
  });
}

export async function getAnsgDatabaseIdentity(connParams) {
  const sql = connectAnsg(connParams);
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;
      const [row] = await tx`
        SELECT
          d.oid::text AS db_oid,
          current_database() AS database,
          version() AS server_version,
          (SELECT system_identifier::text FROM pg_control_system()) AS cluster_id
        FROM pg_database d
        WHERE d.datname = current_database()
      `;
      return {
        dbOid: String(row.db_oid),
        clusterId: String(row.cluster_id || ""),
        database: String(row.database),
        serverVersion: String(row.server_version),
        fingerprint: `${connParams.host}:${connParams.port}/${row.database}:${row.db_oid}`,
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

/**
 * Executor transacional real para o ANSG, estritamente vinculado ao
 * fingerprint (`host:port/db:oid`) E ao `clusterId` (`pg_control_system().system_identifier`).
 * Nunca desabilita triggers ou constraints do Nereus.
 */
export function createAnsgTransactionalExecutor(connParams, { authorizedFingerprint, authorizedClusterId } = {}) {
  return {
    async readCurrentProduct(companyId, productId) {
      const sql = connectAnsg(connParams);
      const empId = Number(companyId);
      const prodId = Number(productId);
      try {
        return await sql.begin(async (tx) => {
          await tx`SET TRANSACTION READ ONLY`;
          const [row] = await tx`
            SELECT
              p.id_prod,
              COALESCE(n.codigo, '') AS ncm,
              COALESCE(c.cd_cest, '') AS cest,
              COALESCE((
                SELECT cb.cst FROM public.fs_grade_trib_aliq a
                JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = a.id_cst_ibs_cbs
                WHERE a.id_grade_trib = com.id_grade_trib AND a.ativo = 'SIM'
                ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
              ), '') AS cst_ibscbs,
              COALESCE((
                SELECT ct.classtrib FROM public.fs_grade_trib_aliq a
                JOIN public.tb_classtrib ct ON ct.id_classtrib = a.id_classtrib
                WHERE a.id_grade_trib = com.id_grade_trib AND a.ativo = 'SIM'
                ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
              ), '') AS classtrib
            FROM public.eq_prod p
            LEFT JOIN public.eq_prod_com com ON com.id_prod = p.id_prod AND com.id_emp = ${empId}
            LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
            LEFT JOIN public.tb_cest c ON c.id_cest = n.id_cest
            WHERE p.id_prod = ${prodId}
            LIMIT 1
          `;
          if (!row) return null;
          return {
            ncm: String(row.ncm || "").trim(),
            cest: String(row.cest || "").trim(),
            cstIbsCbs: String(row.cst_ibscbs || "").trim(),
            cClassTrib: String(row.classtrib || "").trim(),
          };
        });
      } finally {
        await sql.end({ timeout: 3 }).catch(() => {});
      }
    },

    async applyInTransaction({ companyId, productId, changes, expectedRows = 1 }) {
      if (!authorizedFingerprint) {
        throw new Error("Identidade da base ANSG autorizada (authorizedFingerprint) não informada.");
      }
      const sql = connectAnsg(connParams);
      const prodId = Number(productId);
      try {
        return await sql.begin(async (tx) => {
          await tx`SET LOCAL application_name = 'ANSETUP'`;
          const [idRow] = await tx`
            SELECT
              d.oid::text AS db_oid,
              current_database() AS database,
              (SELECT system_identifier::text FROM pg_control_system()) AS cluster_id
            FROM pg_database d WHERE d.datname = current_database()
          `;
          const liveFingerprint = `${connParams.host}:${connParams.port}/${idRow.database}:${idRow.db_oid}`;
          const liveCluster = String(idRow.cluster_id || "");
          if (liveFingerprint !== authorizedFingerprint) {
            throw new Error(`Proteção de destino: banco conectado (${liveFingerprint}) difere da base autorizada (${authorizedFingerprint}).`);
          }
          if (authorizedClusterId && liveCluster !== authorizedClusterId) {
            throw new Error(`Proteção de cluster: cluster conectado (${liveCluster}) difere do cluster autorizado (${authorizedClusterId}).`);
          }

          let affectedRows = 0;
          for (const ch of changes) {
            if (ch.field === "ncm") {
              const targetCode = String(ch.afterValue || "").replace(/\D/g, "");
              const [ncmRow] = await tx`
                SELECT id_ncm FROM public.tb_ncm
                WHERE codigo = ${targetCode}
                ORDER BY CASE WHEN COALESCE(valida, 'SIM') <> 'NAO' THEN 0 ELSE 1 END, id_ncm ASC
                LIMIT 1
              `;
              if (!ncmRow) {
                throw new Error(`NCM ${targetCode} não encontrado na tabela public.tb_ncm do ANSG.`);
              }
              const res = await tx`
                UPDATE public.eq_prod
                SET id_ncm = ${ncmRow.id_ncm}
                WHERE id_prod = ${prodId}
              `;
              affectedRows = res.count;
              if (affectedRows !== expectedRows) {
                throw new Error(`Divergência de linhas afetadas em public.eq_prod (${affectedRows} != ${expectedRows}). Rollback executado.`);
              }
            } else {
              throw new Error(`Escrita direta para o campo "${ch.field}" requer rotina específica de grade compartilhada.`);
            }
          }
          return { affectedRows };
        });
      } finally {
        await sql.end({ timeout: 3 }).catch(() => {});
      }
    },
  };
}
