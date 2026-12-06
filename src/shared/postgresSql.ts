/**
 * @file postgresSql.ts
 * @author Ruaidhrí Maxwell
 * @description Read-only SQL queries for Tableau Server's PostgreSQL Repository (workgroup DB)
 * and a zero-dependency CSV parser so air-gapped / offline teams can export query results
 * and load last-opened telemetry directly alongside workbook files.
 */

import type { PostgresUsageRecord } from './tableauTypes.ts';

/**
 * Queries Tableau Server workbooks with total opens, 30-day opens, unique viewers,
 * and the exact last-opened timestamp from _views_stats + historical_events.
 */
export const TABLEAU_POSTGRES_WORKBOOKS_SQL = `-- Tableau Server PostgreSQL Repository (workgroup DB)
-- Run as the read-only 'readonly' user (default port 8060)
SELECT
  w.name                                           AS workbook_name,
  p.name                                           AS project_name,
  su.friendly_name                                 AS owner_name,
  COALESCE(SUM(vs.nviews), 0)                      AS total_views,
  COUNT(DISTINCT he.hist_actor_user_id)            AS unique_viewers,
  COUNT(he.id) FILTER (
    WHERE he.created_at >= NOW() - INTERVAL '30 days'
  )                                                AS views_last_30_days,
  COALESCE(MAX(he.created_at), MAX(vs.time))       AS last_opened_at,
  w.updated_at                                     AS last_published_at,
  'workbook'                                       AS source_type
FROM workbooks w
LEFT JOIN projects p
  ON p.id = w.project_id
LEFT JOIN users u
  ON u.id = w.owner_id
LEFT JOIN system_users su
  ON su.id = u.system_user_id
LEFT JOIN views v
  ON v.workbook_id = w.id
LEFT JOIN _views_stats vs
  ON vs.views_id = v.id
LEFT JOIN historical_events he
  ON he.hist_workbook_id = w.id
  AND he.historical_event_type_id IN (
    SELECT type_id FROM historical_event_types WHERE name = 'Access View'
  )
GROUP BY w.id, w.name, p.name, su.friendly_name, w.updated_at
ORDER BY total_views DESC, last_opened_at DESC NULLS LAST;`;

/**
 * Granular view/dashboard-level last-opened SQL query for Tableau Server workgroup DB.
 */
export const TABLEAU_POSTGRES_VIEWS_SQL = `-- Granular Dashboard / View Last-Opened Telemetry (workgroup DB)
SELECT
  w.name                                           AS workbook_name,
  v.name                                           AS view_name,
  p.name                                           AS project_name,
  COALESCE(SUM(vs.nviews), 0)                      AS total_views,
  MAX(vs.time)                                     AS last_opened_at,
  'view'                                           AS source_type
FROM views v
JOIN workbooks w
  ON w.id = v.workbook_id
LEFT JOIN projects p
  ON p.id = w.project_id
LEFT JOIN _views_stats vs
  ON vs.views_id = v.id
GROUP BY w.name, v.name, p.name
ORDER BY total_views DESC, last_opened_at DESC NULLS LAST;`;

/**
 * Tableau Prep Flow execution history query (workgroup DB).
 */
export const TABLEAU_POSTGRES_FLOWS_SQL = `-- Tableau Prep Workflow Last-Run Telemetry (workgroup DB)
SELECT
  f.name                                           AS workbook_name,
  p.name                                           AS project_name,
  su.friendly_name                                 AS owner_name,
  COUNT(fr.id)                                     AS total_views,
  MAX(fr.completed_at)                             AS last_opened_at,
  f.updated_at                                     AS last_published_at,
  'flow'                                           AS source_type
FROM flows f
LEFT JOIN projects p
  ON p.id = f.project_id
LEFT JOIN users u
  ON u.id = f.owner_id
LEFT JOIN system_users su
  ON su.id = u.system_user_id
LEFT JOIN flow_runs fr
  ON fr.flow_id = f.id
GROUP BY f.id, f.name, p.name, su.friendly_name, f.updated_at
ORDER BY last_opened_at DESC NULLS LAST;`;

/** Parses RFC-4180 CSV text into rows of string cells. */
function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

/**
 * Parses an exported CSV (from Tableau Server PostgreSQL Repository or custom audit query)
 * into normalized `PostgresUsageRecord[]`. Supports flexible column header aliases.
 */
export function parsePostgresTelemetryCsv(csvText: string): PostgresUsageRecord[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, '_'));
  const findCol = (...candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const idxWorkbook = findCol('workbook_name', 'workbook', 'flow_name', 'name');
  if (idxWorkbook === -1) {
    throw new Error(
      'CSV does not contain a workbook_name (or workbook / name) column.'
    );
  }

  const idxView = findCol('view_name', 'view', 'dashboard');
  const idxProject = findCol('project_name', 'project');
  const idxOwner = findCol('owner_name', 'owner', 'friendly_name');
  const idxTotalViews = findCol('total_views', 'nviews', 'views', 'opens', 'run_count');
  const idxViews30 = findCol('views_last_30_days', 'views_30d', 'recent_views');
  const idxUnique = findCol('unique_viewers', 'viewers');
  const idxLastOpened = findCol('last_opened_at', 'last_viewed_at', 'last_accessed', 'completed_at', 'time');
  const idxPublished = findCol('last_published_at', 'updated_at', 'published_at');
  const idxType = findCol('source_type', 'type');

  const records: PostgresUsageRecord[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const wb = (row[idxWorkbook] ?? '').trim();
    if (!wb) continue;

    const rawViews = idxTotalViews >= 0 ? Number(row[idxTotalViews] || 0) : 0;
    const rawViews30 = idxViews30 >= 0 ? Number(row[idxViews30] || 0) : undefined;
    const rawUnique = idxUnique >= 0 ? Number(row[idxUnique] || 0) : undefined;
    const rawLast = idxLastOpened >= 0 ? (row[idxLastOpened] ?? '').trim() : '';
    const rawPub = idxPublished >= 0 ? (row[idxPublished] ?? '').trim() : '';
    const rawType = idxType >= 0 ? (row[idxType] ?? '').toLowerCase() : 'workbook';

    records.push({
      workbookName: wb,
      viewName: idxView >= 0 ? row[idxView] || undefined : undefined,
      projectName: idxProject >= 0 ? row[idxProject] || undefined : undefined,
      ownerName: idxOwner >= 0 ? row[idxOwner] || undefined : undefined,
      totalViews: Number.isFinite(rawViews) ? rawViews : 0,
      viewsLast30Days:
        rawViews30 !== undefined && Number.isFinite(rawViews30) ? rawViews30 : undefined,
      uniqueViewers:
        rawUnique !== undefined && Number.isFinite(rawUnique) ? rawUnique : undefined,
      lastOpenedAt: rawLast && rawLast.toLowerCase() !== 'null' ? rawLast : null,
      lastPublishedAt: rawPub && rawPub.toLowerCase() !== 'null' ? rawPub : undefined,
      sourceType:
        rawType === 'view' ? 'view' : rawType === 'flow' ? 'flow' : 'workbook',
    });
  }

  return records;
}
