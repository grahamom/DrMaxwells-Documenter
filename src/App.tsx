/**
 * @file App.tsx
 * @author Ruaidhrí Maxwell
 * @description Main interactive BI documentation workbench for Tableau workbooks
 * (.twb, .twbx), data sources (.tds, .tdsx), and CLI-generated consolidated bundles (.json).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  FolderUp,
  Loader2,
  Printer,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildConsolidatedBundle,
  parseTableauFile,
} from './shared/tableauParser.ts';
import {
  bundleToHtml,
  bundleToMarkdown,
  calculatedFieldsToCsv,
  dataSourcesToCsv,
  lineageToCsv,
  parametersToCsv,
} from './shared/exportGenerators.ts';
import type {
  AiExplanationRequestItem,
  AiExplanationResult,
  AiProviderStatus,
  ConsolidatedReportBundle,
  TableauCalculatedField,
  TableauDataSource,
  TableauDocument,
  TableauParameter,
} from './shared/tableauTypes.ts';
import { LineageGraph } from './components/LineageGraph.tsx';
import { DetailDrawer, type InspectedItem } from './components/DetailDrawer.tsx';
import { PrintReport } from './components/PrintReport.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton.tsx';

type ActiveTab = 'overview' | 'calculated' | 'parameters' | 'datasources' | 'lineage';

interface HoverPreviewState {
  title: string;
  subtitle: string;
  codeLabel?: string;
  code?: string;
  metaRows: Array<{ label: string; value: string }>;
  x: number;
  y: number;
}

function downloadBlob(content: BlobPart, fileName: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [documents, setDocuments] = useState<TableauDocument[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Global & faceted filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedWorkbookId, setSelectedWorkbookId] = useState<string>('all');
  const [selectedDatasource, setSelectedDatasource] = useState<string>('all');
  const [calcRoleFilter, setCalcRoleFilter] = useState<string>('all');
  const [calcComplexityFilter, setCalcComplexityFilter] = useState<string>('all');
  const [usageFilter, setUsageFilter] = useState<'all' | 'active' | 'unused'>('all');
  const [paramDomainFilter, setParamDomainFilter] = useState<string>('all');

  // Interactive inspection & lineage state
  const [inspectedItem, setInspectedItem] = useState<InspectedItem | null>(null);
  const [selectedLineageNodeId, setSelectedLineageNodeId] = useState<string | null>(null);
  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null);

  // Export & AI state
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [isExportingXlsx, setIsExportingXlsx] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiProviderStatus | null>(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  useEffect(() => {
    fetch('/api/ai/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AiProviderStatus | null) => {
        if (data) setAiStatus(data);
      })
      .catch(() => {
        // Non-blocking: AI toggle will report server error if triggered offline
      });
  }, []);

  const bundle = useMemo(
    () => buildConsolidatedBundle(documents, 'Tableau Documenter'),
    [documents]
  );

  const scopedDocuments = useMemo(() => {
    if (selectedWorkbookId === 'all') return documents;
    return documents.filter((d) => d.id === selectedWorkbookId);
  }, [documents, selectedWorkbookId]);

  const scopedBundle = useMemo(
    () => buildConsolidatedBundle(scopedDocuments, 'Tableau Documenter'),
    [scopedDocuments]
  );

  const allDatasourceNames = useMemo(() => {
    const names = new Set<string>();
    for (const doc of scopedDocuments) {
      for (const ds of doc.datasources) {
        names.add(ds.caption);
      }
    }
    return Array.from(names).sort();
  }, [scopedDocuments]);

  const filteredCalcs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: TableauCalculatedField[] = [];
    for (const doc of scopedDocuments) {
      for (const c of doc.calculatedFields) {
        if (selectedDatasource !== 'all' && c.datasourceName !== selectedDatasource) continue;
        if (calcRoleFilter !== 'all' && c.role !== calcRoleFilter) continue;
        if (calcComplexityFilter === 'lod' && !c.hasLod) continue;
        if (calcComplexityFilter === 'table_calc' && !c.hasTableCalc) continue;
        if (usageFilter === 'active' && c.isUnused) continue;
        if (usageFilter === 'unused' && !c.isUnused) continue;

        if (q) {
          const hay = [
            c.caption,
            c.internalName,
            c.formulaReadable,
            c.formulaRaw,
            c.datasourceName,
            c.workbookName,
            c.comment,
            c.aiSummary ?? '',
            ...c.usedInWorksheets,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) continue;
        }
        list.push(c);
      }
    }
    return list;
  }, [
    scopedDocuments,
    searchQuery,
    selectedDatasource,
    calcRoleFilter,
    calcComplexityFilter,
    usageFilter,
  ]);

  const filteredParams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: TableauParameter[] = [];
    for (const doc of scopedDocuments) {
      for (const p of doc.parameters) {
        if (paramDomainFilter !== 'all' && p.domainType !== paramDomainFilter) continue;
        if (usageFilter === 'active' && p.isUnused) continue;
        if (usageFilter === 'unused' && !p.isUnused) continue;

        if (q) {
          const hay = [
            p.caption,
            p.internalName,
            p.currentValue,
            p.workbookName,
            p.comment,
            ...p.usedInWorksheets,
            ...p.usedInDashboards,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) continue;
        }
        list.push(p);
      }
    }
    return list;
  }, [scopedDocuments, searchQuery, paramDomainFilter, usageFilter]);

  const filteredDatasources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: TableauDataSource[] = [];
    for (const doc of scopedDocuments) {
      for (const ds of doc.datasources) {
        if (selectedDatasource !== 'all' && ds.caption !== selectedDatasource) continue;
        if (q) {
          const hay = [
            ds.caption,
            ds.workbookName,
            ...ds.tables,
            ...ds.connections.map((c) => `${c.connectionClass} ${c.server} ${c.dbname} ${c.filename}`),
            ...ds.customSqls.map((s) => `${s.name} ${s.sql} ${s.aiSummary ?? ''}`),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) continue;
        }
        list.push(ds);
      }
    }
    return list;
  }, [scopedDocuments, searchQuery, selectedDatasource]);

  async function handleFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setIsParsing(true);
    setErrorBanner(null);
    setStatusMessage(null);

    const parsedDocs: TableauDocument[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const lower = file.name.toLowerCase();
      try {
        if (lower.endsWith('.json')) {
          const text = await file.text();
          const json = JSON.parse(text) as Partial<ConsolidatedReportBundle> &
            Partial<TableauDocument>;
          if (Array.isArray(json.documents)) {
            parsedDocs.push(...json.documents);
          } else if (json.id && Array.isArray(json.datasources)) {
            parsedDocs.push(json as TableauDocument);
          } else {
            errors.push(`${file.name}: unrecognized JSON schema.`);
          }
        } else {
          const buffer = await file.arrayBuffer();
          const doc = await parseTableauFile(file.name, buffer);
          parsedDocs.push(doc);
        }
      } catch (err) {
        errors.push(`${file.name}: ${(err as Error).message}`);
      }
    }

    if (parsedDocs.length > 0) {
      setDocuments((prev) => {
        const map = new Map(prev.map((d) => [d.fileName, d]));
        for (const doc of parsedDocs) {
          map.set(doc.fileName, doc);
        }
        return Array.from(map.values());
      });
      setStatusMessage(
        `Loaded ${parsedDocs.length} Tableau file${parsedDocs.length === 1 ? '' : 's'}.`
      );
    }

    if (errors.length > 0) {
      setErrorBanner(errors.join(' '));
    }

    setIsParsing(false);
  }

  async function handleToggleAiExplanations() {
    if (aiEnabled) {
      setAiEnabled(false);
      return;
    }

    // Collect undocumented calculated fields & Custom SQL queries not yet summarized
    const pendingItems: AiExplanationRequestItem[] = [];
    for (const doc of documents) {
      for (const calc of doc.calculatedFields) {
        if (!calc.comment && !calc.aiSummary && calc.formulaReadable) {
          pendingItems.push({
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
        if (!sql.aiSummary && sql.sql) {
          pendingItems.push({
            id: sql.id,
            kind: 'custom_sql',
            name: sql.name,
            datasourceName: sql.datasourceName,
            code: sql.sql,
          });
        }
      }
    }

    setAiEnabled(true);
    if (pendingItems.length === 0) return;

    const batchSlice = pendingItems.slice(0, 60);
    setIsGeneratingAi(true);
    setErrorBanner(null);

    try {
      const response = await fetch('/api/ai/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: batchSlice }),
      });

      const payload = (await response.json()) as {
        explanations?: AiExplanationResult[];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || `AI request failed with status ${response.status}.`);
      }

      const summaryMap = new Map(
        (payload.explanations ?? []).map((item) => [item.id, item.summary])
      );

      setDocuments((prev) =>
        prev.map((doc) => ({
          ...doc,
          calculatedFields: doc.calculatedFields.map((c) => ({
            ...c,
            aiSummary: summaryMap.get(c.id) ?? c.aiSummary,
          })),
          customSqls: doc.customSqls.map((s) => ({
            ...s,
            aiSummary: summaryMap.get(s.id) ?? s.aiSummary,
          })),
          datasources: doc.datasources.map((ds) => ({
            ...ds,
            customSqls: ds.customSqls.map((s) => ({
              ...s,
              aiSummary: summaryMap.get(s.id) ?? s.aiSummary,
            })),
          })),
        }))
      );

      setStatusMessage(
        `Generated plain-English summaries for ${summaryMap.size} item${summaryMap.size === 1 ? '' : 's'} using ${aiStatus?.providerLabel ?? 'AI'}.`
      );
    } catch (err) {
      setAiEnabled(false);
      setErrorBanner((err as Error).message);
    } finally {
      setIsGeneratingAi(false);
    }
  }

  async function handleExportXlsx() {
    setIsExportingXlsx(true);
    setErrorBanner(null);
    setExportMenuOpen(false);
    try {
      const res = await fetch('/api/export/xlsx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(scopedBundle),
      });
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error || 'Failed to generate consolidated XLSX.');
      }
      const blob = await res.blob();
      downloadBlob(
        blob,
        'tableau-consolidated-documentation.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setIsExportingXlsx(false);
    }
  }

  function showRowHover(
    e: React.MouseEvent<HTMLElement>,
    preview: Omit<HoverPreviewState, 'x' | 'y'>
  ) {
    const rect = e.currentTarget.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const x = Math.min(rect.left + 24, viewportW - 440);
    const y = Math.min(rect.bottom + 8, window.innerHeight - 250);
    setHoverPreview({ ...preview, x: Math.max(16, x), y: Math.max(16, y) });
  }

  const navTabs: Array<{ id: ActiveTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'calculated', label: 'Calculated Fields' },
    { id: 'parameters', label: 'Parameters' },
    { id: 'datasources', label: 'Data Sources' },
    { id: 'lineage', label: 'Data Lineage' },
  ];

  return (
    <>
      <div className="min-h-screen bg-slate-50 text-slate-900 no-print">
        {/* Strict 3-Zone Top Bar Contract */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="whitespace-nowrap shrink-0 text-left font-display text-lg font-bold tracking-tight text-slate-900"
            >
              Tableau Documenter
            </button>

            <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
              {navTabs.map((tab) => {
                const isActive = activeTab === tab.id;
                const isDisabled = documents.length === 0 && tab.id !== 'overview';
                return (
                  <button
                    key={tab.id}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => setActiveTab(tab.id)}
                    className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors ${
                      isActive
                        ? 'border-blue-600 text-slate-900'
                        : 'border-transparent text-slate-600 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            <div className="shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Files
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".twb,.twbx,.tds,.tdsx,.json"
                onChange={(e) => {
                  if (e.target.files) {
                    void handleFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
                className="hidden"
              />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] px-6 py-6">
          {errorBanner && (
            <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{errorBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="text-xs font-medium text-red-700 hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {statusMessage && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{statusMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="text-xs font-medium text-emerald-800 hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Empty / Zero-File State (No Fake Samples) */}
          {documents.length === 0 ? (
            <div className="space-y-8 py-6">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  void handleFiles(e.dataTransfer.files);
                }}
                className={`rounded-xl border-2 border-dashed bg-white px-8 py-16 text-center transition-colors ${
                  isDragging
                    ? 'border-blue-600 bg-blue-50/40'
                    : 'border-slate-300 hover:border-slate-400'
                }`}
              >
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
                  {isParsing ? (
                    <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                  ) : (
                    <FolderUp className="h-6 w-6" />
                  )}
                </div>
                <h1 className="mx-auto mt-4 max-w-xl text-balance text-2xl font-bold tracking-tight text-slate-900">
                  Drop Tableau workbooks or data sources to generate documentation
                </h1>
                <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-600">
                  Supports single or multi-file inspection of <code className="font-mono">.twb</code>,{' '}
                  <code className="font-mono">.twbx</code>, <code className="font-mono">.tds</code>,{' '}
                  <code className="font-mono">.tdsx</code>, and CLI-generated consolidated{' '}
                  <code className="font-mono">.json</code> bundles. Parsing runs locally in memory.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isParsing}
                    className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Upload className="h-4 w-4" />
                    Select Tableau Files
                  </button>
                  <a
                    href="/api/test-fixture"
                    download="Executive_Sales_Analytics.twbx"
                    className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4 text-slate-500" />
                    Download Test .twbx
                  </a>
                  <PWAInstallButton />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <h2 className="text-sm font-semibold text-slate-900">
                    01. Calculated Fields & LODs
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Extracts formulas, resolves internal IDs to captions, flags FIXED/INCLUDE/EXCLUDE
                    LODs and Table Calculations, and detects unused logic.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <h2 className="text-sm font-semibold text-slate-900">
                    02. Parameters & Domains
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Captures parameter data types, current values, allowable list members/aliases,
                    range bounds, and downstream worksheet/dashboard usage.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <h2 className="text-sm font-semibold text-slate-900">
                    03. Data Sources & Custom SQL
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Maps federated connections, servers, schemas, extracts, physical tables, and
                    embedded Custom SQL blocks across workbooks.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <h2 className="text-sm font-semibold text-slate-900">
                    04. Batch CLI & Consolidated XLSX
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Run <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">npm run doc -- ./folder</code>{' '}
                    to batch files into consolidated JSON, XLSX, CSV, Markdown, and HTML.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Workspace Controls Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search fields, formulas, parameters, SQL, sheets..."
                      className="w-72 rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none sm:w-80"
                    />
                  </div>

                  {documents.length > 1 && (
                    <select
                      aria-label="Filter by workbook"
                      value={selectedWorkbookId}
                      onChange={(e) => {
                        setSelectedWorkbookId(e.target.value);
                        setSelectedDatasource('all');
                      }}
                      className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-600 focus:outline-none"
                    >
                      <option value="all">All Loaded Files ({documents.length})</option>
                      {documents.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.fileName}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleToggleAiExplanations()}
                    disabled={isGeneratingAi}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                      aiEnabled
                        ? 'border-blue-600 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {isGeneratingAi ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {isGeneratingAi
                      ? 'Summarizing...'
                      : aiEnabled
                        ? `AI Summaries On (${aiStatus?.providerLabel ?? 'Gemini'})`
                        : `AI Summaries (${aiStatus?.providerLabel ?? 'Gemini'})`}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <PWAInstallButton />
                  <button
                    type="button"
                    onClick={() => void handleExportXlsx()}
                    disabled={isExportingXlsx}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {isExportingXlsx ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                    )}
                    Export XLSX
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5 text-slate-600" />
                    Export PDF
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setExportMenuOpen((o) => !o)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5 text-slate-600" />
                      CSV & Reports
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                    </button>

                    {exportMenuOpen && (
                      <div className="absolute right-0 z-20 mt-1.5 w-56 rounded-lg border border-slate-200 bg-white py-1.5 shadow-lg">
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(
                              calculatedFieldsToCsv(scopedBundle),
                              'calculated-fields.csv',
                              'text/csv;charset=utf-8'
                            );
                            setExportMenuOpen(false);
                          }}
                          className="block w-full px-4 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Calculated Fields (.csv)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(
                              parametersToCsv(scopedBundle),
                              'parameters.csv',
                              'text/csv;charset=utf-8'
                            );
                            setExportMenuOpen(false);
                          }}
                          className="block w-full px-4 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Parameters (.csv)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(
                              dataSourcesToCsv(scopedBundle),
                              'datasources.csv',
                              'text/csv;charset=utf-8'
                            );
                            setExportMenuOpen(false);
                          }}
                          className="block w-full px-4 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Data Sources & SQL (.csv)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(
                              lineageToCsv(scopedBundle),
                              'lineage.csv',
                              'text/csv;charset=utf-8'
                            );
                            setExportMenuOpen(false);
                          }}
                          className="block w-full px-4 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Lineage Edges (.csv)
                        </button>
                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(
                              bundleToMarkdown(scopedBundle),
                              'tableau-documentation.md',
                              'text/markdown;charset=utf-8'
                            );
                            setExportMenuOpen(false);
                          }}
                          className="block w-full px-4 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Markdown Report (.md)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(
                              bundleToHtml(scopedBundle),
                              'tableau-documentation.html',
                              'text/html;charset=utf-8'
                            );
                            setExportMenuOpen(false);
                          }}
                          className="block w-full px-4 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Standalone HTML (.html)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(
                              JSON.stringify(scopedBundle, null, 2),
                              'tableau-documentation.json',
                              'application/json;charset=utf-8'
                            );
                            setExportMenuOpen(false);
                          }}
                          className="block w-full px-4 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Consolidated Bundle (.json)
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDocuments([]);
                      setSelectedWorkbookId('all');
                      setSelectedDatasource('all');
                      setSelectedLineageNodeId(null);
                      setActiveTab('overview');
                    }}
                    title="Clear all loaded files"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-500 hover:bg-slate-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </button>
                </div>
              </div>

              {/* Mobile Section Switcher */}
              <div className="flex gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-white p-1 md:hidden">
                {navTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
                      activeTab === tab.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* OVERVIEW TAB */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <p className="text-xs text-slate-500">Loaded Files</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                        {scopedBundle.summary.totalFiles}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {scopedBundle.summary.totalWorksheets} worksheets ·{' '}
                        {scopedBundle.summary.totalDashboards} dashboards
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <p className="text-xs text-slate-500">Calculated Fields</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                        {scopedBundle.summary.totalCalculatedFields}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        <span className="tabular-nums">
                          {scopedBundle.summary.unusedCalculatedFields}
                        </span>{' '}
                        unused in worksheets
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <p className="text-xs text-slate-500">Parameters</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                        {scopedBundle.summary.totalParameters}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        <span className="tabular-nums">
                          {scopedBundle.summary.unusedParameters}
                        </span>{' '}
                        unused in worksheets
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <p className="text-xs text-slate-500">Data Sources & SQL</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                        {scopedBundle.summary.totalDataSources}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        <span className="tabular-nums">
                          {scopedBundle.summary.totalCustomSqls}
                        </span>{' '}
                        Custom SQL ·{' '}
                        <span className="tabular-nums">
                          {scopedBundle.summary.totalRawFields}
                        </span>{' '}
                        source fields
                      </p>
                    </div>
                  </div>

                  {/* Loaded Files Inventory Table */}
                  <div className="rounded-lg border border-slate-200 bg-white">
                    <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                      <h2 className="text-sm font-semibold text-slate-900">
                        Workbook & Data Source Inventory
                      </h2>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {scopedDocuments.length} file{scopedDocuments.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                          <tr>
                            <th className="px-5 py-2.5 font-medium">File Name</th>
                            <th className="px-4 py-2.5 font-medium">Format</th>
                            <th className="px-4 py-2.5 font-medium">Tableau Version</th>
                            <th className="px-4 py-2.5 text-right font-medium">Data Sources</th>
                            <th className="px-4 py-2.5 text-right font-medium">Calcs</th>
                            <th className="px-4 py-2.5 text-right font-medium">Params</th>
                            <th className="px-4 py-2.5 text-right font-medium">Sheets</th>
                            <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {scopedDocuments.map((doc) => (
                            <tr key={doc.id} className="hover:bg-slate-50">
                              <td className="px-5 py-3">
                                <p className="font-medium text-slate-900">{doc.workbookName}</p>
                                <p className="font-mono text-xs text-slate-500">{doc.fileName}</p>
                              </td>
                              <td className="px-4 py-3 font-mono text-xs uppercase text-slate-700">
                                {doc.fileFormat}
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600">
                                {doc.tableauVersion}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-800">
                                {doc.datasources.length}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-800">
                                {doc.calculatedFields.length}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-800">
                                {doc.parameters.length}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-800">
                                {doc.worksheets.length}
                              </td>
                              <td className="px-5 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedWorkbookId(doc.id);
                                    setActiveTab('calculated');
                                  }}
                                  className="text-xs font-medium text-blue-600 hover:underline"
                                >
                                  Inspect Fields
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* CALCULATED FIELDS TAB */}
              {activeTab === 'calculated' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
                    <select
                      aria-label="Filter by data source"
                      value={selectedDatasource}
                      onChange={(e) => setSelectedDatasource(e.target.value)}
                      className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                    >
                      <option value="all">All Data Sources ({allDatasourceNames.length})</option>
                      {allDatasourceNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Filter by role"
                      value={calcRoleFilter}
                      onChange={(e) => setCalcRoleFilter(e.target.value)}
                      className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                    >
                      <option value="all">All Roles</option>
                      <option value="dimension">Dimension</option>
                      <option value="measure">Measure</option>
                    </select>

                    <select
                      aria-label="Filter by formula complexity"
                      value={calcComplexityFilter}
                      onChange={(e) => setCalcComplexityFilter(e.target.value)}
                      className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                    >
                      <option value="all">All Formula Types</option>
                      <option value="lod">LOD Expressions Only</option>
                      <option value="table_calc">Table Calculations Only</option>
                    </select>

                    <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
                      {(['all', 'active', 'unused'] as const).map((status) => (
                        <button
                          key={status}
                          type="button"
                          onClick={() => setUsageFilter(status)}
                          className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                            usageFilter === status
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {status}
                        </button>
                      ))}
                    </div>

                    <span className="ml-auto text-xs text-slate-500 tabular-nums">
                      Showing {filteredCalcs.length} calculated field
                      {filteredCalcs.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Field Name</th>
                            <th className="px-4 py-2.5 font-medium">Metadata</th>
                            <th className="px-4 py-2.5 font-medium">Formula</th>
                            <th className="px-4 py-2.5 text-right font-medium">Worksheets</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredCalcs.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">
                                No calculated fields match the current filters.
                              </td>
                            </tr>
                          ) : (
                            filteredCalcs.map((calc) => (
                              <tr
                                key={calc.id}
                                onClick={() =>
                                  setInspectedItem({ kind: 'calculated_field', item: calc })
                                }
                                onMouseEnter={(e) =>
                                  showRowHover(e, {
                                    title: calc.caption,
                                    subtitle: `${calc.workbookName} · ${calc.datasourceName}`,
                                    codeLabel: 'Formula',
                                    code: calc.formulaReadable,
                                    metaRows: [
                                      {
                                        label: 'Type / Role',
                                        value: `${calc.datatype} · ${calc.role} · ${calc.defaultAggregation}`,
                                      },
                                      {
                                        label: 'Dependencies',
                                        value:
                                          [...calc.referencedFields, ...calc.referencedParameters].join(
                                            ', '
                                          ) || 'None',
                                      },
                                      {
                                        label: 'Worksheets',
                                        value: calc.usedInWorksheets.join(', ') || 'Unused',
                                      },
                                    ],
                                  })
                                }
                                onMouseLeave={() => setHoverPreview(null)}
                                className="cursor-pointer hover:bg-slate-50"
                              >
                                <td className="px-4 py-3 align-top">
                                  <p className="font-medium text-slate-900">{calc.caption}</p>
                                  <p className="mt-0.5 text-xs text-slate-500">
                                    {calc.workbookName} · {calc.datasourceName}
                                  </p>
                                </td>
                                <td className="px-4 py-3 align-top text-xs text-slate-600">
                                  <span className="font-mono">{calc.datatype}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span>{calc.role}</span>
                                  {calc.hasLod && (
                                    <>
                                      <span aria-hidden="true"> · </span>
                                      <span className="font-medium text-blue-700">
                                        LOD ({calc.lodType})
                                      </span>
                                    </>
                                  )}
                                  {calc.hasTableCalc && (
                                    <>
                                      <span aria-hidden="true"> · </span>
                                      <span className="font-medium text-indigo-700">Table Calc</span>
                                    </>
                                  )}
                                  {calc.isUnused && (
                                    <>
                                      <span aria-hidden="true"> · </span>
                                      <span className="font-medium text-amber-700">Unused</span>
                                    </>
                                  )}
                                </td>
                                <td className="max-w-xl px-4 py-3 align-top">
                                  <code className="block truncate font-mono text-xs text-slate-800">
                                    {calc.formulaReadable}
                                  </code>
                                  {aiEnabled && calc.aiSummary && (
                                    <p className="mt-1 text-xs text-blue-800">{calc.aiSummary}</p>
                                  )}
                                  {!calc.aiSummary && calc.comment && (
                                    <p className="mt-1 truncate text-xs text-slate-500">
                                      {calc.comment}
                                    </p>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right align-top font-mono text-xs tabular-nums text-slate-700">
                                  {calc.usageCount}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* PARAMETERS TAB */}
              {activeTab === 'parameters' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
                    <select
                      aria-label="Filter by parameter domain"
                      value={paramDomainFilter}
                      onChange={(e) => setParamDomainFilter(e.target.value)}
                      className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                    >
                      <option value="all">All Domains</option>
                      <option value="all">Any Value</option>
                      <option value="list">List</option>
                      <option value="range">Range</option>
                    </select>

                    <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
                      {(['all', 'active', 'unused'] as const).map((status) => (
                        <button
                          key={status}
                          type="button"
                          onClick={() => setUsageFilter(status)}
                          className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                            usageFilter === status
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {status}
                        </button>
                      ))}
                    </div>

                    <span className="ml-auto text-xs text-slate-500 tabular-nums">
                      Showing {filteredParams.length} parameter
                      {filteredParams.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Parameter</th>
                            <th className="px-4 py-2.5 font-medium">Type & Domain</th>
                            <th className="px-4 py-2.5 font-medium">Current Value</th>
                            <th className="px-4 py-2.5 font-medium">Allowable Values / Range</th>
                            <th className="px-4 py-2.5 text-right font-medium">Refs</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredParams.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                                No parameters match the current filters.
                              </td>
                            </tr>
                          ) : (
                            filteredParams.map((p) => {
                              const domainSummary =
                                p.domainType === 'list'
                                  ? p.allowableValues
                                      .slice(0, 4)
                                      .map((m) => m.alias || m.value)
                                      .join(', ') +
                                    (p.allowableValues.length > 4
                                      ? ` (+${p.allowableValues.length - 4} more)`
                                      : '')
                                  : p.domainType === 'range'
                                    ? `${p.rangeMin || '-'} to ${p.rangeMax || '-'} (step ${p.rangeStep || '-'})`
                                    : 'Any value';

                              return (
                                <tr
                                  key={p.id}
                                  onClick={() => setInspectedItem({ kind: 'parameter', item: p })}
                                  onMouseEnter={(e) =>
                                    showRowHover(e, {
                                      title: p.caption,
                                      subtitle: `${p.workbookName} · ${p.internalName}`,
                                      metaRows: [
                                        {
                                          label: 'Current Value',
                                          value: p.currentAlias || p.currentValue || '-',
                                        },
                                        {
                                          label: 'Referenced By Calcs',
                                          value: p.referencedByCalcs.join(', ') || 'None',
                                        },
                                        {
                                          label: 'Worksheets / Dashboards',
                                          value:
                                            [...p.usedInWorksheets, ...p.usedInDashboards].join(
                                              ', '
                                            ) || 'Unused',
                                        },
                                      ],
                                    })
                                  }
                                  onMouseLeave={() => setHoverPreview(null)}
                                  className="cursor-pointer hover:bg-slate-50"
                                >
                                  <td className="px-4 py-3">
                                    <p className="font-medium text-slate-900">{p.caption}</p>
                                    <p className="text-xs text-slate-500">{p.workbookName}</p>
                                  </td>
                                  <td className="px-4 py-3 text-xs text-slate-600">
                                    <span className="font-mono">{p.datatype}</span>
                                    <span aria-hidden="true"> · </span>
                                    <span className="capitalize">{p.domainType}</span>
                                    {p.isUnused && (
                                      <>
                                        <span aria-hidden="true"> · </span>
                                        <span className="font-medium text-amber-700">Unused</span>
                                      </>
                                    )}
                                  </td>
                                  <td className="px-4 py-3 font-mono text-xs text-slate-900">
                                    {p.currentValue || '-'}
                                  </td>
                                  <td className="max-w-sm truncate px-4 py-3 text-xs text-slate-600">
                                    {domainSummary}
                                  </td>
                                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                                    {p.usageCount}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* DATA SOURCES TAB */}
              {activeTab === 'datasources' && (
                <div className="space-y-4">
                  {filteredDatasources.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                      No data sources match the current search.
                    </div>
                  ) : (
                    filteredDatasources.map((ds) => {
                      const primaryConn = ds.connections[0];
                      return (
                        <div
                          key={ds.id}
                          onClick={() => setInspectedItem({ kind: 'datasource', item: ds })}
                          onMouseEnter={(e) =>
                            showRowHover(e, {
                              title: ds.caption,
                              subtitle: `${ds.workbookName} · ${primaryConn?.connectionClass ?? 'Data Source'}`,
                              codeLabel: ds.customSqls[0] ? `Custom SQL (${ds.customSqls[0].name})` : undefined,
                              code: ds.customSqls[0]?.sql,
                              metaRows: [
                                {
                                  label: 'Server / File',
                                  value: primaryConn?.server || primaryConn?.filename || '-',
                                },
                                {
                                  label: 'Tables',
                                  value: ds.tables.join(', ') || 'None detected',
                                },
                              ],
                            })
                          }
                          onMouseLeave={() => setHoverPreview(null)}
                          className="cursor-pointer rounded-lg border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div>
                              <h3 className="text-base font-semibold text-slate-900">
                                {ds.caption}
                              </h3>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {ds.workbookName}
                                <span aria-hidden="true"> · </span>
                                <span className="font-mono">
                                  {primaryConn?.connectionClass || 'unknown'}
                                </span>
                                {primaryConn?.server && (
                                  <>
                                    <span aria-hidden="true"> · </span>
                                    <span className="font-mono">{primaryConn.server}</span>
                                  </>
                                )}
                                {primaryConn?.dbname && (
                                  <>
                                    <span aria-hidden="true"> · </span>
                                    <span className="font-mono">{primaryConn.dbname}</span>
                                  </>
                                )}
                                {ds.hasExtract && (
                                  <>
                                    <span aria-hidden="true"> · </span>
                                    <span className="font-medium text-emerald-700">Extract Enabled</span>
                                  </>
                                )}
                              </p>
                            </div>
                            <div className="flex items-center gap-4 text-xs text-slate-600 tabular-nums">
                              <span>{ds.rawFieldCount} source fields</span>
                              <span aria-hidden="true">·</span>
                              <span>{ds.calculatedFieldCount} calculated fields</span>
                              <span aria-hidden="true">·</span>
                              <span>{ds.customSqls.length} Custom SQL</span>
                            </div>
                          </div>

                          {ds.tables.length > 0 && (
                            <p className="mt-3 text-xs text-slate-600">
                              <span className="font-medium text-slate-800">Tables: </span>
                              {ds.tables.join(', ')}
                            </p>
                          )}

                          {ds.customSqls.map((sql) => (
                            <div key={sql.id} className="mt-4 border-t border-slate-100 pt-3">
                              <div className="flex items-center gap-2 text-xs font-medium text-slate-800">
                                <FileText className="h-3.5 w-3.5 text-slate-500" />
                                Custom SQL: {sql.name}
                              </div>
                              {aiEnabled && sql.aiSummary && (
                                <p className="mt-1.5 text-xs text-blue-800">{sql.aiSummary}</p>
                              )}
                              <pre className="mt-2 max-h-40 overflow-auto rounded-md border border-slate-200 bg-slate-950 p-3 font-mono text-xs text-slate-100">
                                {sql.sql}
                              </pre>
                            </div>
                          ))}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* DATA LINEAGE TAB */}
              {activeTab === 'lineage' && (
                <LineageGraph
                  documents={scopedDocuments}
                  selectedNodeId={selectedLineageNodeId}
                  onSelectNode={setSelectedLineageNodeId}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Hover-Over Metadata Details Popover */}
      {hoverPreview && (
        <div
          style={{ left: hoverPreview.x, top: hoverPreview.y }}
          className="pointer-events-none fixed z-50 w-[410px] rounded-lg border border-slate-200 bg-white p-3.5 shadow-lg no-print"
        >
          <p className="truncate text-xs font-semibold text-slate-900">{hoverPreview.title}</p>
          <p className="truncate text-[11px] text-slate-500">{hoverPreview.subtitle}</p>
          {hoverPreview.code && (
            <pre className="mt-2 max-h-24 overflow-hidden rounded border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-800">
              {hoverPreview.code}
            </pre>
          )}
          <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-[11px]">
            {hoverPreview.metaRows.map((row) => (
              <div key={row.label} className="flex justify-between gap-3">
                <span className="shrink-0 text-slate-500">{row.label}</span>
                <span className="truncate text-right font-medium text-slate-800">{row.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Side Inspector Drawer */}
      <DetailDrawer
        inspected={inspectedItem}
        onClose={() => setInspectedItem(null)}
        onInspectLineage={(nodeId) => {
          setSelectedLineageNodeId(nodeId);
          setActiveTab('lineage');
        }}
      />

      {/* Print-Only Consolidated PDF View */}
      <PrintReport bundle={scopedBundle} />

      {/* Offline Connectivity Banner */}
      <OfflineIndicator />
    </>
  );
}
