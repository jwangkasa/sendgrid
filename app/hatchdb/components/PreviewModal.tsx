'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { XIcon, ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon, SearchIcon, ArrowUpIcon, ArrowDownIcon, DownloadIcon } from 'lucide-react';

interface PreviewResponse {
  columns: string[];
  rows:    string[][];
  total:   number;
  offset:  number;
  limit:   number;
  error?:  string;
}

interface Props {
  db:        string;
  table:     string;
  rowCount:  number | null;
  idToken:   string;
  onClose:   () => void;
}

const PAGE_SIZE = 100;

type SortDir = 'asc' | 'desc' | null;

export default function PreviewModal({ db, table, rowCount, idToken, onClose }: Props) {
  const [page,        setPage]        = useState(0);
  const [data,        setData]        = useState<PreviewResponse | null>(null);
  const [loading,     setLoading]     = useState(true);
  const [search,      setSearch]      = useState('');
  const [sortCol,     setSortCol]     = useState<string | null>(null);
  const [sortDir,     setSortDir]     = useState<SortDir>(null);
  const [colWidths,   setColWidths]   = useState<Record<string, number>>({});
  const resizingRef = useRef<{ col: string; startX: number; startW: number } | null>(null);

  const offset = page * PAGE_SIZE;

  // Fetch page from API
  const fetchPage = useCallback(async (pg: number) => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/hatchdb/preview?db=${encodeURIComponent(db)}&table=${encodeURIComponent(table)}&limit=${PAGE_SIZE}&offset=${pg * PAGE_SIZE}`,
        { headers: { Authorization: `Bearer ${idToken}` } }
      );
      const json = await res.json() as PreviewResponse;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [db, table, idToken]);

  useEffect(() => { fetchPage(page); }, [fetchPage, page]);

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  // Column resize drag
  const startResize = useCallback((col: string, e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = colWidths[col] ?? 160;
    resizingRef.current = { col, startX, startW };

    const onMove = (ev: MouseEvent) => {
      if (!resizingRef.current) return;
      const delta = ev.clientX - resizingRef.current.startX;
      setColWidths((prev) => ({
        ...prev,
        [resizingRef.current!.col]: Math.max(60, resizingRef.current!.startW + delta),
      }));
    };
    const onUp = () => {
      resizingRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [colWidths]);

  // Sort
  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((d) => d === 'asc' ? 'desc' : d === 'desc' ? null : 'asc');
      if (sortDir === 'desc') setSortCol(null);
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  };

  // Filter + sort rows client-side (within the fetched page)
  const columns = data?.columns ?? [];
  let rows = data?.rows ?? [];

  if (search.trim()) {
    const q = search.toLowerCase();
    rows = rows.filter((r) => r.some((c) => c.toLowerCase().includes(q)));
  }

  if (sortCol && sortDir) {
    const ci = columns.indexOf(sortCol);
    if (ci >= 0) {
      rows = [...rows].sort((a, b) => {
        const av = a[ci] ?? '', bv = b[ci] ?? '';
        const an = parseFloat(av), bn = parseFloat(bv);
        const cmp = !isNaN(an) && !isNaN(bn) ? an - bn : av.localeCompare(bv);
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
  }

  const total      = data?.total ?? rowCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // CSV export of current page
  const exportCsv = () => {
    const header = columns.join(',');
    const body   = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob   = new Blob([header + '\n' + body], { type: 'text/csv' });
    const url    = URL.createObjectURL(blob);
    const a      = document.createElement('a');
    a.href = url; a.download = `${table}_page${page + 1}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-2xl flex flex-col w-full max-w-[95vw] h-[88vh] overflow-hidden">

        {/* ── Header ── */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-mono font-semibold text-gray-900 truncate">{table}</span>
            <span className="text-xs text-gray-400 shrink-0">{total.toLocaleString()} rows · {columns.length} cols</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {/* Search */}
            <div className="relative">
              <SearchIcon size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter this page…"
                className="pl-7 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg bg-gray-50 focus:outline-none focus:border-brand-400 w-44"
              />
            </div>
            {/* Export */}
            <button
              onClick={exportCsv}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50"
            >
              <DownloadIcon size={12} />
              CSV
            </button>
            {/* Close */}
            <button
              onClick={onClose}
              className="flex items-center justify-center w-7 h-7 rounded-lg hover:bg-gray-100 text-gray-500"
              title="Close (Esc)"
            >
              <XIcon size={16} />
            </button>
          </div>
        </div>

        {/* ── Grid ── */}
        <div className="flex-1 overflow-auto relative">
          {loading && (
            <div className="absolute inset-0 bg-white/70 flex items-center justify-center z-10">
              <div className="text-sm text-gray-500">Loading…</div>
            </div>
          )}

          {data?.error ? (
            <div className="p-6 text-sm text-red-500">{data.error}</div>
          ) : columns.length === 0 && !loading ? (
            <div className="p-6 text-sm text-gray-400 text-center">No data returned.</div>
          ) : (
            <table className="text-xs border-collapse w-max min-w-full">
              {/* Sticky header */}
              <thead className="sticky top-0 z-10">
                <tr>
                  {/* Row number gutter */}
                  <th className="bg-gray-100 border-b border-r border-gray-200 px-2 py-2 text-gray-400 font-normal text-right w-10 select-none">
                    #
                  </th>
                  {columns.map((col) => {
                    const w = colWidths[col] ?? 160;
                    const isSorted = sortCol === col;
                    return (
                      <th
                        key={col}
                        style={{ width: w, minWidth: w, maxWidth: w }}
                        className="bg-gray-100 border-b border-r border-gray-200 px-0 py-0 select-none group relative"
                      >
                        <button
                          onClick={() => handleSort(col)}
                          className="flex items-center gap-1 w-full px-3 py-2 hover:bg-gray-200 font-semibold text-gray-700 text-left"
                        >
                          <span className="truncate flex-1">{col}</span>
                          {isSorted && sortDir === 'asc'  && <ArrowUpIcon size={11} className="text-brand-600 shrink-0" />}
                          {isSorted && sortDir === 'desc' && <ArrowDownIcon size={11} className="text-brand-600 shrink-0" />}
                          {!isSorted && <ArrowUpIcon size={11} className="text-gray-300 shrink-0 opacity-0 group-hover:opacity-100" />}
                        </button>
                        {/* Resize handle */}
                        <div
                          onMouseDown={(e) => startResize(col, e)}
                          className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-brand-400 opacity-0 group-hover:opacity-100 transition-opacity"
                        />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, ri) => (
                  <tr
                    key={ri}
                    className={`border-b border-gray-100 hover:bg-brand-50 ${ri % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}`}
                  >
                    <td className="px-2 py-1.5 text-gray-300 text-right border-r border-gray-100 select-none">
                      {offset + ri + 1}
                    </td>
                    {columns.map((col, ci) => {
                      const val  = row[ci] ?? '';
                      const w    = colWidths[col] ?? 160;
                      const isNull = val === '' || val === 'NULL';
                      return (
                        <td
                          key={col}
                          style={{ width: w, minWidth: w, maxWidth: w }}
                          className="px-3 py-1.5 border-r border-gray-100 overflow-hidden"
                          title={val}
                        >
                          {isNull ? (
                            <span className="text-gray-300 italic">null</span>
                          ) : (
                            <span className="block truncate text-gray-700">{val}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* ── Pagination footer ── */}
        <div className="flex items-center justify-between px-5 py-2.5 border-t border-gray-200 bg-gray-50 shrink-0 text-xs text-gray-600">
          <span>
            {rows.length > 0
              ? `Showing ${offset + 1}–${Math.min(offset + rows.length, total)} of ${total.toLocaleString()} rows`
              : 'No rows'}
            {search && ` (filtered)`}
          </span>
          <div className="flex items-center gap-1">
            <button onClick={() => setPage(0)}             disabled={page === 0}             className="p-1.5 rounded hover:bg-gray-200 disabled:opacity-30"><ChevronsLeftIcon  size={14} /></button>
            <button onClick={() => setPage((p) => p - 1)} disabled={page === 0}             className="p-1.5 rounded hover:bg-gray-200 disabled:opacity-30"><ChevronLeftIcon   size={14} /></button>
            <span className="px-3 py-1 bg-white border border-gray-200 rounded text-xs">
              Page {page + 1} / {totalPages}
            </span>
            <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages - 1} className="p-1.5 rounded hover:bg-gray-200 disabled:opacity-30"><ChevronRightIcon  size={14} /></button>
            <button onClick={() => setPage(totalPages - 1)} disabled={page >= totalPages - 1} className="p-1.5 rounded hover:bg-gray-200 disabled:opacity-30"><ChevronsRightIcon size={14} /></button>
            <span className="ml-3 text-gray-400">100 rows / page</span>
          </div>
        </div>
      </div>
    </div>
  );
}
