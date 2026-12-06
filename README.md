# Tableau Documenter

**Author:** Ruaidhrí Maxwell  
**Stack:** TypeScript · React 19 · Tailwind CSS · Express · Node.js CLI · ExcelJS · Fast XML Parser · JSZip · Vite PWA

An interactive web workbench, installable desktop PWA, and zero-browser batch CLI that unpacks Tableau workbooks (`.twb`, `.twbx`), data sources (`.tds`, `.tdsx`), and Tableau Prep workflows (`.tfl`, `.tflx`) into searchable documentation, upstream/downstream data lineage graphs, consolidated multi-sheet Excel (`.xlsx`) catalogs, CSVs, Markdown, standalone HTML, and print-ready PDFs.

When connected to Tableau Server's PostgreSQL Repository (`workgroup` DB) or an offline CSV export from it, Tableau Documenter also pulls **last-opened timestamps**, **total views**, and **unique viewers**, generating a 100% offline **Executive Summary** on Page 1 of every Excel workbook and report.

---

## Why I Built This (Going Full Circle)

Early in my career as a **Tableau Analyst**, I spent my days building executive dashboards, writing LOD expressions, and wiring parameters for commercial teams. Moving into **Data Engineering**, I shifted upstream to build Snowflake and warehouse pipelines, model curated marts, and understand how downstream BI metrics were consuming our tables.

Today, running analytics and migration projects, I have come **full circle**: inheriting estates of 20 to 100+ production Tableau workbooks and Prep flows where **zero documentation exists**. Answering simple questions like *"Which workbooks break if we rename this column?"*, *"When was this dashboard last opened?"*, *"Which tables are most popular across the estate?"*, or *"Which files are used only once or carry the heaviest calculation logic?"* traditionally meant opening every `.twbx` manually and hunting through database logs.

**Tableau Documenter** turns that manual archaeology into a fast, repeatable, batchable operation. It lets analysts, data engineers, and project leads drill straight down into every **data source**, **Custom SQL block**, **parameter**, **calculated field**, **Prep workflow step**, and **lineage path** across an entire portfolio in seconds.

---

## Screenshots

### 1. Portfolio Overview & Multi-File Inventory
![Tableau Documenter Overview](docs/screenshots/01-overview.jpg)

### 2. Calculated Fields Drill-Down & Formula Inspector
![Tableau Documenter Calculated Fields Inspector](docs/screenshots/02-calculated-fields.jpg)

### 3. Interactive Left-to-Right Data Lineage Graph
![Tableau Documenter Data Lineage Graph](docs/screenshots/03-data-lineage.jpg)

---

## How It Works

1. **Archive, XML & Prep Flow Dissection (`src/shared/tableauParser.ts`)**:
   - Unpacks `.twbx`, `.tdsx`, and `.tflx` ZIP archives safely in memory (rejecting path-traversal entries and oversized payloads) or reads `.twb`, `.tds`, and `.tfl` files directly, stripping `DOCTYPE` declarations prior to XML parsing.
   - Extracts federated `<datasource>` connections, servers, databases, schemas, extracts, physical tables, `<object-graph>` logical tables, and embedded `<relation type="text">` **Custom SQL** blocks.
   - Parses **Tableau Prep Workflows** (`.tfl`, `.tflx`) into step-by-step transformations (`Input`, `Clean / Step`, `Join`, `Union`, `Aggregate`, `Pivot`, `Output`), inline calculated columns, and step-to-step lineage.
   - Captures all **Parameters** (datatype, current value, list aliases, range bounds) and **Calculated Fields** (translating internal IDs like `[Calculation_1001]` back into readable field captions, while tagging `FIXED`/`INCLUDE`/`EXCLUDE` LODs and Table Calculations).
2. **Offline Executive Briefing (`Executive Summary` First Page)**:
   - Runs 100% locally with **zero AI API calls**, ideal for closed-loop or air-gapped consulting engagements.
   - Produces plain-English narrative bullets and ranked tables in Excel (`Executive Summary` as Sheet 1), Markdown, HTML, PDF, and the web Overview:
     - **Underlying Tables Ranked by Popularity** across single or batch files.
     - **Usage & Last-Opened Rankings** (most-used files, single-view files, and dormant 0-view decommissioning candidates when Postgres telemetry is supplied).
     - **Calculation & SQL Complexity Rankings** highlighting LODs, Table Calculations, Custom SQL blocks, and unused logic.
3. **Tableau Server PostgreSQL Repository Telemetry (`src/server/postgresRepository.ts`, `src/shared/postgresSql.ts`)**:
   - Queries Tableau Server's read-only `workgroup` database (`workbooks`, `views`, `_views_stats`, `historical_events`, `flows`, `flow_runs`) to retrieve exact **last-opened timestamps**, **total views**, **30-day views**, and **unique viewers**.
   - Includes ready-to-copy SQL queries in both the UI and CLI (`--print-sql`) so air-gapped teams can export a CSV from pgAdmin/DBeaver and drop it directly into the workbench.
4. **Usage & Lineage Graph Engine**:
   - Cross-references `<datasource-dependencies>`, Prep flow step transitions, and dashboard `<zone>` layouts to trace `Connection / Custom SQL -> Source Field -> Parameter / Calculated Field -> Workflow Steps -> Worksheet -> Dashboard`.
5. **Optional Pluggable AI Summaries (`src/server/aiProvider.ts`)**:
   - Core parsing, Executive Summaries, and exports are **100% deterministic and offline ($0)**.
   - When toggled on (`AI Summaries` in the UI or `--ai` in the CLI), only undocumented calculated fields and Custom SQL queries are summarized into plain English, routed server-side through **Anthropic Claude**, **Azure OpenAI**, **GitHub Models**, **Gemini**, or an internal corporate gateway via `.env`.

---

## Local Setup (VS Code)

### Prerequisites
- Node.js `>= 20` (tested on `v22`)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (Optional)
Copy `.env.example` to `.env` to enable optional Tableau Server PostgreSQL queries or AI summaries:
```bash
cp .env.example .env
```

Example for **Tableau Server PostgreSQL Repository (read-only)**:
```env
TABLEAU_PG_URL="postgresql://readonly:your_password@tableau-server:8060/workgroup"
TABLEAU_PG_SSL="false"
```

Example for **Anthropic Claude** or **Azure OpenAI**:
```env
AI_PROVIDER="anthropic"
ANTHROPIC_API_KEY="sk-ant-..."
ANTHROPIC_MODEL="claude-sonnet-4-20250514"
```

```env
AI_PROVIDER="azure_openai"
AZURE_OPENAI_ENDPOINT="https://your-resource.openai.azure.com"
AZURE_OPENAI_API_KEY="..."
AZURE_OPENAI_DEPLOYMENT="gpt-4o-mini"
```

### 3. Run the Web App + API Server
```bash
npm run dev
```
Open `http://localhost:3000` in Chrome or Edge. Click **Install App** (or the browser install icon) to pin it as a standalone desktop app with its own icon.

---

## Batch CLI Usage (Zero Browser Dependency)

Scan a single file, multiple paths, or an entire directory of `.twb`, `.twbx`, `.tds`, `.tdsx`, `.tfl`, and `.tflx` files:

```bash
npm run doc -- ./path/to/workbooks --out ./tableau-docs-output
```

Optional flags:
- `--pg`: fetch live workbook & flow last-opened telemetry from `TABLEAU_PG_URL` in `.env`
- `--pg-csv ./usage.csv`: merge an offline Postgres CSV export in air-gapped environments
- `--print-sql`: print the read-only `workgroup` SQL queries for workbooks, views, and flows
- `--formats json,xlsx,csv,md,html`: select specific consolidated outputs (default: all)
- `--ai`: enrich undocumented calculated fields and Custom SQL with plain-English summaries

Generated outputs in `./tableau-docs-output`:
- `tableau-documentation.xlsx`: single consolidated multi-sheet Excel workbook (`Executive Summary` first, followed by `File Inventory`, `Calculated Fields`, `Parameters`, `Data Sources & SQL`, `Workflow Steps`, `Lineage`, and `Postgres Telemetry`)
- `tableau-documentation.json`: consolidated portfolio bundle (re-loadable directly into the web UI)
- `calculated-fields.csv`, `parameters.csv`, `datasources.csv`, `lineage.csv`, `workflow-steps.csv`, `postgres-telemetry.csv`
- `tableau-documentation.md` & standalone searchable `tableau-documentation.html`

---

## Batch Load Cost & Scaling Table

Core parsing, Executive Summaries, Postgres telemetry, lineage mapping, and all exports (`.xlsx`, `.csv`, `.md`, `.html`, `.pdf`) run **100% locally at $0**. AI credits apply **only** when `--ai` / **AI Summaries** is enabled (fields that already have Tableau comments are skipped, and items are batched 12 per request).

Estimates assume ~250 input tokens and ~55 output tokens per undocumented item:

| Batch Scale | Approx. Items *(Calcs + SQL)* | Approx. Tokens *(In / Out)* | Fast Tier *(Gemini / GPT-4o-mini / Haiku)* | Standard Tier *(Claude Sonnet / GPT-4o)* |
| --- | ---: | ---: | ---: | ---: |
| **1 Small Workbook** | ~10 items | ~3k / ~600 | **< $0.002** | **~$0.02** |
| **1 Complex Workbook** | ~40 items | ~11k / ~2.2k | **~$0.005 - $0.01** | **~$0.06 - $0.08** |
| **Department Batch (15 files)** | ~350 items | ~95k / ~20k | **~$0.05 - $0.10** | **~$0.55 - $0.75** |
| **Enterprise Portfolio (100 files)** | ~2,500 items | ~650k / ~140k | **~$0.30 - $0.60** | **~$3.80 - $4.50** |

---

## Security Safeguards

- **Server-Side Credential Isolation**: API keys and `TABLEAU_PG_URL` database credentials remain exclusively on the Node.js server via `process.env`, are never sent to browser clients, and connection URLs are redacted from any error logs.
- **Read-Only Postgres Transactions**: Live Tableau Server repository queries execute strictly inside `BEGIN READ ONLY` transactions with bounded connection/query timeouts.
- **Safe Archive & XML Parsing**: `.twbx`/`.tdsx`/`.tflx` unpacking validates against path-traversal (`..`) entries and enforces a 64 MB uncompressed limit; `DOCTYPE` declarations are stripped prior to XML parsing.
- **Output Sanitization**: Standalone HTML exports escape workbook strings against XSS, and CSV exports neutralize leading spreadsheet formula characters (`=`, `+`, `-`, `@`).

---

## Further Reading & Author

- [Executive One-Pager & Architecture Brief](docs/ONE_PAGER.md)

**Authored & Maintained by Ruaidhrí Maxwell**

