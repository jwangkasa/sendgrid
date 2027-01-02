'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import {
  ReactFlow, Background, Controls, MiniMap,
  addEdge, useNodesState, useEdgesState,
  type Connection, type Node, type Edge, type NodeTypes,
  type EdgeMarkerType,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { v4 as uuidv4 } from 'uuid';
import { Plus, Eye, Play, Search, Loader2, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { TableNode, type TableNodeData } from './nodes/TableNode';
import { AggNode, type AggNodeData, type AggType } from './nodes/AggNode';

/* eslint-disable @typescript-eslint/no-explicit-any */
const nodeTypes: NodeTypes = {
  tableNode: TableNode as any,
  aggNode:   AggNode   as any,
};
/* eslint-enable @typescript-eslint/no-explicit-any */

interface RelationsData {
  edges: unknown[];
  columnsByTable: Record<string, string[]>;
}

interface Props { idToken: string | null }

// ─── SQL builder ─────────────────────────────────────────────────────────────

function buildSelectSQL(nodes: Node[], edges: Edge[]): string {
  const tableNodes = nodes.filter((n) => n.type === 'tableNode');
  const aggNodes   = nodes.filter((n) => n.type === 'aggNode');

  if (tableNodes.length === 0) return '-- Add tables to the canvas to build a query';

  // Collect join conditions from edges between table handles
  // Handle IDs are: `{nodeId}__{col}__{source|target}`
  const joinConditions: Array<{ leftAlias: string; leftCol: string; rightAlias: string; rightCol: string }> = [];

  for (const edge of edges) {
    const srcParts  = edge.sourceHandle?.split('__') ?? [];
    const tgtParts  = edge.targetHandle?.split('__') ?? [];
    // sourceHandle: `{nodeId}__{col}__source`  targetHandle: `{nodeId}__{col}__target`
    if (srcParts.length >= 3 && tgtParts.length >= 3) {
      const srcNodeId = srcParts[0]!;
      const srcCol    = srcParts[1]!;
      const tgtNodeId = tgtParts[0]!;
      const tgtCol    = tgtParts[1]!;
      const srcNode   = tableNodes.find((n) => n.id === srcNodeId);
      const tgtNode   = tableNodes.find((n) => n.id === tgtNodeId);
      if (srcNode && tgtNode) {
        const srcData = srcNode.data as TableNodeData;
        const tgtData = tgtNode.data as TableNodeData;
        joinConditions.push({
          leftAlias:  srcData.alias,
          leftCol:    srcCol,
          rightAlias: tgtData.alias,
          rightCol:   tgtCol,
        });
      }
    }
  }

  // SELECT list
  const selectParts: string[] = [];
  for (const n of tableNodes) {
    const d = n.data as TableNodeData;
    for (const col of d.columns) {
      if (d.selectedCols.has(col)) {
        selectParts.push(`  ${d.alias}.\`${col}\``);
      }
    }
  }

  // Aggregations: SUM/COUNT/AVG/MAX/MIN nodes
  for (const n of aggNodes) {
    const d = n.data as AggNodeData;
    if (['SUM','COUNT','AVG','MAX','MIN'].includes(d.aggType) && d.expression) {
      selectParts.push(`  ${d.aggType}(${d.expression}) AS ${d.aggType.toLowerCase()}_${d.expression.replace(/[^a-z0-9]/gi,'_')}`);
    }
  }

  if (selectParts.length === 0) selectParts.push('  *');

  // FROM + JOINs
  const [firstTable, ...restTables] = tableNodes;
  const firstData = firstTable!.data as TableNodeData;
  let fromClause = `FROM \`${firstData.tableName}\` AS ${firstData.alias}`;

  for (const t of restTables) {
    const d = t.data as TableNodeData;
    const jc = joinConditions.find(
      (j) => (j.leftAlias === d.alias || j.rightAlias === d.alias)
    );
    if (jc) {
      fromClause += `\nLEFT JOIN \`${d.tableName}\` AS ${d.alias} ON ${jc.leftAlias}.\`${jc.leftCol}\` = ${jc.rightAlias}.\`${jc.rightCol}\``;
    } else {
      fromClause += `\nCROSS JOIN \`${d.tableName}\` AS ${d.alias}`;
    }
  }

  // WHERE
  const whereClauses = aggNodes
    .filter((n) => (n.data as AggNodeData).aggType === 'WHERE' && (n.data as AggNodeData).expression)
    .map((n) => (n.data as AggNodeData).expression);
  const whereClause = whereClauses.length > 0 ? `\nWHERE ${whereClauses.join('\n  AND ')}` : '';

  // GROUP BY
  const groupByClauses = aggNodes
    .filter((n) => (n.data as AggNodeData).aggType === 'GROUP_BY' && (n.data as AggNodeData).expression)
    .map((n) => (n.data as AggNodeData).expression);
  const groupByClause = groupByClauses.length > 0 ? `\nGROUP BY ${groupByClauses.join(', ')}` : '';

  return `SELECT\n${selectParts.join(',\n')}\n${fromClause}${whereClause}${groupByClause}`;
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function QueryCanvas({ idToken }: Props) {
  const [relations,    setRelations]    = useState<RelationsData | null>(null);
  const [relLoading,   setRelLoading]   = useState(false);
  const [search,       setSearch]       = useState('');
  const [nodes,        setNodes,        onNodesChange] = useNodesState<Node>([]);
  const [edges,        setEdges,        onEdgesChange] = useEdgesState<Edge>([]);
  const [showPreview,  setShowPreview]  = useState(false);
  const [targetTable,  setTargetTable]  = useState('');
  const [running,      setRunning]      = useState(false);
  const [runResult,    setRunResult]    = useState<{ table: string; rowCount: number } | null>(null);
  const [runError,     setRunError]     = useState<string | null>(null);
  const nodeCount = useRef(0);

  const authHeader: Record<string, string> = idToken ? { Authorization: `Bearer ${idToken}` } : {};

  // Load relations on mount
  const loadRelations = useCallback(async () => {
    if (relations || relLoading || !idToken) return;
    setRelLoading(true);
    try {
      const res  = await fetch('/api/hatchdb/relations', { headers: authHeader });
      const data = await res.json() as RelationsData;
      setRelations(data);
    } finally {
      setRelLoading(false);
    }
  }, [relations, relLoading, idToken]); // eslint-disable-line react-hooks/exhaustive-deps

  // Trigger load on first render
  useEffect(() => { loadRelations(); }, [loadRelations]);

  const onConnect = useCallback((connection: Connection) => {
    const marker: EdgeMarkerType = { type: 'arrowclosed' };
    setEdges((eds) => addEdge({
      ...connection,
      animated: true,
      style:    { stroke: '#6366f1', strokeWidth: 2 },
      markerEnd: marker,
    }, eds));
  }, [setEdges]);

  function addTableNode(tableName: string) {
    if (!relations) return;
    nodeCount.current += 1;
    const alias = `t${nodeCount.current}`;
    const x = 80 + ((nodeCount.current - 1) % 3) * 300;
    const y = 80 + Math.floor((nodeCount.current - 1) / 3) * 350;
    const data: TableNodeData = {
      tableName,
      columns: relations.columnsByTable[tableName] ?? [],
      selectedCols: new Set<string>(),
      alias,
    };
    setNodes((nds) => [...nds, {
      id:       uuidv4(),
      type:     'tableNode',
      position: { x, y },
      data:     data as any, // eslint-disable-line @typescript-eslint/no-explicit-any
    }]);
  }

  function addAggNode() {
    nodeCount.current += 1;
    const data: AggNodeData = { aggType: 'SUM', expression: '' };
    setNodes((nds) => [...nds, {
      id:       uuidv4(),
      type:     'aggNode',
      position: { x: 500, y: 80 + (nodeCount.current % 5) * 80 },
      data:     data as any, // eslint-disable-line @typescript-eslint/no-explicit-any
    }]);
  }

  async function runAndSave() {
    if (!targetTable || running) return;
    if (!/^[A-Z0-9_]{1,64}$/i.test(targetTable)) {
      setRunError('Table name must be letters, numbers, underscores only (max 64 chars)');
      return;
    }
    setRunning(true);
    setRunResult(null);
    setRunError(null);
    try {
      const sql = buildSelectSQL(nodes, edges);
      const res  = await fetch('/api/hatchdb/canvas-run', {
        method:  'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body:    JSON.stringify({ sql, targetTable: targetTable.toUpperCase() }),
      });
      const data = await res.json() as { ok?: boolean; table?: string; rowCount?: number; message?: string };
      if (!res.ok) throw new Error(data.message ?? 'Failed');
      setRunResult({ table: data.table!, rowCount: data.rowCount ?? 0 });
    } catch (err) {
      setRunError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  const sql = buildSelectSQL(nodes, edges);

  const filteredTables = relations
    ? Object.keys(relations.columnsByTable).sort().filter((t) =>
        t.toLowerCase().includes(search.toLowerCase())
      )
    : [];

  return (
    <div className="flex h-full overflow-hidden">
      {/* ── Left sidebar: table picker ──────────────────────────── */}
      <div className="w-56 shrink-0 border-r border-gray-200 bg-gray-50 flex flex-col">
        <div className="p-3 border-b border-gray-200">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Tables</p>
          <div className="relative">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search…"
              className="w-full pl-6 pr-2 py-1 text-xs border border-gray-200 rounded bg-white focus:outline-none focus:ring-1 focus:ring-brand-400"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-1">
          {relLoading && (
            <div className="flex items-center gap-2 px-3 py-3 text-xs text-gray-400">
              <Loader2 size={12} className="animate-spin" /> Loading…
            </div>
          )}
          {filteredTables.map((t) => (
            <button
              key={t}
              onClick={() => addTableNode(t)}
              className="w-full text-left px-3 py-1.5 text-xs font-mono text-gray-700 hover:bg-brand-50 hover:text-brand-700 transition-colors truncate"
              title={`Click to add ${t} to canvas`}
            >
              {t}
            </button>
          ))}
          {!relLoading && filteredTables.length === 0 && (
            <p className="text-xs text-gray-400 italic px-3 py-3">No tables found</p>
          )}
        </div>
      </div>

      {/* ── Canvas area ─────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Toolbar */}
        <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-200 bg-white flex-wrap">
          <button
            onClick={addAggNode}
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200 rounded hover:bg-amber-100 transition-colors"
          >
            <Plus size={12} /> Aggregation
          </button>

          <button
            onClick={() => setShowPreview(true)}
            disabled={nodes.filter((n) => n.type === 'tableNode').length === 0}
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium bg-white border border-gray-300 text-gray-700 rounded hover:bg-gray-50 disabled:opacity-40 transition-colors"
          >
            <Eye size={12} /> Preview SQL
          </button>

          <div className="flex-1" />

          {/* Target table name + run button */}
          <input
            value={targetTable}
            onChange={(e) => setTargetTable(e.target.value.replace(/[^A-Z0-9_]/gi, '_').toUpperCase())}
            placeholder="TARGET_TABLE_NAME"
            className="font-mono text-xs border border-gray-200 rounded px-2 py-1 w-44 focus:outline-none focus:ring-1 focus:ring-brand-400 uppercase"
          />
          <button
            onClick={runAndSave}
            disabled={running || !targetTable || nodes.filter((n) => n.type === 'tableNode').length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-brand-600 text-white rounded hover:bg-brand-700 disabled:opacity-40 transition-colors"
          >
            {running
              ? <><Loader2 size={12} className="animate-spin" /> Saving…</>
              : <><Play size={12} /> Run & Save to HANA</>}
          </button>

          {/* Result / error inline */}
          {runResult && (
            <div className="flex items-center gap-1.5 text-xs text-green-700 bg-green-50 border border-green-200 rounded px-2 py-1">
              <CheckCircle2 size={12} />
              Saved as <span className="font-mono font-semibold">"HATCH"."{runResult.table}"</span>
              · {runResult.rowCount.toLocaleString()} rows
            </div>
          )}
          {runError && (
            <div className="flex items-center gap-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1 max-w-xs">
              <AlertCircle size={12} className="shrink-0" />
              <span className="truncate">{runError}</span>
              <button onClick={() => setRunError(null)}><X size={11} /></button>
            </div>
          )}
        </div>

        {/* React Flow canvas */}
        <div className="flex-1">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            nodeTypes={nodeTypes}
            fitView
            deleteKeyCode="Delete"
          >
            <Background gap={16} color="#e5e7eb" />
            <Controls />
            <MiniMap nodeColor={() => '#6366f1'} maskColor="rgba(243,244,246,0.8)" />
          </ReactFlow>
        </div>
      </div>

      {/* ── SQL Preview modal ────────────────────────────────────── */}
      {showPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-2xl w-[700px] max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200">
              <h3 className="font-semibold text-gray-800 text-sm">Generated SQL</h3>
              <button onClick={() => setShowPreview(false)} className="text-gray-400 hover:text-gray-700"><X size={16} /></button>
            </div>
            <div className="flex-1 overflow-auto p-5">
              <pre className="text-xs font-mono text-gray-700 bg-gray-50 rounded-lg p-4 whitespace-pre-wrap leading-relaxed border border-gray-200">
                {sql}
              </pre>
            </div>
            <div className="px-5 py-3 border-t border-gray-100 flex justify-end">
              <button
                onClick={() => { navigator.clipboard.writeText(sql); }}
                className="px-3 py-1.5 text-xs font-medium text-brand-700 border border-brand-300 rounded hover:bg-brand-50"
              >
                Copy SQL
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
