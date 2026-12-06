/**
 * @file PrintReport.tsx
 * @author Ruaidhrí Maxwell
 * @description Print-optimized PDF documentation layout rendered strictly during
 * browser PDF export (`@media print`) without relying on popups or window.open.
 * Leads with the Offline Executive Round-Up (table popularity, Postgres usage,
 * and complexity rankings) followed by per-file technical details.
 */

import React from 'react';
import type { ConsolidatedReportBundle } from '../shared/tableauTypes.ts';

interface PrintReportProps {
  bundle: ConsolidatedReportBundle;
}

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return 'Offline / Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

export const PrintReport: React.FC<PrintReportProps> = ({ bundle }) => {
  if (bundle.documents.length === 0) return null;

  const exec = bundle.executiveSummary;

  return (
    <div className="hidden print-only bg-white text-slate-900">
      <div className="border-b border-slate-300 pb-4 mb-5">
        <h1 className="text-2xl font-bold">Tableau Consolidated Documentation Report</h1>
        <p className="mt-1 text-xs text-slate-600">
          Author: Ruaidhrí Maxwell · Generated {new Date(bundle.generatedAt).toLocaleString()} ·{' '}
          {bundle.summary.totalFiles} file(s) · {bundle.summary.totalCalculatedFields} calculated
          fields · {bundle.summary.totalParameters} parameters ·{' '}
          {bundle.summary.totalDataSources} data sources · {bundle.summary.totalWorkflowSteps}{' '}
          workflow steps
        </p>
      </div>

      {/* Page 1: Offline Executive Briefing */}
      <section className="mb-8">
        <h2 className="text-lg font-bold border-b border-slate-200 pb-1 mb-3">
          Offline Executive Round-Up
        </h2>
        <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-800 mb-5">
          {exec.narrativeBullets.map((bullet, idx) => (
            <li key={idx}>{bullet}</li>
          ))}
        </ul>

        {exec.tablesRankedByPopularity.length > 0 && (
          <div className="mb-5 print-break-avoid">
            <h3 className="text-sm font-semibold mb-2">Tables Ranked by Popularity</h3>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-100 text-left">
                  <th className="p-2">Rank</th>
                  <th className="p-2">Table / Source</th>
                  <th className="p-2">Connector</th>
                  <th className="p-2 text-right">Files</th>
                  <th className="p-2 text-right">Fields</th>
                  <th className="p-2">Used In</th>
                </tr>
              </thead>
              <tbody>
                {exec.tablesRankedByPopularity.map((tbl) => (
                  <tr key={tbl.tableName} className="border-b border-slate-200">
                    <td className="p-2 font-mono tabular-nums">{tbl.rank}</td>
                    <td className="p-2 font-medium">{tbl.tableName}</td>
                    <td className="p-2 font-mono">{tbl.connector}</td>
                    <td className="p-2 text-right font-mono tabular-nums">{tbl.fileCount}</td>
                    <td className="p-2 text-right font-mono tabular-nums">{tbl.fieldCount}</td>
                    <td className="p-2">{tbl.files.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mb-5 print-break-avoid">
          <h3 className="text-sm font-semibold mb-2">
            Workbooks & Workflows Ranked by Usage & Complexity
          </h3>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-300 bg-slate-100 text-left">
                <th className="p-2">File</th>
                <th className="p-2">Format</th>
                <th className="p-2">Usage Tier</th>
                <th className="p-2 text-right">Views</th>
                <th className="p-2">Last Opened</th>
                <th className="p-2 text-right">Complexity</th>
                <th className="p-2">Top Complex Calcs</th>
              </tr>
            </thead>
            <tbody>
              {exec.filesRankedByUsage.map((f) => (
                <tr key={f.fileName} className="border-b border-slate-200">
                  <td className="p-2 font-medium">{f.workbookName}</td>
                  <td className="p-2 font-mono">{f.fileFormat.toUpperCase()}</td>
                  <td className="p-2">{f.usageTier}</td>
                  <td className="p-2 text-right font-mono tabular-nums">
                    {f.totalViews !== null ? f.totalViews : 'Offline'}
                  </td>
                  <td className="p-2 font-mono tabular-nums">{formatDateShort(f.lastOpenedAt)}</td>
                  <td className="p-2 text-right font-mono tabular-nums">{f.complexityScore}</td>
                  <td className="p-2">{f.topComplexCalcs.join(', ') || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {bundle.documents.map((doc) => (
        <section key={doc.id} className="mb-8">
          <h2 className="text-lg font-bold border-b border-slate-200 pb-1 mb-3">
            {doc.workbookName} ({doc.fileName})
          </h2>

          {doc.datasources.length > 0 && (
            <div className="mb-4 print-break-avoid">
              <h3 className="text-sm font-semibold mb-2">Data Sources</h3>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-left">
                    <th className="p-2">Data Source</th>
                    <th className="p-2">Connector</th>
                    <th className="p-2">Server / File</th>
                    <th className="p-2">Database</th>
                    <th className="p-2">Tables</th>
                  </tr>
                </thead>
                <tbody>
                  {doc.datasources.map((ds) => {
                    const c = ds.connections[0];
                    return (
                      <tr key={ds.id} className="border-b border-slate-200">
                        <td className="p-2 font-medium">{ds.caption}</td>
                        <td className="p-2 font-mono">{c?.connectionClass || '-'}</td>
                        <td className="p-2 font-mono">{c?.server || c?.filename || '-'}</td>
                        <td className="p-2 font-mono">{c?.dbname || '-'}</td>
                        <td className="p-2">{ds.tables.join(', ') || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {doc.workflowSteps.length > 0 && (
            <div className="mb-4 print-break-avoid">
              <h3 className="text-sm font-semibold mb-2">Tableau Prep Workflow Steps</h3>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-left">
                    <th className="p-2">Step</th>
                    <th className="p-2">Type</th>
                    <th className="p-2">Upstream</th>
                    <th className="p-2">Downstream</th>
                    <th className="p-2">Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {doc.workflowSteps.map((step) => (
                    <tr key={step.id} className="border-b border-slate-200">
                      <td className="p-2 font-medium">{step.name}</td>
                      <td className="p-2">{step.stepType}</td>
                      <td className="p-2">{step.upstreamStepIds.join(', ') || '-'}</td>
                      <td className="p-2">{step.downstreamStepIds.join(', ') || '-'}</td>
                      <td className="p-2">{step.actionSummary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {doc.parameters.length > 0 && (
            <div className="mb-4 print-break-avoid">
              <h3 className="text-sm font-semibold mb-2">Parameters</h3>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-left">
                    <th className="p-2">Name</th>
                    <th className="p-2">Type</th>
                    <th className="p-2">Current Value</th>
                    <th className="p-2">Domain</th>
                    <th className="p-2">Used In</th>
                  </tr>
                </thead>
                <tbody>
                  {doc.parameters.map((p) => (
                    <tr key={p.id} className="border-b border-slate-200">
                      <td className="p-2 font-medium">{p.caption}</td>
                      <td className="p-2 font-mono">{p.datatype}</td>
                      <td className="p-2 font-mono">{p.currentValue || '-'}</td>
                      <td className="p-2">{p.domainType}</td>
                      <td className="p-2">
                        {[...p.usedInWorksheets, ...p.usedInDashboards].join(', ') || 'Unused'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {doc.calculatedFields.length > 0 && (
            <div className="mb-4">
              <h3 className="text-sm font-semibold mb-2">Calculated Fields</h3>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-left">
                    <th className="p-2">Field</th>
                    <th className="p-2">Data Source</th>
                    <th className="p-2">Type / Role</th>
                    <th className="p-2">Formula</th>
                    <th className="p-2">Worksheets / Steps</th>
                  </tr>
                </thead>
                <tbody>
                  {doc.calculatedFields.map((calc) => (
                    <tr key={calc.id} className="border-b border-slate-200 align-top">
                      <td className="p-2 font-medium">{calc.caption}</td>
                      <td className="p-2">{calc.datasourceName}</td>
                      <td className="p-2">
                        {calc.datatype} · {calc.role}
                      </td>
                      <td className="p-2 font-mono whitespace-pre-wrap">
                        {calc.formulaReadable}
                        {calc.aiSummary ? `\n\nSummary: ${calc.aiSummary}` : ''}
                      </td>
                      <td className="p-2">{calc.usedInWorksheets.join(', ') || 'Unused'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
};
