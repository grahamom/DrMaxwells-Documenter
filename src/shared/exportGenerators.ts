/**
 * @file exportGenerators.ts
 * @author Ruaidhrí Maxwell
 * @description Consolidated CSV, Markdown, and standalone interactive HTML report generators.
 * Shared across the web dashboard and the zero-browser Node.js batch CLI.
 */

import type { ConsolidatedReportBundle } from './tableauTypes.ts';

/** Escapes CSV values safely and neutralizes spreadsheet formula injection prefixes. */
function csvCell(value: unknown): string {
  let str = value === undefined || value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  return lines.join('\r\n');
}

/** Escapes arbitrary workbook text before embedding in standalone HTML output. */
function escapeHtml(value: unknown): string {
  const str = value === undefined || value === null ? '' : String(value);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return 'Offline / Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

/** Consolidated CSV of all Calculated Fields across all loaded files. */
export function calculatedFieldsToCsv(bundle: ConsolidatedReportBundle): string {
  const headers = [
    'Workbook / File',
    'Data Source',
    'Caption',
    'Internal Name',
    'Data Type',
    'Role',
    'Default Aggregation',
    'Readable Formula',
    'Raw Formula',
    'LOD Expression',
    'Table Calculation',
    'Folder',
    'Hidden',
    'Referenced Fields',
    'Referenced Parameters',
    'Used In Worksheets / Steps',
    'Used In Dashboards',
    'Usage Count',
    'Status',
    'Comment',
    'AI Summary',
  ];

  const rows: unknown[][] = [];
  for (const doc of bundle.documents) {
    for (const calc of doc.calculatedFields) {
      rows.push([
        doc.workbookName,
        calc.datasourceName,
        calc.caption,
        calc.internalName,
        calc.datatype,
        calc.role,
        calc.defaultAggregation,
        calc.formulaReadable,
        calc.formulaRaw,
        calc.hasLod ? calc.lodType || 'Yes' : 'No',
        calc.hasTableCalc ? 'Yes' : 'No',
        calc.folder,
        calc.hidden ? 'Yes' : 'No',
        calc.referencedFields.join('; '),
        calc.referencedParameters.join('; '),
        calc.usedInWorksheets.join('; '),
        calc.usedInDashboards.join('; '),
        calc.usageCount,
        calc.isUnused ? 'Unused' : 'Active',
        calc.comment,
        calc.aiSummary ?? '',
      ]);
    }
  }
  return toCsv(headers, rows);
}

/** Consolidated CSV of all Parameters across all loaded files. */
export function parametersToCsv(bundle: ConsolidatedReportBundle): string {
  const headers = [
    'Workbook / File',
    'Caption',
    'Internal Name',
    'Data Type',
    'Current Value',
    'Current Alias',
    'Domain Type',
    'Allowable Values / Range',
    'Display Format',
    'Referenced By Calculations',
    'Used In Worksheets',
    'Used In Dashboards',
    'Usage Count',
    'Status',
    'Comment',
  ];

  const rows: unknown[][] = [];
  for (const doc of bundle.documents) {
    for (const p of doc.parameters) {
      let domainDetail = 'Any value';
      if (p.domainType === 'list') {
        domainDetail = p.allowableValues
          .map((m) => (m.alias ? `${m.value} (${m.alias})` : m.value))
          .join('; ');
      } else if (p.domainType === 'range') {
        domainDetail = `Min: ${p.rangeMin || '-'} | Max: ${p.rangeMax || '-'} | Step: ${p.rangeStep || '-'}`;
      }

      rows.push([
        doc.workbookName,
        p.caption,
        p.internalName,
        p.datatype,
        p.currentValue,
        p.currentAlias,
        p.domainType,
        domainDetail,
        p.displayFormat,
        p.referencedByCalcs.join('; '),
        p.usedInWorksheets.join('; '),
        p.usedInDashboards.join('; '),
        p.usageCount,
        p.isUnused ? 'Unused' : 'Active',
        p.comment,
      ]);
    }
  }
  return toCsv(headers, rows);
}

/** Consolidated CSV of all Data Sources, Connections, and Custom SQL blocks. */
export function dataSourcesToCsv(bundle: ConsolidatedReportBundle): string {
  const headers = [
    'Workbook / File',
    'Data Source',
    'Published',
    'Extract Enabled',
    'Connection Class',
    'Server / File',
    'Database',
    'Schema',
    'Tables',
    'Raw Fields',
    'Calculated Fields',
    'Custom SQL Count',
    'Custom SQL Query',
    'AI SQL Summary',
  ];

  const rows: unknown[][] = [];
  for (const doc of bundle.documents) {
    for (const ds of doc.datasources) {
      const conn = ds.connections[0];
      const sqlCombined = ds.customSqls.map((s) => `[${s.name}]\n${s.sql}`).join('\n---\n');
      const sqlSummaries = ds.customSqls
        .map((s) => (s.aiSummary ? `[${s.name}] ${s.aiSummary}` : ''))
        .filter(Boolean)
        .join(' | ');

      rows.push([
        doc.workbookName,
        ds.caption,
        ds.isPublished ? 'Yes' : 'No',
        ds.hasExtract ? 'Yes' : 'No',
        conn?.connectionClass ?? '',
        conn?.server || conn?.filename || '',
        conn?.dbname ?? '',
        conn?.schema ?? '',
        ds.tables.join('; '),
        ds.rawFieldCount,
        ds.calculatedFieldCount,
        ds.customSqls.length,
        sqlCombined,
        sqlSummaries,
      ]);
    }
  }
  return toCsv(headers, rows);
}

/** Consolidated CSV of all Tableau Prep workflow transformation steps. */
export function workflowStepsToCsv(bundle: ConsolidatedReportBundle): string {
  const headers = [
    'Workflow File',
    'Step Name',
    'Step Type',
    'Upstream Steps',
    'Downstream Steps',
    'Fields Modified',
    'Transformation Summary',
  ];

  const rows: unknown[][] = [];
  for (const doc of bundle.documents) {
    for (const step of doc.workflowSteps) {
      rows.push([
        doc.workbookName,
        step.name,
        step.stepType,
        step.upstreamStepIds.join('; '),
        step.downstreamStepIds.join('; '),
        step.fieldsModified.join('; '),
        step.actionSummary,
      ]);
    }
  }
  return toCsv(headers, rows);
}

/** Consolidated CSV of all directed Lineage Edges across all loaded files. */
export function lineageToCsv(bundle: ConsolidatedReportBundle): string {
  const headers = [
    'Workbook / File',
    'Source Type',
    'Source Name',
    'Relationship',
    'Target Type',
    'Target Name',
  ];

  const rows: unknown[][] = [];
  for (const doc of bundle.documents) {
    const nodeMap = new Map(doc.lineageNodes.map((n) => [n.id, n]));
    for (const edge of doc.lineageEdges) {
      const src = nodeMap.get(edge.sourceId);
      const tgt = nodeMap.get(edge.targetId);
      if (!src || !tgt) continue;
      rows.push([
        doc.workbookName,
        src.type,
        src.label,
        edge.relationship,
        tgt.type,
        tgt.label,
      ]);
    }
  }
  return toCsv(headers, rows);
}

/** Consolidated CSV of Tableau Server PostgreSQL usage telemetry records. */
export function postgresTelemetryToCsv(bundle: ConsolidatedReportBundle): string {
  const headers = [
    'Workbook / Flow Name',
    'View Name',
    'Source Type',
    'Project',
    'Owner',
    'Total Views',
    'Views Last 30 Days',
    'Unique Viewers',
    'Last Opened At',
    'Last Published At',
  ];

  const rows = bundle.postgresTelemetry.map((rec) => [
    rec.workbookName,
    rec.viewName ?? '',
    rec.sourceType,
    rec.projectName ?? '',
    rec.ownerName ?? '',
    rec.totalViews,
    rec.viewsLast30Days ?? '',
    rec.uniqueViewers ?? '',
    rec.lastOpenedAt ?? '',
    rec.lastPublishedAt ?? '',
  ]);
  return toCsv(headers, rows);
}

/** Consolidated Markdown documentation report suitable for Git repos, Confluence, or PRs. */
export function bundleToMarkdown(bundle: ConsolidatedReportBundle): string {
  const lines: string[] = [];
  const s = bundle.summary;
  const exec = bundle.executiveSummary;

  lines.push('# Tableau Consolidated Documentation Report');
  lines.push('');
  lines.push(`Author: Ruaidhrí Maxwell | Generated: ${bundle.generatedAt}`);
  lines.push('');
  lines.push('## Offline Executive Round-Up');
  lines.push('');
  for (const bullet of exec.narrativeBullets) {
    lines.push(`- ${bullet}`);
  }
  lines.push('');

  if (exec.tablesRankedByPopularity.length > 0) {
    lines.push('### Tables & Data Sources Ranked by Popularity');
    lines.push('');
    lines.push('| Rank | Table / Source | Connector | Files | Fields | Used In |');
    lines.push('| ---: | --- | --- | ---: | ---: | --- |');
    for (const tbl of exec.tablesRankedByPopularity) {
      lines.push(
        `| ${tbl.rank} | ${tbl.tableName} | ${tbl.connector} | ${tbl.fileCount} | ${tbl.fieldCount} | ${tbl.files.join(', ')} |`
      );
    }
    lines.push('');
  }

  if (exec.filesRankedByUsage.length > 0) {
    lines.push('### Files Ranked by Usage & Complexity');
    lines.push('');
    lines.push('| File | Format | Usage Tier | Total Views | Last Opened | Complexity | Calcs | LODs | Custom SQL |');
    lines.push('| --- | --- | --- | ---: | --- | ---: | ---: | ---: | ---: |');
    for (const f of exec.filesRankedByUsage) {
      lines.push(
        `| ${f.workbookName} | ${f.fileFormat.toUpperCase()} | ${f.usageTier} | ${f.totalViews ?? 'Offline'} | ${formatDateShort(f.lastOpenedAt)} | ${f.complexityScore} | ${f.calcCount} | ${f.lodCount} | ${f.customSqlCount} |`
      );
    }
    lines.push('');
  }

  lines.push('## Portfolio Totals');
  lines.push('');
  lines.push(`| Metric | Count |`);
  lines.push(`| --- | ---: |`);
  lines.push(`| Workbooks / Data Sources / Workflows | ${s.totalFiles} |`);
  lines.push(`| Data Sources | ${s.totalDataSources} |`);
  lines.push(`| Custom SQL Queries | ${s.totalCustomSqls} |`);
  lines.push(`| Raw Fields | ${s.totalRawFields} |`);
  lines.push(`| Calculated Fields | ${s.totalCalculatedFields} |`);
  lines.push(`| Unused Calculated Fields | ${s.unusedCalculatedFields} |`);
  lines.push(`| Parameters | ${s.totalParameters} |`);
  lines.push(`| Worksheets | ${s.totalWorksheets} |`);
  lines.push(`| Dashboards | ${s.totalDashboards} |`);
  lines.push(`| Prep Workflow Steps | ${s.totalWorkflowSteps} |`);
  lines.push('');

  for (const doc of bundle.documents) {
    lines.push(`---`);
    lines.push('');
    lines.push(`## ${doc.workbookName} (\`${doc.fileName}\`)`);
    lines.push('');
    const pgSummary = doc.postgresUsage
      ? ` | Views: ${doc.postgresUsage.totalViews} | Last Opened: ${formatDateShort(doc.postgresUsage.lastOpenedAt)}`
      : '';
    lines.push(
      `Format: \`${doc.fileFormat.toUpperCase()}\` | Version: \`${doc.tableauVersion}\` | Worksheets: ${doc.worksheets.length} | Dashboards: ${doc.dashboards.length} | Workflow Steps: ${doc.workflowSteps.length}${pgSummary}`
    );
    lines.push('');

    if (doc.datasources.length > 0) {
      lines.push('### Data Sources');
      lines.push('');
      lines.push('| Data Source | Connection | Server / File | Database | Extract | Tables |');
      lines.push('| --- | --- | --- | --- | --- | --- |');
      for (const ds of doc.datasources) {
        const c = ds.connections[0];
        lines.push(
          `| ${ds.caption} | ${c?.connectionClass || '-'} | ${c?.server || c?.filename || '-'} | ${c?.dbname || '-'} | ${ds.hasExtract ? 'Yes' : 'No'} | ${ds.tables.join(', ') || '-'} |`
        );
      }
      lines.push('');
    }

    if (doc.workflowSteps.length > 0) {
      lines.push('### Prep Workflow Steps');
      lines.push('');
      lines.push('| Step | Type | Upstream | Downstream | Summary |');
      lines.push('| --- | --- | --- | --- | --- |');
      for (const step of doc.workflowSteps) {
        lines.push(
          `| ${step.name} | ${step.stepType} | ${step.upstreamStepIds.join(', ') || '-'} | ${step.downstreamStepIds.join(', ') || '-'} | ${step.actionSummary} |`
        );
      }
      lines.push('');
    }

    if (doc.customSqls.length > 0) {
      lines.push('### Custom SQL');
      lines.push('');
      for (const sql of doc.customSqls) {
        lines.push(`#### ${sql.datasourceName}: ${sql.name}`);
        if (sql.aiSummary) {
          lines.push(`> ${sql.aiSummary}`);
        }
        lines.push('```sql');
        lines.push(sql.sql);
        lines.push('```');
        lines.push('');
      }
    }

    if (doc.parameters.length > 0) {
      lines.push('### Parameters');
      lines.push('');
      lines.push('| Name | Data Type | Current Value | Domain | Used In |');
      lines.push('| --- | --- | --- | --- | --- |');
      for (const p of doc.parameters) {
        const used = [...p.usedInWorksheets, ...p.usedInDashboards].join(', ') || 'Unused';
        lines.push(
          `| ${p.caption} | ${p.datatype} | ${p.currentValue || '-'} | ${p.domainType} | ${used} |`
        );
      }
      lines.push('');
    }

    if (doc.calculatedFields.length > 0) {
      lines.push('### Calculated Fields');
      lines.push('');
      for (const calc of doc.calculatedFields) {
        lines.push(`#### ${calc.caption} (${calc.datasourceName})`);
        lines.push(
          `- **Type**: ${calc.datatype} · **Role**: ${calc.role} · **Status**: ${calc.isUnused ? 'Unused' : `Used in ${calc.usageCount} worksheet(s)/step(s)`}`
        );
        if (calc.hasLod) lines.push(`- **LOD**: ${calc.lodType}`);
        if (calc.hasTableCalc) lines.push(`- **Table Calculation**: Yes`);
        if (calc.comment) lines.push(`- **Tableau Comment**: ${calc.comment}`);
        if (calc.aiSummary) lines.push(`- **Plain-English Summary**: ${calc.aiSummary}`);
        lines.push('');
        lines.push('```sql');
        lines.push(calc.formulaReadable);
        lines.push('```');
        lines.push('');
      }
    }
  }

  return lines.join('\n');
}

/**
 * Generates a lightweight, zero-dependency, self-contained HTML documentation report
 * with an offline Executive Round-Up, client-side instant search, and print-ready styling.
 */
export function bundleToHtml(bundle: ConsolidatedReportBundle): string {
  const s = bundle.summary;
  const exec = bundle.executiveSummary;

  const bulletsHtml = exec.narrativeBullets
    .map((b) => `<li>${escapeHtml(b)}</li>`)
    .join('');

  const popularTablesHtml = exec.tablesRankedByPopularity
    .map(
      (t) => `
      <tr class="searchable-row">
        <td class="mono">${t.rank}</td>
        <td><strong>${escapeHtml(t.tableName)}</strong></td>
        <td class="mono">${escapeHtml(t.connector)}</td>
        <td class="mono">${t.fileCount}</td>
        <td class="mono">${t.fieldCount}</td>
        <td>${escapeHtml(t.files.join(', '))}</td>
      </tr>`
    )
    .join('');

  const usageComplexityHtml = exec.filesRankedByUsage
    .map(
      (f) => `
      <tr class="searchable-row">
        <td><strong>${escapeHtml(f.workbookName)}</strong><div class="sub">${escapeHtml(f.fileName)}</div></td>
        <td class="mono">${escapeHtml(f.fileFormat.toUpperCase())}</td>
        <td>${escapeHtml(f.usageTier)}</td>
        <td class="mono">${f.totalViews !== null ? f.totalViews : 'Offline'}</td>
        <td class="mono">${escapeHtml(formatDateShort(f.lastOpenedAt))}</td>
        <td class="mono">${f.complexityScore}</td>
        <td>${escapeHtml(f.topComplexCalcs.join(', ') || '-')}</td>
      </tr>`
    )
    .join('');

  const workflowRowsHtml = bundle.documents
    .flatMap((doc) =>
      doc.workflowSteps.map(
        (st) => `
      <tr class="searchable-row">
        <td><strong>${escapeHtml(st.name)}</strong><div class="sub">${escapeHtml(doc.workbookName)}</div></td>
        <td>${escapeHtml(st.stepType)}</td>
        <td>${escapeHtml(st.upstreamStepIds.join(', ') || '-')}</td>
        <td>${escapeHtml(st.downstreamStepIds.join(', ') || '-')}</td>
        <td>${escapeHtml(st.actionSummary)}</td>
      </tr>`
      )
    )
    .join('');

  const calcRowsHtml = bundle.documents
    .flatMap((doc) =>
      doc.calculatedFields.map(
        (c) => `
      <tr class="searchable-row">
        <td><strong>${escapeHtml(c.caption)}</strong><div class="sub">${escapeHtml(doc.workbookName)} · ${escapeHtml(c.datasourceName)}</div></td>
        <td><span class="mono">${escapeHtml(c.datatype)}</span> · ${escapeHtml(c.role)}</td>
        <td><pre class="formula">${escapeHtml(c.formulaReadable)}</pre>${c.aiSummary ? `<div class="summary">${escapeHtml(c.aiSummary)}</div>` : c.comment ? `<div class="summary">${escapeHtml(c.comment)}</div>` : ''}</td>
        <td>${escapeHtml(c.usedInWorksheets.join(', ') || 'Unused')}</td>
      </tr>`
      )
    )
    .join('');

  const paramRowsHtml = bundle.documents
    .flatMap((doc) =>
      doc.parameters.map(
        (p) => `
      <tr class="searchable-row">
        <td><strong>${escapeHtml(p.caption)}</strong><div class="sub">${escapeHtml(doc.workbookName)}</div></td>
        <td><span class="mono">${escapeHtml(p.datatype)}</span> · ${escapeHtml(p.domainType)}</td>
        <td class="mono">${escapeHtml(p.currentValue || '-')}</td>
        <td>${escapeHtml([...p.usedInWorksheets, ...p.usedInDashboards].join(', ') || 'Unused')}</td>
      </tr>`
      )
    )
    .join('');

  const dsRowsHtml = bundle.documents
    .flatMap((doc) =>
      doc.datasources.map((ds) => {
        const c = ds.connections[0];
        return `
      <tr class="searchable-row">
        <td><strong>${escapeHtml(ds.caption)}</strong><div class="sub">${escapeHtml(doc.workbookName)}</div></td>
        <td>${escapeHtml(c?.connectionClass || '-')}</td>
        <td class="mono">${escapeHtml(c?.server || c?.filename || '-')}</td>
        <td class="mono">${escapeHtml(c?.dbname || '-')}</td>
        <td>${escapeHtml(ds.tables.join(', ') || '-')}</td>
      </tr>`;
      })
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Tableau Consolidated Documentation</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; line-height: 1.5; }
    .container { max-width: 1280px; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1px solid #cbd5e1; padding-bottom: 16px; margin-bottom: 24px; }
    h1 { margin: 0; font-size: 24px; }
    .meta { color: #64748b; font-size: 13px; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 24px; }
    .stat { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; }
    .stat-label { font-size: 12px; color: #64748b; }
    .stat-value { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; margin-top: 2px; }
    .briefing { background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 18px 22px; margin-bottom: 24px; }
    .briefing h2 { margin-top: 0; }
    .briefing ul { margin: 8px 0 0; padding-left: 20px; font-size: 13.5px; color: #1e293b; }
    .briefing li { margin-bottom: 6px; }
    .toolbar { margin-bottom: 20px; display: flex; gap: 12px; align-items: center; }
    input[type="search"] { width: 100%; max-width: 440px; padding: 10px 14px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; background: #fff; }
    h2 { font-size: 18px; margin: 28px 0 12px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; font-size: 13px; }
    th { text-align: left; background: #f1f5f9; color: #334155; font-weight: 600; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
    td { padding: 10px 12px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
    .sub { font-size: 12px; color: #64748b; margin-top: 2px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; font-variant-numeric: tabular-nums; }
    .formula { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; white-space: pre-wrap; word-break: break-word; }
    .summary { margin-top: 6px; font-size: 12px; color: #334155; }
    @media print { .toolbar { display: none; } body { background: #fff; padding: 0; } }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1>Tableau Consolidated Documentation</h1>
        <div class="meta">Author: Ruaidhrí Maxwell · Generated ${escapeHtml(bundle.generatedAt)} · ${s.totalFiles} file(s) documented</div>
      </div>
    </header>
    <div class="stats">
      <div class="stat"><div class="stat-label">Files</div><div class="stat-value">${s.totalFiles}</div></div>
      <div class="stat"><div class="stat-label">Data Sources</div><div class="stat-value">${s.totalDataSources}</div></div>
      <div class="stat"><div class="stat-label">Calculated Fields</div><div class="stat-value">${s.totalCalculatedFields}</div></div>
      <div class="stat"><div class="stat-label">Parameters</div><div class="stat-value">${s.totalParameters}</div></div>
      <div class="stat"><div class="stat-label">Custom SQLs</div><div class="stat-value">${s.totalCustomSqls}</div></div>
      <div class="stat"><div class="stat-label">Workflow Steps</div><div class="stat-value">${s.totalWorkflowSteps}</div></div>
    </div>
    <div class="briefing">
      <h2>Offline Executive Round-Up</h2>
      <ul>${bulletsHtml}</ul>
    </div>
    <div class="toolbar">
      <input type="search" id="searchBox" placeholder="Filter tables by field name, formula, data source, or worksheet..." />
    </div>
    <h2>Tables Ranked by Popularity (${exec.tablesRankedByPopularity.length})</h2>
    <table>
      <thead><tr><th>Rank</th><th>Table / Source</th><th>Connector</th><th>Files</th><th>Fields</th><th>Used In</th></tr></thead>
      <tbody>${popularTablesHtml || '<tr><td colspan="6">No physical tables detected.</td></tr>'}</tbody>
    </table>
    <h2>Files Ranked by Usage & Complexity (${exec.filesRankedByUsage.length})</h2>
    <table>
      <thead><tr><th>Workbook / Workflow</th><th>Format</th><th>Usage Tier</th><th>Total Views</th><th>Last Opened</th><th>Complexity Score</th><th>Top Complex Calcs</th></tr></thead>
      <tbody>${usageComplexityHtml || '<tr><td colspan="7">No files loaded.</td></tr>'}</tbody>
    </table>
    ${
      s.totalWorkflowSteps > 0
        ? `<h2>Tableau Prep Workflow Steps (${s.totalWorkflowSteps})</h2>
    <table>
      <thead><tr><th>Step</th><th>Type</th><th>Upstream</th><th>Downstream</th><th>Summary</th></tr></thead>
      <tbody>${workflowRowsHtml}</tbody>
    </table>`
        : ''
    }
    <h2>Data Sources (${s.totalDataSources})</h2>
    <table>
      <thead><tr><th>Data Source</th><th>Connection</th><th>Server / File</th><th>Database</th><th>Tables</th></tr></thead>
      <tbody>${dsRowsHtml || '<tr><td colspan="5">No data sources found.</td></tr>'}</tbody>
    </table>
    <h2>Calculated Fields (${s.totalCalculatedFields})</h2>
    <table>
      <thead><tr><th>Field</th><th>Type & Role</th><th>Formula & Notes</th><th>Worksheets / Steps</th></tr></thead>
      <tbody>${calcRowsHtml || '<tr><td colspan="4">No calculated fields found.</td></tr>'}</tbody>
    </table>
    <h2>Parameters (${s.totalParameters})</h2>
    <table>
      <thead><tr><th>Parameter</th><th>Type & Domain</th><th>Current Value</th><th>Used In</th></tr></thead>
      <tbody>${paramRowsHtml || '<tr><td colspan="4">No parameters found.</td></tr>'}</tbody>
    </table>
  </div>
  <script>
    const input = document.getElementById('searchBox');
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      document.querySelectorAll('.searchable-row').forEach((row) => {
        row.style.display = !q || row.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    });
  </script>
</body>
</html>`;
}
