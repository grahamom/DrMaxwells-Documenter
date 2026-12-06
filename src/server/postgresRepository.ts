/**
 * @file postgresRepository.ts
 * @author Ruaidhrí Maxwell
 * @description Server-side read-only PostgreSQL connector for Tableau Server's
 * workgroup metadata repository. Queries workbook, view, and Prep flow last-opened
 * timestamps and view counts without exposing credentials to the client.
 */

import pg from 'pg';
import {
  TABLEAU_POSTGRES_FLOWS_SQL,
  TABLEAU_POSTGRES_WORKBOOKS_SQL,
} from '../shared/postgresSql.ts';
import type {
  PostgresStatus,
  PostgresUsageRecord,
} from '../shared/tableauTypes.ts';

const { Pool } = pg;

export function getPostgresStatus(): PostgresStatus {
  const url = (process.env.TABLEAU_PG_URL || '').trim();
  if (!url) {
    return { configured: false };
  }
  try {
    const parsed = new URL(url);
    return {
      configured: true,
      hostLabel: `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}/${parsed.pathname.replace(/^\//, '') || 'workgroup'}`,
    };
  } catch {
    return { configured: true, hostLabel: 'Configured via TABLEAU_PG_URL' };
  }
}

/**
 * Connects in read-only mode to Tableau Server's PostgreSQL repository and returns
 * normalized workbook and Prep flow usage telemetry.
 */
export async function fetchTableauPostgresTelemetry(
  workbookNamesFilter?: string[]
): Promise<PostgresUsageRecord[]> {
  const connectionString = (process.env.TABLEAU_PG_URL || '').trim();
  if (!connectionString) {
    throw new Error(
      'TABLEAU_PG_URL is not configured in .env. Set TABLEAU_PG_URL or import a Postgres CSV export for offline analysis.'
    );
  }

  const useSsl = (process.env.TABLEAU_PG_SSL || '').toLowerCase() === 'true';
  const pool = new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 6000,
    query_timeout: 12000,
    max: 2,
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');

    const wbRes = await client.query(TABLEAU_POSTGRES_WORKBOOKS_SQL);
    let flowRows: Array<Record<string, unknown>> = [];
    try {
      const flowRes = await client.query(TABLEAU_POSTGRES_FLOWS_SQL);
      flowRows = flowRes.rows;
    } catch {
      // Older Tableau Server versions may omit the flows / flow_runs tables
      flowRows = [];
    }

    await client.query('COMMIT');

    const normalizeRow = (row: Record<string, unknown>): PostgresUsageRecord => ({
      workbookName: String(row.workbook_name ?? ''),
      viewName: row.view_name ? String(row.view_name) : undefined,
      projectName: row.project_name ? String(row.project_name) : undefined,
      ownerName: row.owner_name ? String(row.owner_name) : undefined,
      totalViews: Number(row.total_views ?? 0),
      viewsLast30Days:
        row.views_last_30_days !== undefined ? Number(row.views_last_30_days) : undefined,
      uniqueViewers:
        row.unique_viewers !== undefined ? Number(row.unique_viewers) : undefined,
      lastOpenedAt: row.last_opened_at
        ? new Date(String(row.last_opened_at)).toISOString()
        : null,
      lastPublishedAt: row.last_published_at
        ? new Date(String(row.last_published_at)).toISOString()
        : undefined,
      sourceType: row.source_type === 'flow' ? 'flow' : 'workbook',
    });

    let combined = [...wbRes.rows.map(normalizeRow), ...flowRows.map(normalizeRow)];

    if (workbookNamesFilter && workbookNamesFilter.length > 0) {
      const filterSet = new Set(workbookNamesFilter.map((n) => n.trim().toLowerCase()));
      const filtered = combined.filter((r) => filterSet.has(r.workbookName.toLowerCase()));
      if (filtered.length > 0) {
        combined = filtered;
      }
    }

    return combined;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const rawMsg = err instanceof Error ? err.message : 'PostgreSQL query failed.';
    // Never echo connection credentials in error output
    const sanitized = rawMsg.replace(/postgres(ql)?:\/\/[^\s]+/gi, '[REDACTED_URL]');
    throw new Error(`Tableau PostgreSQL Repository error: ${sanitized}`);
  } finally {
    client.release();
    await pool.end();
  }
}
