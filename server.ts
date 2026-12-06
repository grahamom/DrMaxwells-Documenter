/**
 * @file server.ts
 * @author Ruaidhrí Maxwell
 * @description Full-stack Express server hosting API endpoints for pluggable AI formula
 * summarization and consolidated XLSX generation, alongside the Vite dev middleware
 * or compiled production frontend on port 3000.
 */

import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { explainTableauItems, getAiProviderStatus } from './src/server/aiProvider.ts';
import {
  fetchTableauPostgresTelemetry,
  getPostgresStatus,
} from './src/server/postgresRepository.ts';
import {
  TABLEAU_POSTGRES_FLOWS_SQL,
  TABLEAU_POSTGRES_VIEWS_SQL,
  TABLEAU_POSTGRES_WORKBOOKS_SQL,
} from './src/shared/postgresSql.ts';
import { buildConsolidatedXlsxBuffer } from './src/shared/xlsxBuilder.ts';
import type {
  AiExplanationRequestItem,
  ConsolidatedReportBundle,
} from './src/shared/tableauTypes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '25mb' }));

  // Health & active AI provider status (never leaks API secrets)
  app.get('/api/ai/status', (_req, res) => {
    res.json(getAiProviderStatus());
  });

  // Read-only Tableau Server PostgreSQL Repository status (never leaks credentials)
  app.get('/api/postgres/status', (_req, res) => {
    res.json(getPostgresStatus());
  });

  // Ready-to-run workgroup SQL queries for consultants in air-gapped environments
  app.get('/api/postgres/sql', (_req, res) => {
    res.json({
      workbooksSql: TABLEAU_POSTGRES_WORKBOOKS_SQL,
      viewsSql: TABLEAU_POSTGRES_VIEWS_SQL,
      flowsSql: TABLEAU_POSTGRES_FLOWS_SQL,
    });
  });

  // Fetch read-only workbook & Prep flow last-opened telemetry from TABLEAU_PG_URL
  app.post('/api/postgres/fetch', async (req, res) => {
    try {
      const body = req.body as { workbookNames?: unknown } | undefined;
      let workbookNamesFilter: string[] | undefined;
      if (body && Array.isArray(body.workbookNames)) {
        workbookNamesFilter = body.workbookNames
          .filter((item): item is string => typeof item === 'string')
          .map((s) => s.trim().slice(0, 200))
          .filter(Boolean)
          .slice(0, 500);
      }
      const records = await fetchTableauPostgresTelemetry(workbookNamesFilter);
      res.json({ records });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to query Tableau PostgreSQL repository.';
      res.status(502).json({ error: message });
    }
  });

  // Downloadable test .twbx fixture containing embedded CSV data, Custom SQL, tables, and graphs
  app.get('/api/test-fixture', (_req, res) => {
    const fixturePath = path.resolve(__dirname, 'test-data/Executive_Sales_Analytics.twbx');
    if (!fs.existsSync(fixturePath)) {
      res.status(404).json({ error: 'Test .twbx fixture not found on disk.' });
      return;
    }
    res.download(fixturePath, 'Executive_Sales_Analytics.twbx');
  });

  // Server-side AI explanation endpoint (Gemini in preview, Claude/Azure/GitHub Models via .env)
  app.post('/api/ai/explain', async (req, res) => {
    try {
      const body = req.body as { items?: unknown };
      if (!body || !Array.isArray(body.items)) {
        res.status(400).json({ error: 'Request body must include an "items" array.' });
        return;
      }

      if (body.items.length > 60) {
        res.status(400).json({ error: 'Maximum of 60 items per AI explanation request.' });
        return;
      }

      const sanitizedItems: AiExplanationRequestItem[] = [];
      for (const raw of body.items) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const id = typeof item.id === 'string' ? item.id.slice(0, 120) : '';
        const kind = item.kind === 'custom_sql' ? 'custom_sql' : 'calculated_field';
        const name = typeof item.name === 'string' ? item.name.slice(0, 200) : '';
        const datasourceName =
          typeof item.datasourceName === 'string' ? item.datasourceName.slice(0, 200) : '';
        const code = typeof item.code === 'string' ? item.code.slice(0, 4000) : '';
        const datatype = typeof item.datatype === 'string' ? item.datatype.slice(0, 40) : '';
        if (id && name && code) {
          sanitizedItems.push({ id, kind, name, datasourceName, code, datatype });
        }
      }

      if (sanitizedItems.length === 0) {
        res.json({ explanations: [] });
        return;
      }

      const explanations = await explainTableauItems(sanitizedItems);
      res.json({ explanations });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI explanation request failed.';
      res.status(502).json({ error: message });
    }
  });

  // Consolidated multi-sheet XLSX download endpoint
  app.post('/api/export/xlsx', async (req, res) => {
    try {
      const bundle = req.body as ConsolidatedReportBundle | undefined;
      if (!bundle || !Array.isArray(bundle.documents)) {
        res.status(400).json({ error: 'Invalid consolidated report bundle payload.' });
        return;
      }

      const buffer = await buildConsolidatedXlsxBuffer(bundle);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="tableau-consolidated-documentation.xlsx"'
      );
      res.send(Buffer.from(buffer));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to build XLSX export.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const disableHmr =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(process.env.K_SERVICE) ||
      Boolean(process.env.APP_URL && !process.env.APP_URL.includes('localhost'));

    if (disableHmr) {
      process.env.DISABLE_HMR = 'true';
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer, port: PORT },
        ws: disableHmr ? false : undefined,
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
export class ErrorOverlay extends (globalThis.HTMLElement || class {}) {}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Tableau Documenter server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
