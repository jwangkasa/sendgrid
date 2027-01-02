'use client';

import { Handle, Position, useReactFlow } from '@xyflow/react';
import { X, GripVertical } from 'lucide-react';

export interface TableNodeData {
  tableName: string;
  columns: string[];
  selectedCols: Set<string>;
  alias: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function TableNode({ id, data }: { id: string; data: any }) {
  const { setNodes } = useReactFlow();
  const d = data as TableNodeData;

  function toggleCol(col: string) {
    setNodes((nodes) =>
      nodes.map((n) => {
        if (n.id !== id) return n;
        const next = new Set(d.selectedCols);
        if (next.has(col)) next.delete(col); else next.add(col);
        return { ...n, data: { ...n.data, selectedCols: next } };
      })
    );
  }

  function removeNode() {
    setNodes((nodes) => nodes.filter((n) => n.id !== id));
  }

  return (
    <div className="bg-white border-2 border-brand-400 rounded-lg shadow-lg min-w-[220px] max-w-[260px] text-xs select-none">
      {/* Header */}
      <div className="flex items-center gap-1.5 px-2 py-1.5 bg-brand-50 border-b border-brand-200 rounded-t-lg cursor-grab active:cursor-grabbing">
        <GripVertical size={12} className="text-brand-300 shrink-0" />
        <span className="font-mono font-bold text-brand-800 truncate flex-1" title={d.tableName}>{d.tableName}</span>
        <span className="text-brand-400 font-normal ml-1 shrink-0">({d.alias})</span>
        <button onClick={removeNode} className="ml-1 text-gray-400 hover:text-red-500 shrink-0">
          <X size={12} />
        </button>
      </div>

      {/* Columns */}
      <div className="max-h-64 overflow-y-auto py-1">
        {d.columns.map((col) => {
          const handleId = `${id}__${col}`;
          return (
            <div key={col} className="relative flex items-center gap-1.5 px-2 py-0.5 hover:bg-gray-50 group">
              {/* Left handle (join target) */}
              <Handle
                type="target"
                position={Position.Left}
                id={`${handleId}__target`}
                style={{ left: -6, top: '50%', transform: 'translateY(-50%)', width: 10, height: 10, background: '#6366f1', border: '2px solid white' }}
              />

              <input
                type="checkbox"
                checked={d.selectedCols.has(col)}
                onChange={() => toggleCol(col)}
                className="accent-brand-600 shrink-0 cursor-pointer"
              />
              <span className={`font-mono truncate flex-1 ${d.selectedCols.has(col) ? 'text-brand-700 font-medium' : 'text-gray-600'}`}>
                {col}
              </span>

              {/* Right handle (join source) */}
              <Handle
                type="source"
                position={Position.Right}
                id={`${handleId}__source`}
                style={{ right: -6, top: '50%', transform: 'translateY(-50%)', width: 10, height: 10, background: '#6366f1', border: '2px solid white' }}
              />
            </div>
          );
        })}
      </div>

      {/* Footer: select-all shortcut */}
      <div className="px-2 py-1 border-t border-gray-100 flex items-center justify-between">
        <button
          onClick={() => setNodes((nodes) => nodes.map((n) => {
            if (n.id !== id) return n;
            const all = new Set(d.columns);
            const allSelected = d.columns.every((c) => d.selectedCols.has(c));
            return { ...n, data: { ...n.data, selectedCols: allSelected ? new Set() : all } };
          }))}
          className="text-xs text-brand-500 hover:text-brand-700"
        >
          {d.columns.every((c) => d.selectedCols.has(c)) ? 'Deselect all' : 'Select all'}
        </button>
        <span className="text-gray-400">{d.selectedCols.size}/{d.columns.length}</span>
      </div>
    </div>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */
