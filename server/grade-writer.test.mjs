import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import postgres from "postgres";

import { createAnsgTransactionalExecutor } from "./ansg-writer.mjs";
import { verifyBackupIntegrity } from "./backup.mjs";
import { loadProtectedPassword } from "./dpapi.mjs";
import { applyApprovedProposal, revertExecution } from "./erp-writer.mjs";
import { approveProposal, createProposal } from "./proposals.mjs";
import { getDataDir, loadConfig } from "./store.mjs";

async function resolveDisposablePgParams() {
  // CI: banco postgres efêmero do runner, nunca ANSG de cliente.
  if (process.env.CI === "true" && process.env.WDTECH_TEST_PG_PASSWORD) {
    return {host:"127.0.0.1",port:5432,database:"postgres",user:"postgres",password:process.env.WDTECH_TEST_PG_PASSWORD,sslMode:"disable"};
  }
  try {
    const dir = getDataDir();
    const cfg = await loadConfig(dir);
    const password = await loadProtectedPassword(dir);
    if (!cfg.host || !cfg.user || password === null) return null;
    // Usa o banco administrativo 'postgres' (nunca cria outro ANSG nem toca em tabelas do ANSG)
    return {
      host: cfg.host,
      port: Number(cfg.port) || 5432,
      database: "postgres",
      user: cfg.user,
      password,
      sslMode: "disable",
    };
  } catch {
    return null;
  }
}

const pgParams = await resolveDisposablePgParams();

test("Gravador IBS/CBS em grade tributária (14 cenários obrigatórios em schema descartável)", { skip: !pgParams }, async () => {
  const schema = `wdtech_grade_test_${randomBytes(5).toString("hex")}`;
  const sql = postgres({
    host: pgParams.host,
    port: pgParams.port,
    database: pgParams.database,
    username: pgParams.user,
    password: pgParams.password,
    ssl: false,
    max: 1,
  });
  const dataDir = await mkdtemp(join(tmpdir(), "wdtech-grade-writer-"));

  try {
    // Criar estrutura sintética idêntica ao relacionamento real do Nereus no schema descartável
    await sql`CREATE SCHEMA ${sql(schema)}`;
    await sql`CREATE TABLE ${sql(schema)}.tb_cest (id_cest bigint PRIMARY KEY, cd_cest varchar(10))`;
    await sql`CREATE TABLE ${sql(schema)}.tb_ncm (id_ncm bigint PRIMARY KEY, codigo varchar(10), valida varchar(3) DEFAULT 'SIM', id_cest bigint REFERENCES ${sql(schema)}.tb_cest(id_cest))`;
    await sql`CREATE TABLE ${sql(schema)}.eq_prod (id_prod bigint PRIMARY KEY, descricao varchar(120), id_ncm bigint REFERENCES ${sql(schema)}.tb_ncm(id_ncm))`;
    await sql`CREATE TABLE ${sql(schema)}.fs_grade_trib (id_grade_trib bigint PRIMARY KEY, descricao varchar(100), ativo varchar(3) DEFAULT 'SIM')`;
    await sql`CREATE TABLE ${sql(schema)}.eq_prod_com (id_prod_com bigint PRIMARY KEY, id_emp bigint NOT NULL, id_prod bigint NOT NULL REFERENCES ${sql(schema)}.eq_prod(id_prod), id_grade_trib bigint REFERENCES ${sql(schema)}.fs_grade_trib(id_grade_trib))`;
    await sql`CREATE TABLE ${sql(schema)}.tb_cst_ibs_cbs (id_cst_ibs_cbs bigint PRIMARY KEY, cst varchar(3) NOT NULL, descricao varchar(120))`;
    await sql`CREATE TABLE ${sql(schema)}.tb_classtrib (id_classtrib bigint PRIMARY KEY, cst varchar(3) NOT NULL, classtrib varchar(6) NOT NULL, nome_classtrib varchar(120))`;
    await sql`
      CREATE TABLE ${sql(schema)}.fs_grade_trib_aliq (
        id_grade_trib_aliq bigint PRIMARY KEY,
        id_grade_trib bigint NOT NULL REFERENCES ${sql(schema)}.fs_grade_trib(id_grade_trib),
        ativo varchar(3) NOT NULL DEFAULT 'SIM',
        id_cst_ibs_cbs bigint REFERENCES ${sql(schema)}.tb_cst_ibs_cbs(id_cst_ibs_cbs),
        id_classtrib bigint REFERENCES ${sql(schema)}.tb_classtrib(id_classtrib)
      )
    `;

    // Popular referências oficiais sintéticas
    await sql`INSERT INTO ${sql(schema)}.tb_ncm (id_ncm, codigo) VALUES (1, '95030099'), (2, '39232190')`;
    await sql`INSERT INTO ${sql(schema)}.tb_cst_ibs_cbs (id_cst_ibs_cbs, cst, descricao) VALUES (1, '000', 'Tributação integral'), (2, '200', 'Alíquota reduzida/zero')`;
    await sql`INSERT INTO ${sql(schema)}.tb_classtrib (id_classtrib, cst, classtrib, nome_classtrib) VALUES (1, '000', '000001', 'Tributação integral padrão'), (2, '000', '000002', 'Tributação integral alternativa'), (3, '200', '200003', 'Alíquota zero cesta básica')`;

    // Grades:
    // 100 = independente (produto 10, 2 linhas ativas + 1 linha inativa)
    // 200 = independente (produto 20, 1 linha ativa - verificar que alterar grade 100 NÃO altera grade 200)
    // 300 = compartilhada homogênea (produtos 30 e 31, ambos NCM 95030099)
    // 400 = compartilhada heterogênea (produtos 40 NCM 95030099 e 41 NCM 39232190 -> deve bloquear!)
    // 500 = compartilhada entre 2 empresas (empresa 1 e empresa 2 -> deve bloquear por isolamento!)
    await sql`INSERT INTO ${sql(schema)}.fs_grade_trib (id_grade_trib, descricao) VALUES (100, 'Grade Indep 10'), (200, 'Grade Indep 20'), (300, 'Grade Homogenea'), (400, 'Grade Heterogenea'), (500, 'Grade MultiEmp')`;
    await sql`INSERT INTO ${sql(schema)}.eq_prod (id_prod, descricao, id_ncm) VALUES (10, 'Prod Indep 10', 1), (20, 'Prod Indep 20', 1), (30, 'Balao A', 1), (31, 'Balao B', 1), (40, 'Balao C', 1), (41, 'Saco Plastico', 2), (50, 'Prod MultiEmp', 1)`;
    await sql`INSERT INTO ${sql(schema)}.eq_prod_com (id_prod_com, id_emp, id_prod, id_grade_trib) VALUES (1, 1, 10, 100), (2, 1, 20, 200), (3, 1, 30, 300), (4, 1, 31, 300), (5, 1, 40, 400), (6, 1, 41, 400), (7, 1, 50, 500), (8, 2, 50, 500)`;
    await sql`
      INSERT INTO ${sql(schema)}.fs_grade_trib_aliq (id_grade_trib_aliq, id_grade_trib, ativo, id_cst_ibs_cbs, id_classtrib) VALUES
        (1001, 100, 'SIM', 1, 1),
        (1002, 100, 'SIM', 1, 1),
        (1003, 100, 'NAO', 1, 1),
        (2001, 200, 'SIM', 1, 1),
        (3001, 300, 'SIM', 1, 1),
        (3002, 300, 'SIM', 1, 1),
        (4001, 400, 'SIM', 1, 1),
        (5001, 500, 'SIM', 1, 1)
    `;

    const executor = createAnsgTransactionalExecutor(pgParams, { schema, skipFingerprintCheck: true });

    // 1. Escrita isolada do cClassTrib compatível (000001 -> 000002 mantendo CST 000) em grade com 2 linhas ativas + 1 inativa
    const onlyCt = await executor.applyInTransaction({
      companyId: "1",
      productId: "10",
      changes: [{ field: "cClassTrib", table: "public.fs_grade_trib_aliq", beforeValue: "000001", afterValue: "000002" }],
    });
    assert.equal(onlyCt.affectedRows, 2); // Atualiza TODAS as 2 linhas ativas (sem LIMIT 1) e preserva a inativa!
    const [inactiveLine] = await sql`SELECT id_classtrib::text FROM ${sql(schema)}.fs_grade_trib_aliq WHERE id_grade_trib_aliq = 1003`;
    assert.equal(inactiveLine.id_classtrib, "1"); // Linha inativa preservada
    const prod20Unchanged = await executor.readCurrentProduct("1", "20");
    assert.equal(prod20Unchanged.cClassTrib, "000001"); // Grade independente 200 não foi tocada

    // 2. Compatibilidade CST × cClassTrib: tentar gravar apenas CST 200 mantendo cClassTrib 000002 deve falhar com rollback
    await assert.rejects(
      executor.applyInTransaction({
        companyId: "1",
        productId: "10",
        changes: [{ field: "cstIbsCbs", table: "public.fs_grade_trib_aliq", beforeValue: "000", afterValue: "200" }],
      }),
      /Incompatibilidade tributária/,
    );
    const afterFailedCst = await executor.readCurrentProduct("1", "10");
    assert.equal(afterFailedCst.cstIbsCbs, "000"); // Rollback garantido

    // 3. Falha de FK / código inexistente em tb_cst_ibs_cbs e tb_classtrib
    await assert.rejects(
      executor.applyInTransaction({
        companyId: "1",
        productId: "10",
        changes: [{ field: "cstIbsCbs", table: "public.fs_grade_trib_aliq", beforeValue: "000", afterValue: "999" }],
      }),
      /não localizado na tabela de referência tb_cst_ibs_cbs/,
    );
    await assert.rejects(
      executor.applyInTransaction({
        companyId: "1",
        productId: "10",
        changes: [{ field: "cClassTrib", table: "public.fs_grade_trib_aliq", beforeValue: "000002", afterValue: "999999" }],
      }),
      /não localizado na tabela de referência tb_classtrib/,
    );

    // 4. Fluxo completo: Proposta -> Aprovação -> Backup por linha (id_grade_trib_aliq) -> Escrita simultânea CST+cClassTrib -> Verificação -> Reversão
    const prop = await createProposal(
      {
        companyId: "1",
        productId: "10",
        productDescription: "Prod Indep 10",
        legalBasis: "Teste sintético simultâneo CST 200 + cClassTrib 200003",
        changes: [
          { field: "cstIbsCbs", table: "public.fs_grade_trib_aliq", beforeValue: "000", afterValue: "200" },
          { field: "cClassTrib", table: "public.fs_grade_trib_aliq", beforeValue: "000002", afterValue: "200003" },
        ],
      },
      dataDir,
    );
    await approveProposal("1", prop.id, { actor: "Aprovador", role: "aprovador_fiscal" }, dataDir);
    const applied = await applyApprovedProposal({
      companyId: "1",
      proposalId: prop.id,
      actor: "Operador",
      role: "operador_autorizado",
      executor,
      dataDir,
      env: { ERP_WRITE_ENABLED: "true" },
    });
    assert.equal(applied.ok, true);
    assert.equal(applied.affectedRows, 2);

    // Conferir backup preservou id_grade_trib_aliq como PK (nunca id_prod!) e IDs antes/depois
    const bkp = await verifyBackupIntegrity(applied.executionId, dataDir);
    assert.ok(bkp.body.records.every((r) => r.primaryKey && r.primaryKey.id_grade_trib_aliq && !r.primaryKey.id_prod));
    assert.equal(bkp.body.records[0].idGradeTrib, "100");
    assert.equal(bkp.body.records[0].beforeCstId, "1");
    assert.equal(bkp.body.records[0].afterCstId, "2");
    assert.equal(bkp.body.records[0].beforeClassTribId, "2");
    assert.equal(bkp.body.records[0].afterClassTribId, "3");

    // Verificação pós-gravação no PostgreSQL
    const afterBoth = await executor.readCurrentProduct("1", "10");
    assert.equal(afterBoth.cstIbsCbs, "200");
    assert.equal(afterBoth.cClassTrib, "200003");

    // 5. Teste de concorrência na reversão: simular alteração externa pelo Nereus na linha 1002 -> reversão DEVE bloquear
    await sql`UPDATE ${sql(schema)}.fs_grade_trib_aliq SET id_cst_ibs_cbs = 1, id_classtrib = 1 WHERE id_grade_trib_aliq = 1002`;
    const blockedRev = await revertExecution({
      executionId: applied.executionId,
      companyId: "1",
      actor: "Operador",
      role: "operador_autorizado",
      executor,
      dataDir,
      env: { ERP_WRITE_ENABLED: "true" },
    });
    assert.equal(blockedRev.ok, false);
    assert.equal(blockedRev.blockedByConflict, true);

    // Restaurar linha 1002 para o estado pós-gravação e executar reversão limpa
    await sql`UPDATE ${sql(schema)}.fs_grade_trib_aliq SET id_cst_ibs_cbs = 2, id_classtrib = 3 WHERE id_grade_trib_aliq = 1002`;
    const reverted = await revertExecution({
      executionId: applied.executionId,
      companyId: "1",
      actor: "Operador",
      role: "operador_autorizado",
      executor,
      dataDir,
      env: { ERP_WRITE_ENABLED: "true" },
    });
    assert.equal(reverted.ok, true);
    const afterRevert = await executor.readCurrentProduct("1", "10");
    assert.equal(afterRevert.cstIbsCbs, "000");
    assert.equal(afterRevert.cClassTrib, "000002");

    // 6. Grade homogênea não autoriza alterações em outros produtos sem revisão.
    assert.equal(await executor.readCurrentProduct("999", "30"), null);
    await assert.rejects(executor.applyInTransaction({
      companyId: "999", productId: "30",
      changes: [{ field: "ncm", beforeValue: "95030099", afterValue: "39232190" }],
    }), /Produto não vinculado/);
    await assert.rejects(executor.applyInTransaction({
      companyId: "1", productId: "30",
      changes: [
        { field: "cstIbsCbs", beforeValue: "000", afterValue: "200" },
        { field: "cClassTrib", beforeValue: "000001", afterValue: "200003" },
      ],
    }), /autorização conjunta obrigatórias/);
    assert.equal((await executor.readCurrentProduct("1", "31")).cClassTrib, "000001");
    // Exercitar a autorização explícita do executor apenas no schema sintético.
    const homo = await executor.applyInTransaction({
      companyId: "1",
      productId: "30",
      allowSharedGrade: true,
      changes: [
        { field: "cstIbsCbs", table: "public.fs_grade_trib_aliq", beforeValue: "000", afterValue: "200" },
        { field: "cClassTrib", table: "public.fs_grade_trib_aliq", beforeValue: "000001", afterValue: "200003" },
      ],
    });
    assert.equal(homo.affectedRows, 2);
    assert.equal(homo.gradeAudit.sharedProductsCount, 2);

    // 7. Grade compartilhada heterogênea (produtos 40 e 41 com NCMs distintos) -> BLOQUEIA e lista produtos afetados
    await assert.rejects(
      executor.applyInTransaction({
        companyId: "1",
        productId: "40",
        changes: [
          { field: "cstIbsCbs", table: "public.fs_grade_trib_aliq", beforeValue: "000", afterValue: "200" },
          { field: "cClassTrib", table: "public.fs_grade_trib_aliq", beforeValue: "000001", afterValue: "200003" },
        ],
      }),
      /NCMs distintos.*escrita foi interrompida/,
    );

    // 8. Isolamento entre empresas: grade 500 compartilhada entre Empresa 1 e Empresa 2 -> BLOQUEIA
    await assert.rejects(
      executor.applyInTransaction({
        companyId: "1",
        productId: "50",
        changes: [
          { field: "cstIbsCbs", table: "public.fs_grade_trib_aliq", beforeValue: "000", afterValue: "200" },
          { field: "cClassTrib", table: "public.fs_grade_trib_aliq", beforeValue: "000001", afterValue: "200003" },
        ],
      }),
      /compartilhada por 2 empresas.*isolamento entre empresas/,
    );
  } finally {
    await sql`DROP SCHEMA IF EXISTS ${sql(schema)} CASCADE`.catch(() => {});
    await sql.end({ timeout: 5 }).catch(() => {});
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});
