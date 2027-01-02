'use client';

import { Handle, Position, useReactFlow } from '@xyflow/react';
import { X } from 'lucide-react';

export type AggType = 'SUM' | 'COUNT' | 'AVG' | 'MAX' | 'MIN' | 'GROUP_BY' | 'WHERE';

export interface AggNodeData {
  aggType: AggType;
  expression: string;
  joinType?: 'INNER' | 'LEFT' | 'RIGHT';
}

const AGG_COLORS: Record<AggType, string> = {
  SUM:      'bg-emerald-50 border-emerald-400',
  COUNT:    'bg-sky-50 border-sky-400',
  AVG:      'bg-violet-50 border-violet-400',
  MAX:      'bg-orange-50 border-orange-400',
  MIN:      'bg-pink-50 border-pink-400',
  GROUP_BY: 'bg-amber-50 border-amber-400',
  WHERE:    'bg-rose-50 border-rose-400',
};

const AGG_LABEL: Record<AggType, string> = {
  SUM: 'SUM', COUNT: 'COUNT', AVG: 'AVG', MAX: 'MAX', MIN: 'MIN',
  GROUP_BY: 'GROUP BY', WHERE: 'WHERE',
};

/* eslint-disable @typescript-eslint/no-explicit-any */
export function AggNode({ id, data }: { id: string; data: any }) {
  const { setNodes } = useReactFlow();
  const d = data as AggNodeData;

  function update(patch: Partial<AggNodeData>) {
    setNodes((nodes) => nodes.map((n) =>
      n.id === id ? { ...n, data: { ...n.data, ...patch } } : n
    ));
  }

  function removeNode() {
    setNodes((nodes) => nodes.filter((n) => n.id !== id));
  }

  const colorCls = AGG_COLORS[d.aggType] ?? 'bg-gray-50 border-gray-300';

  return (
    <div className={`border-2 rounded-lg shadow min-w-[180px] max-w-[220px] text-xs select-none ${colorCls}`}>
      <Handle
        type="target"
        position={Position.Left}
        id={`${id}__in`}
        style={{ left: -6, width: 10, height: 10, background: '#6366f1', border: '2px solid white' }}
      />
      <Handle
        type="source"
        position={Position.Right}
        id={`${id}__out`}
        style={{ right: -6, width: 10, height: 10, background: '#6366f1', border: '2px solid white' }}
      />

      {/* Header */}
      <div className="flex items-center gap-1.5 px-2 py-1.5 border-b border-current border-opacity-20">
        <select
          value={d.aggType}
          onChange={(e) => update({ aggType: e.target.value as AggType, expression: '' })}
          className="flex-1 font-bold bg-transparent border-0 outline-none text-xs cursor-pointer"
        >
          {(Object.keys(AGG_LABEL) as AggType[]).map((t) => (
            <option key={t} value={t}>{AGG_LABEL[t]}</option>
          ))}
        </select>
        <button onClick={removeNode} className="text-gray-400 hover:text-red-500 shrink-0"><X size={12} /></button>
      </div>

      {/* Body */}
      <div className="px-2 py-1.5 space-y-1">
        {(d.aggType === 'SUM' || d.aggType === 'COUNT' || d.aggType === 'AVG' || d.aggType === 'MAX' || d.aggType === 'MIN') && (
          <input
            value={d.expression}
            onChange={(e) => update({ expression: e.target.value })}
            placeholder="column or expression…"
            className="w-full border border-gray-200 rounded px-1.5 py-1 text-xs font-mono bg-white focus:outline-none focus:ring-1 focus:ring-brand-400"
          />
        )}
        {d.aggType === 'GROUP_BY' && (
          <input
            value={d.expression}
            onChange={(e) => update({ expression: e.target.value })}
            placeholder="col1, col2…"
            className="w-full border border-gray-200 rounded px-1.5 py-1 text-xs font-mono bg-white focus:outline-none focus:ring-1 focus:ring-brand-400"
          />
        )}
        {d.aggType === 'WHERE' && (
          <input
            value={d.expression}
            onChange={(e) => update({ expression: e.target.value })}
            placeholder="condition e.g. status = 'active'"
            className="w-full border border-gray-200 rounded px-1.5 py-1 text-xs font-mono bg-white focus:outline-none focus:ring-1 focus:ring-brand-400"
          />
        )}
      </div>
    </div>
  );
}
/* eslint-enable @typescript-eslint/no-explicit-any */
