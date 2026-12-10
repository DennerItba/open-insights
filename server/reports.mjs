function escapeCsv(value) {
  const s = String(value ?? "").replace(/\r?\n/g, " ");
  if (/[",;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildReportMeta({ title, companyName, source, legalBasis, version, validity, analyst }) {
  return {
    brand: "WDTECH Fiscal Manager — Inteligência Tributária Nacional",
    slogan: "A tecnologia em suas mãos.",
    title: title || "Relatório Fiscal",
    companyName: companyName || "Empresa não selecionada",
    generatedAt: new Date().toLocaleString("pt-BR"),
    source: source || "Base auxiliar local WDTECH Fiscal",
    legalBasis: legalBasis || "EC 132/2023 · LC 214/2025 · LC 227/2026 · Dec. 12.955/2026",
    version: version || "v1.0.0",
    validity: validity || new Date().toISOString().slice(0, 10),
    analyst: analyst || process.env.USERNAME || "Operador Local",
    limitations:
      "Este relatório tem caráter técnico-informativo em modo somente leitura. Não substitui revisão fiscal formal e não grava alterações no ERP ANSG.",
  };
}

export function generateCsvReport(meta, columns, rows) {
  const headerLines = [
    `# ${meta.brand}`,
    `# Relatório: ${meta.title}`,
    `# Empresa: ${meta.companyName} | Gerado em: ${meta.generatedAt} | Responsável: ${meta.analyst}`,
    `# Fonte: ${meta.source} | Versão: ${meta.version} | Vigência: ${meta.validity}`,
    `# Fundamento Legal: ${meta.legalBasis}`,
    `# Limitações: ${meta.limitations}`,
    "",
  ];
  const colHeader = columns.map((c) => escapeCsv(c.label)).join(";");
  const dataLines = rows.map((row) => columns.map((c) => escapeCsv(row[c.key])).join(";"));
  return "\uFEFF" + [...headerLines, colHeader, ...dataLines].join("\r\n");
}

export function generateExcelXmlReport(meta, columns, rows) {
  const metaRows = [
    [meta.brand],
    [`Relatório: ${meta.title}`],
    [`Empresa: ${meta.companyName}`, `Gerado em: ${meta.generatedAt}`, `Responsável: ${meta.analyst}`],
    [`Fonte: ${meta.source}`, `Versão: ${meta.version}`, `Vigência: ${meta.validity}`],
    [`Fundamento Legal: ${meta.legalBasis}`],
    [`Limitações: ${meta.limitations}`],
    [],
  ];

  const renderRow = (cells, styleId) =>
    `<Row>${cells
      .map(
        (v) =>
          `<Cell${styleId ? ` ss:StyleID="${styleId}"` : ""}><Data ss:Type="String">${escapeXml(v)}</Data></Cell>`,
      )
      .join("")}</Row>`;

  const xmlRows = [
    ...metaRows.map((r, idx) => renderRow(r, idx === 0 ? "Title" : "Meta")),
    renderRow(
      columns.map((c) => c.label),
      "Header",
    ),
    ...rows.map((row) =>
      renderRow(
        columns.map((c) => row[c.key] ?? ""),
        null,
      ),
    ),
  ].join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Title"><Font ss:Bold="1" ss:Size="13" ss:Color="#0B1630"/></Style>
    <Style ss:ID="Meta"><Font ss:Size="9" ss:Color="#475569"/></Style>
    <Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0B1630" ss:Pattern="Solid"/></Style>
  </Styles>
  <Worksheet ss:Name="Relatorio">
    <Table>
      ${xmlRows}
    </Table>
  </Worksheet>
</Workbook>`;
}

export function generatePrintableHtmlReport(meta, columns, rows) {
  const ths = columns.map((c) => `<th>${escapeXml(c.label)}</th>`).join("");
  const trs = rows
    .map((row) => `<tr>${columns.map((c) => `<td>${escapeXml(row[c.key] ?? "")}</td>`).join("")}</tr>`)
    .join("");
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeXml(meta.title)} — WDTECH Fiscal Manager</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
    header { display: flex; align-items: center; gap: 12px; border-bottom: 3px solid #0b1630; padding-bottom: 12px; margin-bottom: 16px; }
    .brand-logo { width: 42px; height: 42px; object-fit: contain; border-radius: 50%; flex-shrink: 0; }
    h1 { margin: 0; font-size: 18px; color: #0b1630; }
    .sub { font-size: 11px; color: #475569; margin-top: 2px; }
    .meta { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 10px; margin-bottom: 16px; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { background: #0b1630; color: #fff; text-align: left; padding: 6px 8px; font-size: 11px; }
    td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; vertical-align: top; }
    footer { margin-top: 20px; border-top: 1px solid #cbd5e1; padding-top: 8px; font-size: 10px; color: #64748b; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <header>
    <img src="/branding/wdtech-logo-v2.png" alt="Logo WDTECH" class="brand-logo" />
    <div>
      <h1>${escapeXml(meta.brand)}</h1>
      <div class="sub">${escapeXml(meta.slogan)} · ${escapeXml(meta.title)}</div>
    </div>
  </header>
  <div class="meta">
    <div><strong>Empresa:</strong> ${escapeXml(meta.companyName)}</div>
    <div><strong>Data / Hora:</strong> ${escapeXml(meta.generatedAt)}</div>
    <div><strong>Fonte:</strong> ${escapeXml(meta.source)}</div>
    <div><strong>Versão / Vigência:</strong> ${escapeXml(meta.version)} · ${escapeXml(meta.validity)}</div>
    <div><strong>Fundamento Legal:</strong> ${escapeXml(meta.legalBasis)}</div>
    <div><strong>Responsável:</strong> ${escapeXml(meta.analyst)}</div>
  </div>
  <p class="no-print"><button onclick="window.print()" style="padding:6px 12px;background:#0b1630;color:#fff;border:0;border-radius:4px;cursor:pointer;">Imprimir / Salvar em PDF</button></p>
  <table>
    <thead><tr>${ths}</tr></thead>
    <tbody>${trs || `<tr><td colspan="${columns.length}">Nenhum registro para o recorte selecionado.</td></tr>`}</tbody>
  </table>
  <footer><strong>Limitações da avaliação:</strong> ${escapeXml(meta.limitations)}</footer>
</body>
</html>`;
}
