/**
 * @file DetailDrawer.tsx
 * @author Ruaidhrí Maxwell
 * @description Slide-over detail inspector for Calculated Fields, Parameters,
 * and Data Sources. Displays readable/raw formulas, Custom SQL, upstream/downstream
 * dependencies, and direct navigation to the Data Lineage view.
 */

import React, { useState } from 'react';
import { Check, Copy, GitFork, X } from 'lucide-react';
import type {
  TableauCalculatedField,
  TableauDataSource,
  TableauParameter,
  TableauWorkflowStep,
} from '../shared/tableauTypes.ts';

export type InspectedItem =
  | { kind: 'calculated_field'; item: TableauCalculatedField }
  | { kind: 'parameter'; item: TableauParameter }
  | { kind: 'datasource'; item: TableauDataSource }
  | { kind: 'workflow_step'; item: TableauWorkflowStep };

interface DetailDrawerProps {
  inspected: InspectedItem | null;
  onClose: () => void;
  onInspectLineage: (nodeId: string) => void;
}

export const DetailDrawer: React.FC<DetailDrawerProps> = ({
  inspected,
  onClose,
  onInspectLineage,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!inspected) return null;

  const copyText = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 no-print">
      <div className="flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <p className="text-xs text-slate-500">
              {inspected.kind === 'calculated_field'
                ? `Calculated Field · ${inspected.item.workbookName}`
                : inspected.kind === 'parameter'
                  ? `Parameter · ${inspected.item.workbookName}`
                  : inspected.kind === 'workflow_step'
                    ? `Prep Workflow Step · ${inspected.item.workbookName}`
                    : `Data Source · ${inspected.item.workbookName}`}
            </p>
            <h2 className="mt-1 truncate text-lg font-semibold text-slate-900">
              {inspected.kind === 'workflow_step'
                ? inspected.item.name
                : inspected.item.caption}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail panel"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5 text-sm">
          {inspected.kind === 'calculated_field' && (
            <>
              <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                <div>
                  <span className="text-slate-500">Data Source</span>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {inspected.item.datasourceName}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Internal Name</span>
                  <p className="mt-0.5 truncate font-mono text-slate-800">
                    {inspected.item.internalName}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Type & Role</span>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {inspected.item.datatype} · {inspected.item.role}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Aggregation</span>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {inspected.item.defaultAggregation}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Expression Pattern</span>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {[
                      inspected.item.hasLod ? `LOD (${inspected.item.lodType})` : '',
                      inspected.item.hasTableCalc ? 'Table Calculation' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Standard Calculation'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Status</span>
                  <p
                    className={`mt-0.5 font-medium ${
                      inspected.item.isUnused ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {inspected.item.isUnused
                      ? 'Unused in worksheets'
                      : `Active (${inspected.item.usageCount} worksheet${inspected.item.usageCount === 1 ? '' : 's'})`}
                  </p>
                </div>
              </div>

              {(inspected.item.comment || inspected.item.aiSummary) && (
                <div className="space-y-3">
                  {inspected.item.comment && (
                    <div>
                      <h3 className="text-xs font-semibold text-slate-700">Tableau Comment</h3>
                      <p className="mt-1 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                        {inspected.item.comment}
                      </p>
                    </div>
                  )}
                  {inspected.item.aiSummary && (
                    <div>
                      <h3 className="text-xs font-semibold text-slate-700">
                        Plain-English AI Summary
                      </h3>
                      <p className="mt-1 rounded-md border border-blue-200 bg-blue-50/60 p-3 text-sm text-slate-800">
                        {inspected.item.aiSummary}
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-700">Readable Formula</h3>
                  <button
                    type="button"
                    onClick={() => copyText('readable', inspected.item.formulaReadable)}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
                  >
                    {copiedKey === 'readable' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="mt-1.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                  {inspected.item.formulaReadable || '(Empty formula)'}
                </pre>
              </div>

              {inspected.item.formulaRaw !== inspected.item.formulaReadable && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-700">Raw Tableau XML Formula</h3>
                  <pre className="mt-1.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700">
                    {inspected.item.formulaRaw}
                  </pre>
                </div>
              )}

              <div className="space-y-3 border-t border-slate-200 pt-4 text-xs">
                <div>
                  <span className="font-semibold text-slate-700">Upstream Field Inputs: </span>
                  <span className="text-slate-600">
                    {inspected.item.referencedFields.join(', ') || 'None'}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Upstream Parameters: </span>
                  <span className="text-slate-600">
                    {inspected.item.referencedParameters.join(', ') || 'None'}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Used In Worksheets: </span>
                  <span className="text-slate-600">
                    {inspected.item.usedInWorksheets.join(', ') || 'None'}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Used In Dashboards: </span>
                  <span className="text-slate-600">
                    {inspected.item.usedInDashboards.join(', ') || 'None'}
                  </span>
                </div>
              </div>
            </>
          )}

          {inspected.kind === 'parameter' && (
            <>
              <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                <div>
                  <span className="text-slate-500">Internal Name</span>
                  <p className="mt-0.5 font-mono text-slate-800">{inspected.item.internalName}</p>
                </div>
                <div>
                  <span className="text-slate-500">Data Type</span>
                  <p className="mt-0.5 font-medium text-slate-900">{inspected.item.datatype}</p>
                </div>
                <div>
                  <span className="text-slate-500">Current Value</span>
                  <p className="mt-0.5 font-mono text-slate-900">
                    {inspected.item.currentValue || '-'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Domain Type</span>
                  <p className="mt-0.5 font-medium capitalize text-slate-900">
                    {inspected.item.domainType}
                  </p>
                </div>
              </div>

              {inspected.item.domainType === 'list' && inspected.item.allowableValues.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-700">
                    Allowable List Values ({inspected.item.allowableValues.length})
                  </h3>
                  <div className="mt-2 max-h-56 overflow-y-auto rounded-md border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Value</th>
                          <th className="px-3 py-2 font-medium">Display Alias</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {inspected.item.allowableValues.map((m, idx) => (
                          <tr key={`${m.value}-${idx}`}>
                            <td className="px-3 py-1.5 font-mono text-slate-900">{m.value}</td>
                            <td className="px-3 py-1.5 text-slate-600">{m.alias || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {inspected.item.domainType === 'range' && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  Min: <span className="font-mono">{inspected.item.rangeMin || '-'}</span> · Max:{' '}
                  <span className="font-mono">{inspected.item.rangeMax || '-'}</span> · Step:{' '}
                  <span className="font-mono">{inspected.item.rangeStep || '-'}</span>
                </div>
              )}

              <div className="space-y-2 border-t border-slate-200 pt-4 text-xs">
                <div>
                  <span className="font-semibold text-slate-700">Referenced By Calcs: </span>
                  <span className="text-slate-600">
                    {inspected.item.referencedByCalcs.join(', ') || 'None'}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Used In Worksheets: </span>
                  <span className="text-slate-600">
                    {inspected.item.usedInWorksheets.join(', ') || 'None'}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Used In Dashboards: </span>
                  <span className="text-slate-600">
                    {inspected.item.usedInDashboards.join(', ') || 'None'}
                  </span>
                </div>
              </div>
            </>
          )}

          {inspected.kind === 'datasource' && (
            <>
              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Connections ({inspected.item.connections.length})
                </h3>
                {inspected.item.connections.map((conn) => (
                  <div
                    key={conn.id}
                    className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs"
                  >
                    <div>
                      <span className="text-slate-500">Connector</span>
                      <p className="mt-0.5 font-mono text-slate-900">{conn.connectionClass}</p>
                    </div>
                    <div>
                      <span className="text-slate-500">Server / File</span>
                      <p className="mt-0.5 truncate font-mono text-slate-900">
                        {conn.server || conn.filename || '-'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Database</span>
                      <p className="mt-0.5 font-mono text-slate-800">{conn.dbname || '-'}</p>
                    </div>
                    <div>
                      <span className="text-slate-500">Schema</span>
                      <p className="mt-0.5 font-mono text-slate-800">{conn.schema || '-'}</p>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-700">
                  Tables ({inspected.item.tables.length})
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  {inspected.item.tables.join(', ') || 'No physical tables detected'}
                </p>
              </div>

              {inspected.item.customSqls.map((sql) => (
                <div key={sql.id} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-700">
                      Custom SQL: {sql.name}
                    </h3>
                    <button
                      type="button"
                      onClick={() => copyText(sql.id, sql.sql)}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
                    >
                      {copiedKey === sql.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy SQL
                        </>
                      )}
                    </button>
                  </div>
                  {sql.aiSummary && (
                    <p className="rounded-md border border-blue-200 bg-blue-50/60 p-2.5 text-xs text-slate-800">
                      {sql.aiSummary}
                    </p>
                  )}
                  <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                    {sql.sql}
                  </pre>
                </div>
              ))}
            </>
          )}

          {inspected.kind === 'workflow_step' && (
            <>
              <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                <div>
                  <span className="text-slate-500">Step Type</span>
                  <p className="mt-0.5 font-medium text-slate-900">{inspected.item.stepType}</p>
                </div>
                <div>
                  <span className="text-slate-500">Workflow File</span>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {inspected.item.workbookName}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-700">Transformation Summary</h3>
                <p className="mt-1.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
                  {inspected.item.actionSummary}
                </p>
              </div>

              <div className="space-y-3 border-t border-slate-200 pt-4 text-xs">
                <div>
                  <span className="font-semibold text-slate-700">Upstream Steps: </span>
                  <span className="text-slate-600">
                    {inspected.item.upstreamStepIds.join(', ') || 'None (Input node)'}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Downstream Steps: </span>
                  <span className="text-slate-600">
                    {inspected.item.downstreamStepIds.join(', ') || 'None (Output node)'}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Fields Modified: </span>
                  <span className="text-slate-600">
                    {inspected.item.fieldsModified.join(', ') || 'None'}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={() => {
              const targetId =
                inspected.kind === 'datasource'
                  ? inspected.item.connections[0]?.id ?? inspected.item.id
                  : inspected.item.id;
              onInspectLineage(targetId);
              onClose();
            }}
            className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <GitFork className="h-3.5 w-3.5" />
            Inspect in Data Lineage
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
