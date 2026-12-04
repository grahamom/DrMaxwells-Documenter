# Tableau Documenter

**Author:** Ruaidhrí Maxwell  
**Stack:** TypeScript · React 19 · Tailwind CSS · Express · Node.js CLI · ExcelJS · Fast XML Parser · JSZip · Vite PWA

An interactive web workbench, installable desktop PWA, and zero-browser batch CLI that unpacks Tableau workbooks (`.twb`, `.twbx`) and data source files (`.tds`, `.tdsx`) into searchable documentation, upstream/downstream data lineage graphs, consolidated multi-sheet Excel (`.xlsx`) catalogs, CSVs, Markdown, standalone HTML, and print-ready PDFs.

---

## Why I Built This (Going Full Circle)

Early in my career as a **Tableau Analyst**, I spent my days building executive dashboards, writing LOD expressions, and wiring parameters for commercial teams. Moving into **Data Engineering**, I shifted upstream to build Snowflake and warehouse pipelines, model curated marts, and understand how downstream BI metrics were consuming our tables.

Today, running analytics and migration projects, I have come **full circle**: inheriting estates of 20 to 100+ production Tableau workbooks where **zero documentation exists**. Answering simple questions like *"Which workbooks break if we rename this column?"*, *"Why does this dashboard's margin calculation differ from finance's?"*, or *"Which Custom SQL queries are still hitting legacy schemas?"* traditionally meant opening every `.twbx` manually in Tableau Desktop and clicking through dozens of hidden calculations.

**Tableau Documenter** turns that manual archaeology into a fast, repeatable, batchable operation. It lets analysts, data engineers, and project leads drill straight down into every **data source**, **Custom SQL block**, **parameter**, **calculated field**, and **lineage path** across an entire workbook portfolio in seconds.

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

1. **Archive & XML Dissection (`src/shared/tableauParser.ts`)**:
   - Unpacks `.twbx` and `.tdsx` ZIP archives safely in memory (rejecting path-traversal entries and oversized XML payloads) or reads `.twb` / `.tds` XML directly, stripping `DOCTYPE` declarations prior to parsing.
   - Extracts federated `<datasource>` connections, servers, databases, schemas, extracts, physical tables, `<object-graph>` logical tables, and embedded `<relation type="text">` **Custom SQL** blocks.
   - Captures all **Parameters** (datatype, current value, list aliases, range bounds) and **Calculated Fields** (translating internal IDs like `[Calculation_1001]` back into readable field captions, while tagging `FIXED`/`INCLUDE`/`EXCLUDE` LODs and Table Calculations).
2. **Usage & Lineage Graph Engine**:
   - Cross-references `<datasource-dependencies>` and dashboard `<zone>` layouts to trace `Connection / Custom SQL -> Source Field -> Parameter / Calculated Field -> Worksheet -> Dashboard`.
   - Propagates indirect calculation usage so truly orphaned/unused fields and parameters are flagged accurately.
3. **Interactive Web & PWA Dashboard (`src/App.tsx`)**:
   - Drag-and-drop single or multiple Tableau files (or load a CLI-generated `.json` bundle).
   - Live search across names, readable/raw formulas, SQL, comments, and worksheet names, paired with faceted filters, hover-over metadata cards, a slide-over detail drawer, and interactive lineage isolation.
   - Installable as a standalone desktop/mobile app with a custom icon via the in-app **Install App** button (`vite-plugin-pwa`).
4. **Optional Pluggable AI Summaries (`src/server/aiProvider.ts`)**:
   - Core parsing and exports are **100% deterministic and offline ($0)**.
   - When toggled on (`AI Summaries` in the UI or `--ai` in the CLI), only undocumented calculated fields and Custom SQL queries are summarized into plain English, routed server-side through **Anthropic Claude**, **Azure OpenAI**, **GitHub Models**, **Gemini**, or an internal corporate gateway via `.env`.

---

## Local Setup (VS Code)

### Prerequisites
- Node.js `>= 20` (tested on `v22`)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (Optional, Only for AI Summaries)
Copy `.env.example` to `.env` and fill in your preferred provider if you want optional plain-English summaries:
```bash
cp .env.example .env
```

Example for **Anthropic Claude**:
```env
AI_PROVIDER="anthropic"
ANTHROPIC_API_KEY="sk-ant-..."
ANTHROPIC_MODEL="claude-sonnet-4-20250514"
```

Example for **Azure OpenAI**:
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

Scan a single file, multiple paths, or an entire directory of `.twb`, `.twbx`, `.tds`, and `.tdsx` files:

```bash
npm run doc -- ./path/to/workbooks --out ./tableau-docs-output
```

Optional flags:
- `--formats json,xlsx,csv,md,html`: select specific consolidated outputs (default: all)
- `--ai`: enrich undocumented calculated fields and Custom SQL with plain-English summaries

Generated outputs in `./tableau-docs-output`:
- `tableau-documentation.xlsx`: single consolidated multi-sheet Excel workbook (`Summary`, `Calculated Fields`, `Parameters`, `Data Sources & SQL`, `Lineage`)
- `tableau-documentation.json`: consolidated portfolio bundle (re-loadable directly into the web UI)
- `calculated-fields.csv`, `parameters.csv`, `datasources.csv`, `lineage.csv`
- `tableau-documentation.md` & standalone searchable `tableau-documentation.html`

---

## Batch Load Cost & Scaling Table

Core parsing, lineage mapping, and all exports (`.xlsx`, `.csv`, `.md`, `.html`, `.pdf`) run **100% locally at $0**. AI credits apply **only** when `--ai` / **AI Summaries** is enabled (fields that already have Tableau comments are skipped, and items are batched 12 per request).

Estimates assume ~250 input tokens and ~55 output tokens per undocumented item:

| Batch Scale | Approx. Items *(Calcs + SQL)* | Approx. Tokens *(In / Out)* | Fast Tier *(Gemini / GPT-4o-mini / Haiku)* | Standard Tier *(Claude Sonnet / GPT-4o)* |
| --- | ---: | ---: | ---: | ---: |
| **1 Small Workbook** | ~10 items | ~3k / ~600 | **< $0.002** | **~$0.02** |
| **1 Complex Workbook** | ~40 items | ~11k / ~2.2k | **~$0.005 - $0.01** | **~$0.06 - $0.08** |
| **Department Batch (15 files)** | ~350 items | ~95k / ~20k | **~$0.05 - $0.10** | **~$0.55 - $0.75** |
| **Enterprise Portfolio (100 files)** | ~2,500 items | ~650k / ~140k | **~$0.30 - $0.60** | **~$3.80 - $4.50** |

---

## Security Safeguards

- **Server-Side Credential Isolation**: API keys remain exclusively on the Node.js server via `process.env` and are never exposed to client bundles.
- **Safe Archive & XML Parsing**: `.twbx`/`.tdsx` unpacking validates against path-traversal (`..`) entries and enforces a 64 MB uncompressed XML limit; `DOCTYPE` declarations are stripped prior to XML parsing.
- **Output Sanitization**: Standalone HTML exports escape workbook strings against XSS, and CSV exports neutralize leading spreadsheet formula characters (`=`, `+`, `-`, `@`).
