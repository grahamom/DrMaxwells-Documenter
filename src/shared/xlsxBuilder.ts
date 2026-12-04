/**
 * @file xlsxBuilder.ts
 * @author Ruaidhrí Maxwell
 * @description Builds a single consolidated, multi-sheet Excel (.xlsx) workbook
 * from a ConsolidatedReportBundle using ExcelJS. Used by both the CLI and server API.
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

function applyZebraAndWrap(sheet: ExcelJS.Worksheet, wrapCols: number[]) {
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.eachRow((row, rowNum) => {
    if (rowNum === 1) return;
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

/**
 * Generates a consolidated multi-sheet Excel (.xlsx) workbook buffer across
 * all Tableau files in the bundle.
 */
export async function buildConsolidatedXlsxBuffer(
  bundle: ConsolidatedReportBundle
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Ruaidhrí Maxwell - Tableau Documenter';
  workbook.created = new Date();

  // 1. Summary Sheet
  const summarySheet = workbook.addWorksheet('Summary');
  summarySheet.columns = [
    { header: 'Workbook / File', key: 'workbook', width: 28 },
    { header: 'Format', key: 'format', width: 10 },
    { header: 'Tableau Version', key: 'version', width: 16 },
    { header: 'Data Sources', key: 'datasources', width: 14 },
    { header: 'Custom SQLs', key: 'sqls', width: 14 },
    { header: 'Raw Fields', key: 'rawFields', width: 12 },
    { header: 'Calculated Fields', key: 'calcFields', width: 18 },
    { header: 'Unused Calcs', key: 'unusedCalcs', width: 14 },
    { header: 'Parameters', key: 'parameters', width: 12 },
    { header: 'Worksheets', key: 'worksheets', width: 12 },
    { header: 'Dashboards', key: 'dashboards', width: 12 },
  ];
  styleHeaderRow(summarySheet.getRow(1));

  for (const doc of bundle.documents) {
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
    });
  }

  const totalRow = summarySheet.addRow({
    workbook: `TOTAL (${bundle.summary.totalFiles} files)`,
    format: '-',
    version: '-',
    datasources: bundle.summary.totalDataSources,
    sqls: bundle.summary.totalCustomSqls,
    rawFields: bundle.summary.totalRawFields,
    calcFields: bundle.summary.totalCalculatedFields,
    unusedCalcs: bundle.summary.unusedCalculatedFields,
    parameters: bundle.summary.totalParameters,
    worksheets: bundle.summary.totalWorksheets,
    dashboards: bundle.summary.totalDashboards,
  });
  totalRow.font = { bold: true };
  applyZebraAndWrap(summarySheet, []);

  // 2. Calculated Fields Sheet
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
    { header: 'Used In Worksheets', key: 'worksheets', width: 32 },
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

  // 3. Parameters Sheet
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

  // 4. Data Sources & Custom SQL Sheet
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

  // 5. Lineage Edges Sheet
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

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(arrayBuffer);
}
