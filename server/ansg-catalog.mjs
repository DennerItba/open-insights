import postgres from "postgres";

const FISCAL_DOMAIN_MATCHERS = [
  { domain: "NCM", patterns: [/ncm/i] },
  { domain: "CEST", patterns: [/cest/i] },
  { domain: "EAN", patterns: [/ean|gtin|barra/i] },
  { domain: "ICMS", patterns: [/icms/i] },
  { domain: "CST", patterns: [/^cst$|id_cst|cst_/i] },
  { domain: "CSOSN", patterns: [/csosn/i] },
  { domain: "PIS_COFINS", patterns: [/pis|cofins/i] },
  { domain: "IBS_ESTADUAL", patterns: [/ibs.*uf|ibs.*est|p_ibs_uf|aliq_ibs_uf/i] },
  { domain: "IBS_MUNICIPAL", patterns: [/ibs.*mun|p_ibs_mun|aliq_ibs_mun/i] },
  { domain: "CBS", patterns: [/cbs/i] },
  { domain: "CST_IBS_CBS", patterns: [/cst_ibs|ibs_cbs/i] },
  { domain: "CCLASSTRIB", patterns: [/classtrib/i] },
  { domain: "IMPOSTO_SELETIVO", patterns: [/imposto_seletivo|seletivo|(?:^|_)cst_is(?:_|$)|(?:^|_)classtrib_is(?:_|$)|(?:^|_)(?:aliq|p|v|id)_is(?:_|$)|^tb_is$/i] },
  { domain: "REDUCOES_BENEFICIOS", patterns: [/red_ibs|red_cbs|reduc|benef|diferim|cbenef/i] },
];

export async function inspectAnsgFiscalCatalog(connParams) {
  const ssl = connParams.sslMode === "require" ? { rejectUnauthorized: true } : connParams.sslMode === "prefer" ? "prefer" : false;
  const sql = postgres({
    host: connParams.host,
    port: Number(connParams.port) || 5432,
    database: connParams.database || "ansg",
    username: connParams.user,
    password: connParams.password,
    ssl,
    max: 1,
    prepare: false,
    connect_timeout: 8,
    connection: { statement_timeout: 12000, application_name: "WDTECH_FISCAL_CATALOG_RO" },
  });

  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;

      const columns = await tx`
        SELECT table_schema, table_name, column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            table_name ~* '(prod|ncm|cest|grade|trib|cst|classtrib|ibs|cbs|icms|pis|cofins|emp|seletivo|(^|_)is(_|$))'
            OR column_name ~* '(ncm|cest|ean|gtin|icms|cst|csosn|pis|cofins|ibs|cbs|classtrib|red_|benef|seletivo|(^|_)is(_|$))'
          )
        ORDER BY table_name, ordinal_position
        LIMIT 800
      `;

      const triggers = await tx`
        SELECT event_object_table AS table_name, trigger_name, event_manipulation, action_timing
        FROM information_schema.triggers
        WHERE trigger_schema = 'public'
          AND event_object_table ~* '(prod|ncm|cest|grade|trib|ibs|cbs|emp|seletivo|(^|_)is(_|$))'
        ORDER BY event_object_table, trigger_name
        LIMIT 200
      `;

      const domains = FISCAL_DOMAIN_MATCHERS.map(({ domain, patterns }) => {
        const matched = columns.filter((col) =>
          patterns.some((rx) => rx.test(col.column_name) || rx.test(col.table_name)),
        );
        return {
          domain,
          availableInAnsg: matched.length > 0,
          matchedCount: matched.length,
          sampleFields: matched.slice(0, 12).map((c) => ({
            table: `${c.table_schema}.${c.table_name}`,
            column: c.column_name,
            type: c.data_type,
          })),
        };
      });

      const missingDomains = domains.filter((d) => !d.availableInAnsg).map((d) => d.domain);

      return {
        database: connParams.database,
        inspectedAt: new Date().toISOString(),
        readOnly: true,
        totalColumnsMapped: columns.length,
        totalTriggersFound: triggers.length,
        domains,
        missingDomains,
        triggers: triggers.slice(0, 40),
        notice:
          missingDomains.length > 0
            ? `Campos ausentes no ANSG (${missingDomains.join(", ")}) são mantidos exclusivamente na base auxiliar do WDTECH Fiscal Manager. Nenhuma estrutura do ERP é alterada.`
            : "Todos os domínios fiscais analisados possuem correspondência no catálogo do ANSG (somente leitura).",
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}
