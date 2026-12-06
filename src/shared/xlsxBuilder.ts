/**
 * @file xlsxBuilder.ts
 * @author Ruaidhrí Maxwell
 * @description Builds a single consolidated, multi-sheet Excel (.xlsx) workbook
 * from a ConsolidatedReportBundle using ExcelJS. Places an Offline Executive Summary
 * first (covering table popularity, Postgres usage/last-opened rankings, complexity
 * scoring, and deterministic takeaways), followed by full technical tabs.
 */

import ExcelJS from 'exceljs';
import type { ConsolidatedReportBundle } from './tableauTypes.ts';

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  row.height = 24;
}

function styleSubSectionHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FF0F172A' }, size: 12 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 22;
}

function applyZebraAndWrap(sheet: ExcelJS.Worksheet, wrapCols: number[], startRow = 2) {
  sheet.views = [{ state: 'frozen', ySplit: startRow - 1 }];
  sheet.eachRow((row, rowNum) => {
    if (rowNum < startRow) return;
    if (rowNum % 2 === 1) {
      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
    }
    row.alignment = { vertical: 'top', horizontal: 'left', wrapText: false };
    for (const colIdx of wrapCols) {
      const cell = row.getCell(colIdx);
      cell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
    }
  });
}

function formatDateDisplay(iso: string | null | undefined): string {
  if (!iso) return 'Not available';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

/**
 * Generates a consolidated multi-sheet Excel (.xlsx) workbook buffer across
 * all Tableau files in the bundle, leading with the Executive Summary tab.
 */
export async function buildConsolidatedXlsxBuffer(
  bundle: ConsolidatedReportBundle
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Ruaidhrí Maxwell - Tableau Documenter';
  workbook.created = new Date();

  const exec = bundle.executiveSummary;
  const s = bundle.summary;

  // =========================================================================
  // 1. EXECUTIVE SUMMARY SHEET (First Page for Single or Batch Loads)
  // =========================================================================
  const execSheet = workbook.addWorksheet('Executive Summary');
  execSheet.columns = [
    { key: 'c1', width: 32 },
    { key: 'c2', width: 20 },
    { key: 'c3', width: 18 },
    { key: 'c4', width: 16 },
    { key: 'c5', width: 18 },
    { key: 'c6', width: 22 },
    { key: 'c7', width: 18 },
    { key: 'c8', width: 36 },
  ];

  const titleRow = execSheet.addRow(['Tableau Documentation: Offline Executive Summary']);
  titleRow.font = { bold: true, size: 15, color: { argb: 'FF0F172A' } };
  titleRow.height = 28;

  const metaRow = execSheet.addRow([
    `Author: Ruaidhrí Maxwell | Generated: ${formatDateDisplay(bundle.generatedAt)} | Scope: ${s.totalFiles} file(s) | Mode: 100% Deterministic Offline`,
  ]);
  metaRow.font = { italic: true, size: 10, color: { argb: 'FF475569' } };
  execSheet.addRow([]);

  // Portfolio Metrics Block
  const kpiSec = execSheet.addRow(['1. Portfolio Snapshot']);
  styleSubSectionHeader(kpiSec);
  execSheet.mergeCells(kpiSec.number, 1, kpiSec.number, 8);

  const kpiHeaders = execSheet.addRow([
    'Files Documented',
    'Data Sources',
    'Custom SQL Blocks',
    'Calculated Fields',
    'Unused Calcs',
    'Parameters',
    'Worksheets / Dashboards',
    'Prep Workflow Steps',
  ]);
  styleHeaderRow(kpiHeaders);
  const kpiValues = execSheet.addRow([
    s.totalFiles,
    s.totalDataSources,
    s.totalCustomSqls,
    s.totalCalculatedFields,
    s.unusedCalculatedFields,
    s.totalParameters,
    `${s.totalWorksheets} / ${s.totalDashboards}`,
    s.totalWorkflowSteps,
  ]);
  kpiValues.font = { bold: true, size: 11 };
  execSheet.addRow([]);

  // Deterministic Offline Narrative Round-Up
  const roundUpSec = execSheet.addRow(['2. Offline Executive Round-Up (Zero-AI Summary)']);
  styleSubSectionHeader(roundUpSec);
  execSheet.mergeCells(roundUpSec.number, 1, roundUpSec.number, 8);

  for (const bullet of exec.narrativeBullets) {
    const r = execSheet.addRow([bullet]);
    execSheet.mergeCells(r.number, 1, r.number, 8);
    r.alignment = { wrapText: true, vertical: 'top' };
    r.height = Math.max(22, Math.ceil(bullet.length / 115) * 16);
  }
  execSheet.addRow([]);

  // Section 3: Underlying Tables Ranked by Popularity
  const tableSec = execSheet.addRow(['3. Underlying Tables & Sources Ranked by Popularity']);
  styleSubSectionHeader(tableSec);
  execSheet.mergeCells(tableSec.number, 1, tableSec.number, 8);

  const tableHdr = execSheet.addRow([
    'Rank',
    'Table / Source Name',
    'Connector',
    'Used In Files',
    'Mapped Fields',
    'Files Referencing Table',
  ]);
  styleHeaderRow(tableHdr);

  if (exec.tablesRankedByPopularity.length === 0) {
    execSheet.addRow(['-', 'No physical tables detected (check Data Sources & SQL tab)', '-', 0, 0, '-']);
  } else {
    for (const tbl of exec.tablesRankedByPopularity) {
      const r = execSheet.addRow([
        tbl.rank,
        tbl.tableName,
        tbl.connector,
        tbl.fileCount,
        tbl.fieldCount,
        tbl.files.join(', '),
      ]);
      r.getCell(6).alignment = { wrapText: true, vertical: 'top' };
    }
  }
  execSheet.addRow([]);

  // Section 4: Workbooks & Workflows Ranked by Usage & Complexity
  const rankSec = execSheet.addRow([
    '4. Files Ranked by Usage (Postgres Telemetry) & Calculation Complexity',
  ]);
  styleSubSectionHeader(rankSec);
  execSheet.mergeCells(rankSec.number, 1, rankSec.number, 8);

  const rankHdr = execSheet.addRow([
    'Workbook / Workflow',
    'Format',
    'Usage Tier',
    'Total Views',
    'Last Opened',
    'Complexity Score',
    'Calcs / LOD / Table / SQL',
    'Top Complex Calculations',
  ]);
  styleHeaderRow(rankHdr);

  for (const item of exec.filesRankedByUsage) {
    const breakdown = `${item.calcCount} calcs | ${item.lodCount} LOD | ${item.tableCalcCount} TC | ${item.customSqlCount} SQL`;
    const r = execSheet.addRow([
      item.workbookName,
      item.fileFormat.toUpperCase(),
      item.usageTier,
      item.totalViews !== null ? item.totalViews : 'Offline',
      item.lastOpenedAt ? formatDateDisplay(item.lastOpenedAt) : 'Offline / Never',
      item.complexityScore,
      breakdown,
      item.topComplexCalcs.join(', ') || '-',
    ]);
    r.getCell(8).alignment = { wrapText: true, vertical: 'top' };
  }
  execSheet.addRow([]);

  // Section 5: Single-Use or Dormant Files (when telemetry is loaded)
  if (exec.hasPostgresTelemetry) {
    const dormantSec = execSheet.addRow(['5. Single-Use & Dormant File Watchlist (0 or 1 View)']);
    styleSubSectionHeader(dormantSec);
    execSheet.mergeCells(dormantSec.number, 1, dormantSec.number, 8);

    const dormantHdr = execSheet.addRow([
      'Workbook / File',
      'Project',
      'Owner',
      'Total Views',
      'Last Opened',
      'Complexity Score',
      'Unused Calcs',
      'Recommendation',
    ]);
    styleHeaderRow(dormantHdr);

    if (exec.singleUseOrDormantFiles.length === 0) {
      execSheet.addRow([
        'No single-use or dormant files found among matched workbooks.',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        'Active usage across matched estate.',
      ]);
    } else {
      for (const f of exec.singleUseOrDormantFiles) {
        execSheet.addRow([
          f.workbookName,
          f.projectName || '-',
          f.ownerName || '-',
          f.totalViews ?? 0,
          f.lastOpenedAt ? formatDateDisplay(f.lastOpenedAt) : 'Never',
          f.complexityScore,
          f.unusedCalcCount,
          f.totalViews === 0
            ? 'Zero views recorded: review for archive / decommission'
            : 'Opened once: confirm if ad-hoc or candidate for consolidation',
        ]);
      }
    }
  }

  // =========================================================================
  // 2. FILE INVENTORY SHEET
  // =========================================================================
  const summarySheet = workbook.addWorksheet('File Inventory');
  summarySheet.columns = [
    { header: 'Workbook / File', key: 'workbook', width: 28 },
    { header: 'Format', key: 'format', width: 10 },
    { header: 'Version', key: 'version', width: 16 },
    { header: 'Data Sources', key: 'datasources', width: 14 },
    { header: 'Custom SQLs', key: 'sqls', width: 13 },
    { header: 'Raw Fields', key: 'rawFields', width: 12 },
    { header: 'Calculated Fields', key: 'calcFields', width: 17 },
    { header: 'Unused Calcs', key: 'unusedCalcs', width: 14 },
    { header: 'Parameters', key: 'parameters', width: 12 },
    { header: 'Worksheets', key: 'worksheets', width: 12 },
    { header: 'Dashboards', key: 'dashboards', width: 12 },
    { header: 'Workflow Steps', key: 'workflowSteps', width: 15 },
    { header: 'Complexity Score', key: 'complexity', width: 16 },
    { header: 'Total Views', key: 'totalViews', width: 13 },
    { header: 'Last Opened', key: 'lastOpened', width: 22 },
  ];
  styleHeaderRow(summarySheet.getRow(1));

  const rankByFileName = new Map(exec.filesRankedByComplexity.map((f) => [f.fileName, f]));
  for (const doc of bundle.documents) {
    const rank = rankByFileName.get(doc.fileName);
    summarySheet.addRow({
      workbook: doc.fileName,
      format: doc.fileFormat.toUpperCase(),
      version: doc.tableauVersion,
      datasources: doc.datasources.length,
      sqls: doc.customSqls.length,
      rawFields: doc.rawFields.length,
      calcFields: doc.calculatedFields.length,
      unusedCalcs: doc.calculatedFields.filter((c) => c.isUnused).length,
      parameters: doc.parameters.length,
      worksheets: doc.worksheets.length,
      dashboards: doc.dashboards.length,
      workflowSteps: doc.workflowSteps.length,
      complexity: rank?.complexityScore ?? 0,
      totalViews: doc.postgresUsage ? doc.postgresUsage.totalViews : 'Offline',
      lastOpened: doc.postgresUsage?.lastOpenedAt
        ? formatDateDisplay(doc.postgresUsage.lastOpenedAt)
        : '-',
    });
  }

  const totalRow = summarySheet.addRow({
    workbook: `TOTAL (${s.totalFiles} files)`,
    format: '-',
    version: '-',
    datasources: s.totalDataSources,
    sqls: s.totalCustomSqls,
    rawFields: s.totalRawFields,
    calcFields: s.totalCalculatedFields,
    unusedCalcs: s.unusedCalculatedFields,
    parameters: s.totalParameters,
    worksheets: s.totalWorksheets,
    dashboards: s.totalDashboards,
    workflowSteps: s.totalWorkflowSteps,
    complexity: '-',
    totalViews: '-',
    lastOpened: '-',
  });
  totalRow.font = { bold: true };
  applyZebraAndWrap(summarySheet, []);

  // =========================================================================
  // 3. CALCULATED FIELDS SHEET
  // =========================================================================
  const calcSheet = workbook.addWorksheet('Calculated Fields');
  calcSheet.columns = [
    { header: 'Workbook / File', key: 'workbook', width: 24 },
    { header: 'Data Source', key: 'datasource', width: 24 },
    { header: 'Field Name', key: 'caption', width: 28 },
    { header: 'Internal ID', key: 'internalName', width: 26 },
    { header: 'Data Type', key: 'datatype', width: 12 },
    { header: 'Role', key: 'role', width: 12 },
    { header: 'Aggregation', key: 'aggregation', width: 14 },
    { header: 'Readable Formula', key: 'formulaReadable', width: 52 },
    { header: 'Raw Formula', key: 'formulaRaw', width: 42 },
    { header: 'LOD', key: 'lod', width: 12 },
    { header: 'Table Calc', key: 'tableCalc', width: 12 },
    { header: 'Used In Worksheets / Steps', key: 'worksheets', width: 32 },
    { header: 'Usage Count', key: 'usageCount', width: 13 },
    { header: 'Status', key: 'status', width: 11 },
    { header: 'Comment / AI Summary', key: 'notes', width: 44 },
  ];
  styleHeaderRow(calcSheet.getRow(1));

  for (const doc of bundle.documents) {
    for (const calc of doc.calculatedFields) {
      const notes = [calc.comment, calc.aiSummary].filter(Boolean).join(' | ');
      calcSheet.addRow({
        workbook: doc.workbookName,
        datasource: calc.datasourceName,
        caption: calc.caption,
        internalName: calc.internalName,
        datatype: calc.datatype,
        role: calc.role,
        aggregation: calc.defaultAggregation,
        formulaReadable: calc.formulaReadable,
        formulaRaw: calc.formulaRaw,
        lod: calc.hasLod ? calc.lodType || 'Yes' : 'No',
        tableCalc: calc.hasTableCalc ? 'Yes' : 'No',
        worksheets: calc.usedInWorksheets.join(', '),
        usageCount: calc.usageCount,
        status: calc.isUnused ? 'Unused' : 'Active',
        notes,
      });
    }
  }
  applyZebraAndWrap(calcSheet, [8, 9, 12, 15]);

  // =========================================================================
  // 4. PARAMETERS SHEET
  // =========================================================================
  const paramSheet = workbook.addWorksheet('Parameters');
  paramSheet.columns = [
    { header: 'Workbook / File', key: 'workbook', width: 24 },
    { header: 'Parameter Name', key: 'caption', width: 28 },
    { header: 'Internal Name', key: 'internalName', width: 24 },
    { header: 'Data Type', key: 'datatype', width: 12 },
    { header: 'Current Value', key: 'currentValue', width: 18 },
    { header: 'Domain Type', key: 'domainType', width: 14 },
    { header: 'Allowable Values / Range', key: 'domainDetail', width: 38 },
    { header: 'Display Format', key: 'displayFormat', width: 16 },
    { header: 'Referenced By Calcs', key: 'calcs', width: 28 },
    { header: 'Used In Worksheets', key: 'worksheets', width: 28 },
    { header: 'Used In Dashboards', key: 'dashboards', width: 24 },
    { header: 'Status', key: 'status', width: 11 },
    { header: 'Comment', key: 'comment', width: 32 },
  ];
  styleHeaderRow(paramSheet.getRow(1));

  for (const doc of bundle.documents) {
    for (const p of doc.parameters) {
      let domainDetail = 'Any value';
      if (p.domainType === 'list') {
        domainDetail = p.allowableValues
          .map((m) => (m.alias ? `${m.value} (${m.alias})` : m.value))
          .join(', ');
      } else if (p.domainType === 'range') {
        domainDetail = `Min: ${p.rangeMin || '-'}, Max: ${p.rangeMax || '-'}, Step: ${p.rangeStep || '-'}`;
      }
      paramSheet.addRow({
        workbook: doc.workbookName,
        caption: p.caption,
        internalName: p.internalName,
        datatype: p.datatype,
        currentValue: p.currentValue,
        domainType: p.domainType,
        domainDetail,
        displayFormat: p.displayFormat,
        calcs: p.referencedByCalcs.join(', '),
        worksheets: p.usedInWorksheets.join(', '),
        dashboards: p.usedInDashboards.join(', '),
        status: p.isUnused ? 'Unused' : 'Active',
        comment: p.comment,
      });
    }
  }
  applyZebraAndWrap(paramSheet, [7, 9, 10, 11, 13]);

  // =========================================================================
  // 5. DATA SOURCES & CUSTOM SQL SHEET
  // =========================================================================
  const dsSheet = workbook.addWorksheet('Data Sources & SQL');
  dsSheet.columns = [
    { header: 'Workbook / File', key: 'workbook', width: 24 },
    { header: 'Data Source', key: 'datasource', width: 26 },
    { header: 'Connection Class', key: 'connClass', width: 18 },
    { header: 'Server / File', key: 'server', width: 30 },
    { header: 'Database', key: 'dbname', width: 20 },
    { header: 'Schema', key: 'schema', width: 18 },
    { header: 'Extract', key: 'hasExtract', width: 10 },
    { header: 'Tables', key: 'tables', width: 30 },
    { header: 'Custom SQL Name', key: 'sqlName', width: 22 },
    { header: 'Custom SQL Query', key: 'sqlQuery', width: 56 },
    { header: 'AI SQL Summary', key: 'sqlSummary', width: 40 },
  ];
  styleHeaderRow(dsSheet.getRow(1));

  for (const doc of bundle.documents) {
    for (const ds of doc.datasources) {
      const c = ds.connections[0];
      if (ds.customSqls.length > 0) {
        for (const sql of ds.customSqls) {
          dsSheet.addRow({
            workbook: doc.workbookName,
            datasource: ds.caption,
            connClass: c?.connectionClass ?? '',
            server: c?.server || c?.filename || '',
            dbname: c?.dbname ?? '',
            schema: c?.schema ?? '',
            hasExtract: ds.hasExtract ? 'Yes' : 'No',
            tables: ds.tables.join(', '),
            sqlName: sql.name,
            sqlQuery: sql.sql,
            sqlSummary: sql.aiSummary ?? '',
          });
        }
      } else {
        dsSheet.addRow({
          workbook: doc.workbookName,
          datasource: ds.caption,
          connClass: c?.connectionClass ?? '',
          server: c?.server || c?.filename || '',
          dbname: c?.dbname ?? '',
          schema: c?.schema ?? '',
          hasExtract: ds.hasExtract ? 'Yes' : 'No',
          tables: ds.tables.join(', '),
          sqlName: '',
          sqlQuery: '',
          sqlSummary: '',
        });
      }
    }
  }
  applyZebraAndWrap(dsSheet, [8, 10, 11]);

  // =========================================================================
  // 6. WORKFLOW STEPS SHEET (Tableau Prep .tfl/.tflx when present)
  // =========================================================================
  if (s.totalWorkflowSteps > 0) {
    const wfSheet = workbook.addWorksheet('Workflow Steps');
    wfSheet.columns = [
      { header: 'Workflow File', key: 'workbook', width: 26 },
      { header: 'Step Name', key: 'name', width: 26 },
      { header: 'Step Type', key: 'stepType', width: 16 },
      { header: 'Upstream Steps', key: 'upstream', width: 26 },
      { header: 'Downstream Steps', key: 'downstream', width: 26 },
      { header: 'Fields Modified', key: 'fieldsModified', width: 28 },
      { header: 'Transformation Summary', key: 'summary', width: 48 },
    ];
    styleHeaderRow(wfSheet.getRow(1));

    for (const doc of bundle.documents) {
      for (const step of doc.workflowSteps) {
        wfSheet.addRow({
          workbook: doc.workbookName,
          name: step.name,
          stepType: step.stepType,
          upstream: step.upstreamStepIds.join(', '),
          downstream: step.downstreamStepIds.join(', '),
          fieldsModified: step.fieldsModified.join(', '),
          summary: step.actionSummary,
        });
      }
    }
    applyZebraAndWrap(wfSheet, [4, 5, 6, 7]);
  }

  // =========================================================================
  // 7. LINEAGE EDGES SHEET
  // =========================================================================
  const lineageSheet = workbook.addWorksheet('Lineage');
  lineageSheet.columns = [
    { header: 'Workbook / File', key: 'workbook', width: 24 },
    { header: 'Source Type', key: 'srcType', width: 18 },
    { header: 'Source Name', key: 'srcName', width: 30 },
    { header: 'Relationship', key: 'relationship', width: 18 },
    { header: 'Target Type', key: 'tgtType', width: 18 },
    { header: 'Target Name', key: 'tgtName', width: 30 },
  ];
  styleHeaderRow(lineageSheet.getRow(1));

  for (const doc of bundle.documents) {
    const nodeMap = new Map(doc.lineageNodes.map((n) => [n.id, n]));
    for (const edge of doc.lineageEdges) {
      const src = nodeMap.get(edge.sourceId);
      const tgt = nodeMap.get(edge.targetId);
      if (!src || !tgt) continue;
      lineageSheet.addRow({
        workbook: doc.workbookName,
        srcType: src.type,
        srcName: src.label,
        relationship: edge.relationship,
        tgtType: tgt.type,
        tgtName: tgt.label,
      });
    }
  }
  applyZebraAndWrap(lineageSheet, []);

  // =========================================================================
  // 8. POSTGRES TELEMETRY SHEET (when repository usage records exist)
  // =========================================================================
  if (bundle.postgresTelemetry.length > 0) {
    const pgSheet = workbook.addWorksheet('Postgres Telemetry');
    pgSheet.columns = [
      { header: 'Workbook / Flow Name', key: 'workbookName', width: 30 },
      { header: 'View Name', key: 'viewName', width: 24 },
      { header: 'Type', key: 'sourceType', width: 12 },
      { header: 'Project', key: 'projectName', width: 20 },
      { header: 'Owner', key: 'ownerName', width: 22 },
      { header: 'Total Views', key: 'totalViews', width: 13 },
      { header: 'Views (30d)', key: 'viewsLast30Days', width: 13 },
      { header: 'Unique Viewers', key: 'uniqueViewers', width: 15 },
      { header: 'Last Opened At', key: 'lastOpenedAt', width: 24 },
      { header: 'Last Published At', key: 'lastPublishedAt', width: 24 },
    ];
    styleHeaderRow(pgSheet.getRow(1));

    for (const rec of bundle.postgresTelemetry) {
      pgSheet.addRow({
        workbookName: rec.workbookName,
        viewName: rec.viewName || '-',
        sourceType: rec.sourceType,
        projectName: rec.projectName || '-',
        ownerName: rec.ownerName || '-',
        totalViews: rec.totalViews,
        viewsLast30Days: rec.viewsLast30Days ?? '-',
        uniqueViewers: rec.uniqueViewers ?? '-',
        lastOpenedAt: rec.lastOpenedAt ? formatDateDisplay(rec.lastOpenedAt) : 'Never',
        lastPublishedAt: rec.lastPublishedAt ? formatDateDisplay(rec.lastPublishedAt) : '-',
      });
    }
    applyZebraAndWrap(pgSheet, []);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(arrayBuffer);
}
