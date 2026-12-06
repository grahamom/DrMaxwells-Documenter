# Tableau Documenter: Executive & Engineering One-Pager

**Author:** Ruaidhrí Maxwell

---

## Context: Coming Full Circle

- **Tableau Analyst Roots:** Built commercial dashboards, multi-level LOD expressions, and parameter-driven KPIs, seeing firsthand how quickly workbook logic grows undocumented under delivery pressure.
- **Data Engineering Depth:** Moved upstream into warehouse modeling and ETL/ELT pipelines, where every schema change or migration required tedious manual audits of downstream Tableau workbooks.
- **Leading Analytics Projects Today:** Inheriting estates of undocumented `.twb`/`.twbx` and `.tds`/`.tdsx` files with no central data dictionary. **Tableau Documenter** closes that gap by automating batch workbook extraction so teams can drill straight into **data sources**, **Custom SQL**, **parameters**, **calculated fields**, and **end-to-end lineage** for both BI governance and data engineering impact analysis.

---

## Core Capabilities

| Capability | Details |
| --- | --- |
| **All Tableau Formats & Prep Flows** | Parses `.twb`, `.twbx` (with embedded extracts/CSVs), `.tds`, `.tdsx`, **Tableau Prep workflows** (`.tfl`, `.tflx`), and consolidated `.json` bundles. |
| **Offline Executive Summary (Page 1)** | Zero-AI consultant round-up placed on Sheet 1 of `.xlsx` and Page 1 of reports: tables ranked by popularity, usage tiers, and calculation/SQL complexity rankings. |
| **Postgres Last-Opened Telemetry** | Connects read-only to Tableau Server's `workgroup` DB (`TABLEAU_PG_URL`) or ingests offline CSVs via built-in SQL queries to surface last-opened dates, top files, and 0/1-view files. |
| **Deep Metadata Drill-Down** | Translates internal `[Calculation_*]` IDs into readable captions; detects `FIXED`/`INCLUDE`/`EXCLUDE` LODs, Table Calculations, unused fields, parameter domains, and Custom SQL. |
| **Interactive Lineage Graph** | Left-to-right visual lineage (`Connections & SQL -> Source Fields -> Parameters & Calcs -> Prep Workflow Steps -> Worksheets -> Dashboards`) with path isolation. |
| **Consolidated Exports & CLI** | Web UI, installable desktop PWA, and Node.js CLI (`npm run doc -- ./folder --pg`) emit consolidated `.xlsx`, `.csv`, `.md`, `.html`, `.json`, and `.pdf`. |
| **Pluggable AI Summaries** | Optional plain-English formula/SQL explanations via **Anthropic Claude**, **Azure OpenAI**, **GitHub Models**, or **Gemini** (configured via `.env`). |

---

## Visual Overview

| Overview & Portfolio Inventory | Calculated Fields & Inspector | Interactive Data Lineage |
| :---: | :---: | :---: |
| ![Overview](screenshots/01-overview.jpg) | ![Calculated Fields](screenshots/02-calculated-fields.jpg) | ![Data Lineage](screenshots/03-data-lineage.jpg) |

---

## Setup & Usage

```bash
# 1. Install dependencies
npm install

# 2. Run interactive web workbench + API (http://localhost:3000)
npm run dev

# 3. Batch-document Tableau workbooks, data sources & Prep flows offline ($0)
npm run doc -- ./workbooks --out ./tableau-docs-output

# 4. Include live Tableau Server Postgres usage telemetry (or pass --pg-csv ./usage.csv offline)
npm run doc -- ./workbooks --out ./tableau-docs-output --pg

# 5. Print workgroup SQL queries for air-gapped CSV export
npm run doc -- --print-sql
```

To configure Tableau Server PostgreSQL (`TABLEAU_PG_URL`) or optional AI providers (`anthropic`, `azure_openai`, `github_models`, `openai_compatible`, `gemini`), copy `.env.example` to `.env`.

---

## Batch Load Cost & Scaling Table

Deterministic parsing, Offline Executive Summaries, Postgres telemetry, lineage construction, and all file exports cost **$0**. AI token charges only occur when **AI Summaries** / `--ai` is enabled (skipping already-documented fields and batching 12 items per API call):

| Batch Scale | Approx. Items *(Calcs + SQL)* | Approx. Tokens *(In / Out)* | Fast Tier *(Gemini / GPT-4o-mini / Haiku)* | Standard Tier *(Claude Sonnet / GPT-4o)* |
| --- | ---: | ---: | ---: | ---: |
| **1 Small Workbook** | ~10 items | ~3k / ~600 | **< $0.002** | **~$0.02** |
| **1 Complex Workbook** | ~40 items | ~11k / ~2.2k | **~$0.005 - $0.01** | **~$0.06 - $0.08** |
| **Department Batch (15 files)** | ~350 items | ~95k / ~20k | **~$0.05 - $0.10** | **~$0.55 - $0.75** |
| **Enterprise Portfolio (100 files)** | ~2,500 items | ~650k / ~140k | **~$0.30 - $0.60** | **~$3.80 - $4.50** |
