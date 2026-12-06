/**
 * @file documenter.ts
 * @author Ruaidhrí Maxwell
 * @description Zero-browser Node.js batch CLI for Tableau Documenter.
 * Scans single or multiple .twb, .twbx, .tds, .tdsx, .tfl, and .tflx files (or directories),
 * optionally enriches with Tableau Server PostgreSQL usage telemetry (live via TABLEAU_PG_URL
 * or offline via --pg-csv), and emits consolidated JSON, XLSX, CSV, Markdown, and HTML outputs.
 *
 * Usage:
 *   npm run doc -- <file-or-dir> [more-paths...] --out ./tableau-docs-output [--formats json,xlsx,csv,md,html] [--pg] [--pg-csv ./usage.csv] [--ai]
 */

import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseTableauFile, buildConsolidatedBundle } from '../src/shared/tableauParser.ts';
import {
  bundleToHtml,
  bundleToMarkdown,
  calculatedFieldsToCsv,
  dataSourcesToCsv,
  lineageToCsv,
  parametersToCsv,
  postgresTelemetryToCsv,
  workflowStepsToCsv,
} from '../src/shared/exportGenerators.ts';
import { buildConsolidatedXlsxBuffer } from '../src/shared/xlsxBuilder.ts';
import { explainTableauItems, getAiProviderStatus } from '../src/server/aiProvider.ts';
import { fetchTableauPostgresTelemetry } from '../src/server/postgresRepository.ts';
import {
  parsePostgresTelemetryCsv,
  TABLEAU_POSTGRES_FLOWS_SQL,
  TABLEAU_POSTGRES_VIEWS_SQL,
  TABLEAU_POSTGRES_WORKBOOKS_SQL,
} from '../src/shared/postgresSql.ts';
import type {
  AiExplanationRequestItem,
  PostgresUsageRecord,
  TableauDocument,
} from '../src/shared/tableauTypes.ts';

const SUPPORTED_EXTENSIONS = new Set(['.twb', '.twbx', '.tds', '.tdsx', '.tfl', '.tflx']);

interface CliArgs {
  inputs: string[];
  outDir: string;
  formats: Set<string>;
  useAi: boolean;
  usePg: boolean;
  pgCsvPath: string;
  printSql: boolean;
  showHelp: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const inputs: string[] = [];
  let outDir = './tableau-docs-output';
  let formatsRaw = 'json,xlsx,csv,md,html';
  let useAi = false;
  let usePg = false;
  let pgCsvPath = '';
  let printSql = false;
  let showHelp = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      showHelp = true;
    } else if (arg === '--ai') {
      useAi = true;
    } else if (arg === '--pg') {
      usePg = true;
    } else if (arg === '--print-sql') {
      printSql = true;
    } else if (arg === '--pg-csv') {
      pgCsvPath = argv[i + 1] ?? '';
      i += 1;
    } else if (arg.startsWith('--pg-csv=')) {
      pgCsvPath = arg.slice('--pg-csv='.length);
    } else if (arg === '--out' || arg === '-o') {
      outDir = argv[i + 1] ?? outDir;
      i += 1;
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length);
    } else if (arg === '--formats' || arg === '-f') {
      formatsRaw = argv[i + 1] ?? formatsRaw;
      i += 1;
    } else if (arg.startsWith('--formats=')) {
      formatsRaw = arg.slice('--formats='.length);
    } else if (!arg.startsWith('-')) {
      inputs.push(arg);
    }
  }

  const formats = new Set(
    formatsRaw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  return { inputs, outDir, formats, useAi, usePg, pgCsvPath, printSql, showHelp };
}

async function collectTableauFiles(targetPath: string, collected: string[]): Promise<void> {
  const resolved = path.resolve(targetPath);
  const stat = await fs.stat(resolved);
  if (stat.isFile()) {
    const ext = path.extname(resolved).toLowerCase();
    if (SUPPORTED_EXTENSIONS.has(ext)) {
      collected.push(resolved);
    }
    return;
  }

  if (stat.isDirectory()) {
    const entries = await fs.readdir(resolved, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      await collectTableauFiles(path.join(resolved, entry.name), collected);
    }
  }
}

function printUsage() {
  console.log(`
Tableau Documenter CLI (by Ruaidhrí Maxwell)

Usage:
  npm run doc -- <path1> [path2...] [options]

Supported Files:
  .twb, .twbx (Workbooks), .tds, .tdsx (Data Sources), .tfl, .tflx (Prep Workflows)

Options:
  -o, --out <dir>         Output directory (default: ./tableau-docs-output)
  -f, --formats <list>    Comma-separated formats: json,xlsx,csv,md,html (default: all)
  --pg                    Query Tableau Server PostgreSQL Repository (TABLEAU_PG_URL in .env)
  --pg-csv <file>         Load offline Postgres usage CSV export alongside Tableau files
  --print-sql             Print Tableau Server workgroup SQL queries and exit
  --ai                    Generate plain-English summaries for undocumented formulas & SQL
  -h, --help              Show this help message
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.printSql) {
    console.log('=== 1. WORKBOOKS LAST OPENED & USAGE ===\n');
    console.log(TABLEAU_POSTGRES_WORKBOOKS_SQL);
    console.log('\n=== 2. GRANULAR VIEWS / DASHBOARDS LAST OPENED ===\n');
    console.log(TABLEAU_POSTGRES_VIEWS_SQL);
    console.log('\n=== 3. TABLEAU PREP FLOW RUNS ===\n');
    console.log(TABLEAU_POSTGRES_FLOWS_SQL);
    process.exit(0);
  }

  if (args.showHelp || args.inputs.length === 0) {
    printUsage();
    process.exit(args.showHelp ? 0 : 1);
  }

  const filePaths: string[] = [];
  for (const input of args.inputs) {
    try {
      await collectTableauFiles(input, filePaths);
    } catch (err) {
      console.error(`Skipping "${input}": ${(err as Error).message}`);
    }
  }

  const uniqueFiles = Array.from(new Set(filePaths)).sort();
  if (uniqueFiles.length === 0) {
    console.error(
      'No .twb, .twbx, .tds, .tdsx, .tfl, or .tflx files found in the specified paths.'
    );
    process.exit(1);
  }

  console.log(`Found ${uniqueFiles.length} Tableau file(s). Parsing...`);
  const docs: TableauDocument[] = [];

  for (const filePath of uniqueFiles) {
    const fileName = path.basename(filePath);
    const buffer = await fs.readFile(filePath);
    try {
      const parsed = await parseTableauFile(fileName, new Uint8Array(buffer));
      docs.push(parsed);
      const extraInfo =
        parsed.workflowSteps.length > 0
          ? `${parsed.workflowSteps.length} prep steps`
          : `${parsed.parameters.length} params`;
      console.log(
        `  ✓ ${fileName} (${parsed.calculatedFields.length} calcs, ${extraInfo}, ${parsed.datasources.length} data sources)`
      );
    } catch (err) {
      console.error(`  ✗ Failed to parse ${fileName}: ${(err as Error).message}`);
    }
  }

  if (docs.length === 0) {
    console.error('All files failed to parse. No output generated.');
    process.exit(1);
  }

  let postgresTelemetry: PostgresUsageRecord[] = [];
  if (args.pgCsvPath) {
    try {
      const csvRaw = await fs.readFile(path.resolve(args.pgCsvPath), 'utf-8');
      postgresTelemetry = parsePostgresTelemetryCsv(csvRaw);
      console.log(`Loaded ${postgresTelemetry.length} Postgres telemetry row(s) from CSV.`);
    } catch (err) {
      console.warn(`Postgres CSV skipped: ${(err as Error).message}`);
    }
  } else if (args.usePg) {
    try {
      postgresTelemetry = await fetchTableauPostgresTelemetry();
      console.log(
        `Fetched ${postgresTelemetry.length} live record(s) from Tableau PostgreSQL Repository.`
      );
    } catch (err) {
      console.warn(`Live Postgres fetch failed: ${(err as Error).message}`);
    }
  }

  if (args.useAi) {
    const status = getAiProviderStatus();
    if (!status.available) {
      console.warn(
        `AI enrichment skipped: ${status.providerLabel} credentials are not configured in .env.`
      );
    } else {
      const itemsToExplain: AiExplanationRequestItem[] = [];
      for (const doc of docs) {
        for (const calc of doc.calculatedFields) {
          if (!calc.comment && calc.formulaReadable) {
            itemsToExplain.push({
              id: calc.id,
              kind: 'calculated_field',
              name: calc.caption,
              datasourceName: calc.datasourceName,
              code: calc.formulaReadable,
              datatype: calc.datatype,
            });
          }
        }
        for (const sql of doc.customSqls) {
          itemsToExplain.push({
            id: sql.id,
            kind: 'custom_sql',
            name: sql.name,
            datasourceName: sql.datasourceName,
            code: sql.sql,
          });
        }
      }

      if (itemsToExplain.length > 0) {
        console.log(
          `Generating plain-English explanations for ${itemsToExplain.length} item(s) via ${status.providerLabel} (${status.model})...`
        );
        const results = await explainTableauItems(itemsToExplain);
        const map = new Map(results.map((r) => [r.id, r.summary]));
        for (const doc of docs) {
          for (const calc of doc.calculatedFields) {
            const s = map.get(calc.id);
            if (s) calc.aiSummary = s;
          }
          for (const sql of doc.customSqls) {
            const s = map.get(sql.id);
            if (s) sql.aiSummary = s;
          }
        }
      }
    }
  }

  const bundle = buildConsolidatedBundle(docs, 'Tableau Documenter CLI', postgresTelemetry);
  const outRoot = path.resolve(args.outDir);
  await fs.mkdir(outRoot, { recursive: true });

  if (args.formats.has('json')) {
    const jsonPath = path.join(outRoot, 'tableau-documentation.json');
    await fs.writeFile(jsonPath, JSON.stringify(bundle, null, 2), 'utf-8');
    console.log(`Written: ${jsonPath}`);
  }

  if (args.formats.has('xlsx')) {
    const xlsxPath = path.join(outRoot, 'tableau-documentation.xlsx');
    const buffer = await buildConsolidatedXlsxBuffer(bundle);
    await fs.writeFile(xlsxPath, Buffer.from(buffer));
    console.log(`Written: ${xlsxPath}`);
  }

  if (args.formats.has('csv')) {
    await fs.writeFile(
      path.join(outRoot, 'calculated-fields.csv'),
      calculatedFieldsToCsv(bundle),
      'utf-8'
    );
    await fs.writeFile(
      path.join(outRoot, 'parameters.csv'),
      parametersToCsv(bundle),
      'utf-8'
    );
    await fs.writeFile(
      path.join(outRoot, 'datasources.csv'),
      dataSourcesToCsv(bundle),
      'utf-8'
    );
    await fs.writeFile(
      path.join(outRoot, 'lineage.csv'),
      lineageToCsv(bundle),
      'utf-8'
    );
    if (bundle.summary.totalWorkflowSteps > 0) {
      await fs.writeFile(
        path.join(outRoot, 'workflow-steps.csv'),
        workflowStepsToCsv(bundle),
        'utf-8'
      );
    }
    if (bundle.postgresTelemetry.length > 0) {
      await fs.writeFile(
        path.join(outRoot, 'postgres-telemetry.csv'),
        postgresTelemetryToCsv(bundle),
        'utf-8'
      );
    }
    console.log(`Written: CSV exports in ${outRoot}`);
  }

  if (args.formats.has('md')) {
    const mdPath = path.join(outRoot, 'tableau-documentation.md');
    await fs.writeFile(mdPath, bundleToMarkdown(bundle), 'utf-8');
    console.log(`Written: ${mdPath}`);
  }

  if (args.formats.has('html')) {
    const htmlPath = path.join(outRoot, 'tableau-documentation.html');
    await fs.writeFile(htmlPath, bundleToHtml(bundle), 'utf-8');
    console.log(`Written: ${htmlPath}`);
  }

  console.log('\nOffline Executive Round-Up:');
  for (const bullet of bundle.executiveSummary.narrativeBullets) {
    console.log(`  * ${bullet}`);
  }
  console.log('\nBatch documentation complete.');
}

main().catch((err) => {
  console.error('CLI failed:', err);
  process.exit(1);
});
