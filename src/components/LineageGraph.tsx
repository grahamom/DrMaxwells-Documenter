/**
 * @file LineageGraph.tsx
 * @author Ruaidhrí Maxwell
 * @description Interactive, searchable, left-to-right SVG data lineage visualization.
 * Maps Connections/SQL -> Source Fields -> Parameters & Calculated Fields -> Prep Workflow Steps -> Worksheets -> Dashboards
 * with hover-over metadata cards, upstream/downstream path highlighting, and focus isolation.
 */

import React, { useMemo, useState } from 'react';
import { Focus, RotateCcw, Search, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  LineageEdge,
  LineageNode,
  LineageNodeType,
  TableauDocument,
} from '../shared/tableauTypes.ts';

interface LineageGraphProps {
  documents: TableauDocument[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
}

const BASE_COLUMNS: Array<{ key: string; title: string; types: LineageNodeType[] }> = [
  { key: 'source', title: 'Connections & SQL', types: ['connection', 'custom_sql'] },
  { key: 'raw', title: 'Source Fields', types: ['raw_field'] },
  { key: 'logic', title: 'Parameters & Calcs', types: ['parameter', 'calculated_field'] },
  { key: 'flow', title: 'Workflow Steps', types: ['flow_step'] },
  { key: 'sheet', title: 'Worksheets', types: ['worksheet'] },
  { key: 'dash', title: 'Dashboards', types: ['dashboard'] },
];

const NODE_TYPE_LABELS: Record<LineageNodeType, string> = {
  connection: 'Connection',
  custom_sql: 'Custom SQL',
  raw_field: 'Source Field',
  parameter: 'Parameter',
  calculated_field: 'Calculated Field',
  flow_step: 'Prep Workflow Step',
  worksheet: 'Worksheet',
  dashboard: 'Dashboard',
};

const NODE_W = 216;
const NODE_H = 58;
const COL_GAP = 86;
const ROW_GAP = 14;
const PAD_X = 28;
const PAD_Y = 56;

export const LineageGraph: React.FC<LineageGraphProps> = ({
  documents,
  selectedNodeId,
  onSelectNode,
}) => {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [focusConnectedOnly, setFocusConnectedOnly] = useState(false);
  const [zoom, setZoom] = useState(1);

  const allNodes = useMemo(() => {
    const map = new Map<string, LineageNode>();
    for (const doc of documents) {
      for (const n of doc.lineageNodes) {
        map.set(n.id, n);
      }
    }
    return Array.from(map.values());
  }, [documents]);

  const allEdges = useMemo(() => {
    const map = new Map<string, LineageEdge>();
    for (const doc of documents) {
      for (const e of doc.lineageEdges) {
        map.set(e.id, e);
      }
    }
    return Array.from(map.values());
  }, [documents]);

  const activeColumns = useMemo(() => {
    const hasFlowSteps = allNodes.some((n) => n.type === 'flow_step');
    const hasSheetsOrDash = allNodes.some(
      (n) => n.type === 'worksheet' || n.type === 'dashboard'
    );
    return BASE_COLUMNS.filter((col) => {
      if (col.key === 'flow') return hasFlowSteps;
      if ((col.key === 'sheet' || col.key === 'dash') && hasFlowSteps && !hasSheetsOrDash) {
        return false;
      }
      return true;
    });
  }, [allNodes]);

  const activeNodeId = hoveredNodeId ?? selectedNodeId;

  // Traverse full upstream and downstream graph from the active/selected node
  const connectedIds = useMemo(() => {
    const targetId = activeNodeId;
    if (!targetId) return null;

    const outgoing = new Map<string, string[]>();
    const incoming = new Map<string, string[]>();

    for (const edge of allEdges) {
      const outList = outgoing.get(edge.sourceId) ?? [];
      outList.push(edge.targetId);
      outgoing.set(edge.sourceId, outList);

      const inList = incoming.get(edge.targetId) ?? [];
      inList.push(edge.sourceId);
      incoming.set(edge.targetId, inList);
    }

    const visited = new Set<string>([targetId]);

    const walk = (start: string, adj: Map<string, string[]>) => {
      const queue = [start];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const next of adj.get(cur) ?? []) {
          if (!visited.has(next)) {
            visited.add(next);
            queue.push(next);
          }
        }
      }
    };

    walk(targetId, outgoing);
    walk(targetId, incoming);
    return visited;
  }, [activeNodeId, allEdges]);

  const visibleNodes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    let list = allNodes;

    if (focusConnectedOnly && selectedNodeId) {
      const outMap = new Map<string, string[]>();
      const inMap = new Map<string, string[]>();
      for (const e of allEdges) {
        const o = outMap.get(e.sourceId) ?? [];
        o.push(e.targetId);
        outMap.set(e.sourceId, o);
        const i = inMap.get(e.targetId) ?? [];
        i.push(e.sourceId);
        inMap.set(e.targetId, i);
      }
      const focusSet = new Set<string>([selectedNodeId]);
      const walk = (adj: Map<string, string[]>) => {
        const queue = [selectedNodeId];
        while (queue.length > 0) {
          const cur = queue.shift()!;
          for (const nxt of adj.get(cur) ?? []) {
            if (!focusSet.has(nxt)) {
              focusSet.add(nxt);
              queue.push(nxt);
            }
          }
        }
      };
      walk(outMap);
      walk(inMap);
      list = list.filter((n) => focusSet.has(n.id));
    }

    if (q) {
      const matched = new Set(
        list
          .filter(
            (n) =>
              n.label.toLowerCase().includes(q) ||
              n.sublabel.toLowerCase().includes(q) ||
              n.workbookName.toLowerCase().includes(q)
          )
          .map((n) => n.id)
      );
      // Include 1-hop neighbors for context
      const expanded = new Set(matched);
      for (const e of allEdges) {
        if (matched.has(e.sourceId)) expanded.add(e.targetId);
        if (matched.has(e.targetId)) expanded.add(e.sourceId);
      }
      list = list.filter((n) => expanded.has(n.id));
    }

    // Cap un-filtered raw nodes to keep canvas fast if a workbook has > 160 nodes
    if (!q && !focusConnectedOnly && list.length > 160) {
      const edgeIds = new Set(allEdges.flatMap((e) => [e.sourceId, e.targetId]));
      const connected = list.filter(
        (n) => n.type !== 'raw_field' || edgeIds.has(n.id)
      );
      return connected.slice(0, 160);
    }

    return list;
  }, [allNodes, allEdges, searchTerm, focusConnectedOnly, selectedNodeId]);

  const layout = useMemo(() => {
    const positions = new Map<string, { x: number; y: number; node: LineageNode }>();
    let maxRows = 1;

    activeColumns.forEach((col, colIdx) => {
      const colNodes = visibleNodes
        .filter((n) => col.types.includes(n.type))
        .sort((a, b) => a.label.localeCompare(b.label));
      if (colNodes.length > maxRows) maxRows = colNodes.length;

      colNodes.forEach((node, rowIdx) => {
        positions.set(node.id, {
          x: PAD_X + colIdx * (NODE_W + COL_GAP),
          y: PAD_Y + rowIdx * (NODE_H + ROW_GAP),
          node,
        });
      });
    });

    const width = PAD_X * 2 + activeColumns.length * NODE_W + (activeColumns.length - 1) * COL_GAP;
    const height = Math.max(420, PAD_Y + maxRows * (NODE_H + ROW_GAP) + 32);

    const edges = allEdges.filter(
      (e) => positions.has(e.sourceId) && positions.has(e.targetId)
    );

    return { positions, width, height, edges };
  }, [visibleNodes, allEdges, activeColumns]);

  const activeNode = activeNodeId ? layout.positions.get(activeNodeId)?.node ?? null : null;

  if (allNodes.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-12 text-center">
        <p className="text-sm font-medium text-slate-900">No lineage entities available</p>
        <p className="mt-1 text-sm text-slate-500">
          Upload a Tableau workbook (.twb/.twbx), data source (.tds/.tdsx), or Prep workflow (.tfl/.tflx) to inspect data lineage.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter lineage nodes..."
              className="w-64 rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={!selectedNodeId}
            onClick={() => setFocusConnectedOnly((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              focusConnectedOnly && selectedNodeId
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40'
            }`}
          >
            <Focus className="h-3.5 w-3.5" />
            Isolate Selected Lineage
          </button>

          {selectedNodeId && (
            <button
              type="button"
              onClick={() => {
                onSelectNode(null);
                setFocusConnectedOnly(false);
              }}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear Selection
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="tabular-nums">
            {layout.positions.size} nodes · {layout.edges.length} edges
          </span>
          <span aria-hidden="true">·</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="w-11 text-center font-mono tabular-nums text-slate-700">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="relative rounded-lg border border-slate-200 bg-white">
        {activeNode && (
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">{activeNode.label}</span>
                <span aria-hidden="true">·</span>
                <span>{NODE_TYPE_LABELS[activeNode.type]}</span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-500">{activeNode.workbookName}</span>
                {activeNode.metadata.datatype && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{String(activeNode.metadata.datatype)}</span>
                  </>
                )}
              </div>
              {activeNode.metadata.formula && (
                <code className="max-w-xl truncate rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-800 ring-1 ring-slate-200">
                  {String(activeNode.metadata.formula)}
                </code>
              )}
              {activeNode.metadata.sqlPreview && (
                <code className="max-w-xl truncate rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-800 ring-1 ring-slate-200">
                  {String(activeNode.metadata.sqlPreview)}
                </code>
              )}
              {activeNode.metadata.summary && (
                <span className="max-w-xl truncate font-mono text-[11px] text-slate-700">
                  {String(activeNode.metadata.summary)}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="max-h-[640px] overflow-auto">
          <svg
            width={layout.width * zoom}
            height={layout.height * zoom}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="block select-none"
          >
            {/* Column headers */}
            {activeColumns.map((col, idx) => {
              const x = PAD_X + idx * (NODE_W + COL_GAP);
              return (
                <g key={col.key}>
                  <text
                    x={x}
                    y={28}
                    className="fill-slate-500 text-[11px] font-semibold tracking-wide"
                  >
                    {col.title}
                  </text>
                  <line
                    x1={x}
                    y1={38}
                    x2={x + NODE_W}
                    y2={38}
                    stroke="#E2E8F0"
                    strokeWidth={1}
                  />
                </g>
              );
            })}

            {/* Edges */}
            {layout.edges.map((edge) => {
              const from = layout.positions.get(edge.sourceId);
              const to = layout.positions.get(edge.targetId);
              if (!from || !to) return null;

              let d: string;
              if (from.x === to.x) {
                // Same-column sequential step transition (e.g. Prep flow step to next step)
                const rightX = from.x + NODE_W;
                const y1 = from.y + NODE_H / 2;
                const y2 = to.y + NODE_H / 2;
                const arcOffset = 34;
                d = `M ${rightX} ${y1} C ${rightX + arcOffset} ${y1}, ${rightX + arcOffset} ${y2}, ${rightX} ${y2}`;
              } else if (from.x > to.x) {
                // Reverse column connection (e.g. Prep step -> Calculated Field)
                const x1 = from.x;
                const y1 = from.y + NODE_H / 2;
                const x2 = to.x + NODE_W;
                const y2 = to.y + NODE_H / 2;
                const midX = (x1 + x2) / 2;
                d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
              } else {
                const x1 = from.x + NODE_W;
                const y1 = from.y + NODE_H / 2;
                const x2 = to.x;
                const y2 = to.y + NODE_H / 2;
                const midX = (x1 + x2) / 2;
                d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
              }

              const isHighlighted =
                connectedIds &&
                connectedIds.has(edge.sourceId) &&
                connectedIds.has(edge.targetId);
              const isDimmed = connectedIds !== null && !isHighlighted;

              return (
                <path
                  key={edge.id}
                  d={d}
                  fill="none"
                  stroke={isHighlighted ? '#2563EB' : '#CBD5E1'}
                  strokeWidth={isHighlighted ? 2 : 1.25}
                  opacity={isDimmed ? 0.16 : 0.9}
                  className="transition-opacity duration-150"
                />
              );
            })}

            {/* Nodes */}
            {Array.from(layout.positions.values()).map(({ x, y, node }) => {
              const isSelected = selectedNodeId === node.id;
              const isHovered = hoveredNodeId === node.id;
              const isInPath = connectedIds ? connectedIds.has(node.id) : true;

              const strokeColor = isSelected
                ? '#2563EB'
                : isHovered
                  ? '#3B82F6'
                  : isInPath && connectedIds
                    ? '#93C5FD'
                    : '#E2E8F0';

              const fillColor = isSelected ? '#EFF6FF' : '#FFFFFF';

              return (
                <g
                  key={node.id}
                  transform={`translate(${x}, ${y})`}
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId(null)}
                  onClick={() => onSelectNode(isSelected ? null : node.id)}
                  opacity={isInPath ? 1 : 0.25}
                  className="cursor-pointer transition-opacity duration-150"
                >
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx={6}
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth={isSelected || isHovered ? 1.5 : 1}
                  />
                  <text
                    x={12}
                    y={23}
                    className="fill-slate-900 text-[12px] font-semibold"
                  >
                    {node.label.length > 26 ? `${node.label.slice(0, 24)}…` : node.label}
                  </text>
                  <text
                    x={12}
                    y={42}
                    className="fill-slate-500 text-[10.5px]"
                  >
                    {node.sublabel.length > 31
                      ? `${node.sublabel.slice(0, 29)}…`
                      : node.sublabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};
