'use client';

import { useMemo, useState, useCallback, useRef, useEffect } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  createColumnHelper,
  flexRender,
  type RowSelectionState,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import type { VendorRow } from '@/app/api/vendors/route';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  PencilIcon,
  SaveIcon,
  XIcon,
  LoaderIcon,
  PlusIcon,
  MoreVerticalIcon,
  FunnelIcon,
  Columns3Icon,
  ChevronDownIcon,
  ChevronUpIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  GripVerticalIcon,
  SlidersHorizontalIcon,
} from 'lucide-react';
import type { VendorFilters } from '@/app/vendors/page';

// ─── Types ────────────────────────────────────────────────────────────────────

type EditableField = keyof Omit<VendorRow, 'LAST_MODIFIED'>;
type DraftRow = Record<EditableField, string>;

interface EditState {
  rowKey:  string;
  draft:   DraftRow;
  saving:  boolean;
  error:   string | null;
}

// ─── Editable fields config ───────────────────────────────────────────────────

const EDITABLE_FIELDS: { field: EditableField; label: string; width: number; mono?: boolean }[] = [
  { field: 'First Name',           label: 'First Name',   width: 120 },
  { field: 'Last Name',            label: 'Last Name',    width: 120 },
  { field: 'Title',                label: 'Title',        width: 130 },
  { field: 'Company Name',         label: 'Company',      width: 160 },
  { field: 'Email',                label: 'Email',        width: 200, mono: true },
  { field: 'Corporate Phone',      label: 'Phone',        width: 130 },
  { field: 'category',             label: 'Category',     width: 120 },
  { field: 'Industry',             label: 'Industry',     width: 140 },
];

// Column IDs that map to filter keys
const COL_FILTER_MAP: Partial<Record<string, keyof VendorFilters>> = {
  'First Name': 'search',
  'Last Name':  'search',
  'Email':      'search',
  'Company Name': 'search',
  category:     'category',
  Industry:     'industry',
};

// Default hidden columns
const DEFAULT_HIDDEN: VisibilityState = {
  Title:                    false,
  'Corporate Phone':        false,
  Industry:                 false,
  Website:                  false,
  'Company Linkedin Url':   false,
  'Company Address':        false,
  'Personal LinkedIn':      false,
  'Industry/Service':       false,
  'Personal LinkedIn Url':  false,
  LAST_MODIFIED:            false,
};

// Column group definitions for the sidebar
const COLUMN_GROUPS = [
  {
    label: 'Vendor',
    cols: ['First Name', 'Last Name', 'Title'],
  },
  {
    label: 'Contact',
    cols: ['Email', 'Corporate Phone'],
  },
  {
    label: 'Company',
    cols: ['Company Name', 'category', 'Industry'],
  },
  {
    label: 'Extra',
    cols: ['Website', 'Company Linkedin Url', 'Company Address', 'Personal LinkedIn', 'Industry/Service', 'Personal LinkedIn Url'],
  },
  {
    label: 'Date',
    cols: ['LAST_MODIFIED'],
  },
];

// ─── Add Vendor Modal ─────────────────────────────────────────────────────────

const EMPTY_FORM = {
  'First Name': '', 'Last Name': '', 'Title': '', 'Company Name': '',
  'Email': '', 'Corporate Phone': '', 'Industry': '', 'Website': '',
  'Company Linkedin Url': '', 'Company Address': '', 'category': '',
  'Personal LinkedIn': '', 'Industry/Service': '', 'Personal LinkedIn Url': '',
} as const;

type AddForm = typeof EMPTY_FORM & Record<string, string>;

const ADD_FIELDS: { field: keyof typeof EMPTY_FORM; label: string; required?: boolean; mono?: boolean }[] = [
  { field: 'First Name',           label: 'First Name' },
  { field: 'Last Name',            label: 'Last Name' },
  { field: 'Email',                label: 'Email',         required: true, mono: true },
  { field: 'Company Name',         label: 'Company' },
  { field: 'Title',                label: 'Title' },
  { field: 'Corporate Phone',      label: 'Phone' },
  { field: 'category',             label: 'Category' },
  { field: 'Industry',             label: 'Industry' },
  { field: 'Website',              label: 'Website',       mono: true },
  { field: 'Company Address',      label: 'Company Address' },
  { field: 'Company Linkedin Url', label: 'Company LinkedIn URL', mono: true },
  { field: 'Personal LinkedIn',    label: 'Personal LinkedIn' },
  { field: 'Industry/Service',     label: 'Industry / Service' },
  { field: 'Personal LinkedIn Url',label: 'Personal LinkedIn URL', mono: true },
];

interface AddVendorModalProps {
  idToken: string | null;
  onSaved: () => void;
  onClose: () => void;
}

function AddVendorModal({ idToken, onSaved, onClose }: AddVendorModalProps) {
  const [form,   setForm]   = useState<AddForm>({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState<string | null>(null);

  const update = (field: string, value: string) =>
    setForm((prev) => ({ ...prev, [field]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idToken) return;
    if (!form['Email'].trim()) { setError('Email is required.'); return; }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/vendors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ message: res.statusText }));
        throw new Error(body.message ?? 'Save failed');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 className="text-base font-semibold text-gray-900">Add New Vendor</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors">
            <XIcon className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {ADD_FIELDS.map(({ field, label, required, mono }) => (
              <div key={field} className={`flex flex-col gap-1 ${field === 'Company Address' ? 'sm:col-span-2' : ''}`}>
                <label className="text-xs font-medium text-gray-600">
                  {label}{required && <span className="text-red-500 ml-0.5">*</span>}
                </label>
                <input
                  type={field === 'Email' ? 'email' : 'text'}
                  value={form[field]}
                  onChange={(e) => update(field, e.target.value)}
                  required={required}
                  className={`px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm text-gray-900
                             placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500
                             focus:border-brand-500 transition-colors ${mono ? 'font-mono' : ''}`}
                />
              </div>
            ))}
          </div>
          {error && (
            <div className="mt-4 flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              <XIcon className="w-3.5 h-3.5 flex-shrink-0" />{error}
            </div>
          )}
        </form>
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-200">
          <button type="button" onClick={onClose} disabled={saving}
            className="px-4 py-2 rounded-lg border border-gray-300 text-gray-500 hover:text-gray-900 hover:border-gray-400 text-sm transition-colors disabled:opacity-50">
            Cancel
          </button>
          <button onClick={handleSubmit} disabled={saving || !form['Email'].trim()}
            className="flex items-center gap-2 px-5 py-2 rounded-lg bg-brand-600 hover:bg-brand-500
                       disabled:bg-gray-200 disabled:text-gray-400 text-white text-sm font-semibold
                       transition-colors shadow-sm disabled:shadow-none disabled:cursor-not-allowed">
            {saving ? <LoaderIcon className="w-3.5 h-3.5 animate-spin" /> : <PlusIcon className="w-3.5 h-3.5" />}
            {saving ? 'Saving…' : 'Add Vendor'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Column header menu ───────────────────────────────────────────────────────

interface ColMenuProps {
  colId:    string;
  open:     boolean;
  onSort:   (dir: 'asc' | 'desc') => void;
  onHide:   () => void;
  onClose:  () => void;
}

function ColMenu({ open, onSort, onHide, onClose }: ColMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div ref={ref}
      className="absolute top-full right-0 mt-1 z-50 w-40 bg-white border border-gray-200
                 rounded-lg shadow-lg py-1 text-xs">
      <button onClick={() => { onSort('asc'); onClose(); }}
        className="flex items-center gap-2 w-full px-3 py-1.5 hover:bg-gray-50 text-gray-700">
        <ArrowUpIcon className="w-3 h-3" /> Sort A → Z
      </button>
      <button onClick={() => { onSort('desc'); onClose(); }}
        className="flex items-center gap-2 w-full px-3 py-1.5 hover:bg-gray-50 text-gray-700">
        <ArrowDownIcon className="w-3 h-3" /> Sort Z → A
      </button>
      <div className="border-t border-gray-100 my-1" />
      <button onClick={() => { onHide(); onClose(); }}
        className="flex items-center gap-2 w-full px-3 py-1.5 hover:bg-gray-50 text-gray-700">
        <XIcon className="w-3 h-3" /> Hide Column
      </button>
    </div>
  );
}

// ─── Column helper ────────────────────────────────────────────────────────────

const columnHelper = createColumnHelper<VendorRow & { __rowKey: string }>();

// ─── Main component ───────────────────────────────────────────────────────────

interface VendorTableProps {
  vendors:       VendorRow[];
  total:         number;
  page:          number;
  pageSize:      number;
  pageCount:     number;
  globalFilter:  string;
  rowSelection:  RowSelectionState;
  idToken:       string | null;
  filters:       VendorFilters;
  filterOptions: { categories: string[]; industries: string[] };
  onPageChange:          (page: number) => void;
  onFilterChange:        (value: string) => void;
  onFiltersChange:       (next: Partial<VendorFilters>) => void;
  onClearFilters:        () => void;
  onRowSelectionChange:  (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => void;
  onSaved:               () => void;
}

export function VendorTable({
  vendors,
  total,
  page,
  pageSize,
  pageCount,
  globalFilter,
  rowSelection,
  idToken,
  filters,
  filterOptions,
  onPageChange,
  onFilterChange,
  onFiltersChange,
  onClearFilters,
  onRowSelectionChange,
  onSaved,
}: VendorTableProps) {
  const [editState,       setEditState]       = useState<EditState | null>(null);
  const [showAddModal,    setShowAddModal]     = useState(false);
  const [sidebarOpen,     setSidebarOpen]      = useState(false);
  const [filtersExpanded, setFiltersExpanded]  = useState(false);
  const [openMenuColId,   setOpenMenuColId]    = useState<string | null>(null);
  const [sorting,         setSorting]          = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(DEFAULT_HIDDEN);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const data = useMemo(
    () => vendors.map((v, i) => ({ ...v, __rowKey: `${(page - 1) * pageSize + i}` })),
    [vendors, page, pageSize]
  );

  // ── Edit handlers ─────────────────────────────────────────────────────────

  const startEdit = useCallback((rowKey: string, vendor: VendorRow) => {
    const draft = {} as DraftRow;
    for (const { field } of EDITABLE_FIELDS) draft[field] = vendor[field] ?? '';
    setEditState({ rowKey, draft, saving: false, error: null });
    setTimeout(() => firstInputRef.current?.focus(), 0);
  }, []);

  const cancelEdit = useCallback(() => setEditState(null), []);

  const updateDraft = useCallback((field: EditableField, value: string) => {
    setEditState((prev) => prev ? { ...prev, draft: { ...prev.draft, [field]: value } } : prev);
  }, []);

  const saveEdit = useCallback(async () => {
    if (!editState || !idToken) return;
    const localIndex   = parseInt(editState.rowKey) - (page - 1) * pageSize;
    const original     = vendors[localIndex];
    if (!original) return;
    const originalEmail = original['Email'];
    if (!originalEmail) {
      setEditState((p) => p ? { ...p, error: 'Row has no Email — cannot identify record to update.' } : p);
      return;
    }
    setEditState((p) => p ? { ...p, saving: true, error: null } : p);
    try {
      const res = await fetch('/api/vendors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ email: originalEmail, fields: editState.draft }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ message: res.statusText }));
        throw new Error(body.message ?? 'Save failed');
      }
      setEditState(null);
      onSaved();
    } catch (err) {
      setEditState((p) =>
        p ? { ...p, saving: false, error: err instanceof Error ? err.message : 'Save failed' } : p
      );
    }
  }, [editState, idToken, vendors, page, pageSize, onSaved]);

  // ── Build columns ─────────────────────────────────────────────────────────

  const makeDataCol = useCallback((
    field: EditableField,
    label: string,
    width: number,
    mono = false,
    colIndex = 0,
  ) => columnHelper.accessor(field, {
    id: field,
    header: label,
    cell: ({ row, getValue }) => {
      const rowKey    = row.original.__rowKey;
      const isEditing = editState?.rowKey === rowKey;

      if (isEditing) {
        return (
          <input
            ref={colIndex === 0 ? firstInputRef : undefined}
            value={editState.draft[field]}
            onChange={(e) => updateDraft(field, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter')  { e.preventDefault(); saveEdit(); }
              if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
            }}
            className={`w-full px-2 py-1 text-xs rounded border border-brand-400
                        bg-brand-50 text-gray-900 focus:outline-none focus:ring-1 focus:ring-brand-500
                        ${mono ? 'font-mono' : ''}`}
          />
        );
      }

      const val = getValue();
      if (field === 'category' && val) {
        return (
          <span className="inline-flex px-2 py-0.5 rounded bg-brand-50 border border-brand-200 text-brand-700 text-[11px]">
            {val}
          </span>
        );
      }
      if (field === 'Email') {
        return <span className={`font-mono text-[11px] truncate block ${!val ? 'text-gray-300 italic' : 'text-gray-600'}`}>{val || '—'}</span>;
      }
      return <span className={`text-xs truncate block ${!val ? 'text-gray-300 italic' : 'text-gray-700'}`}>{val || '—'}</span>;
    },
    size: width,
  }), [editState, saveEdit, cancelEdit, updateDraft]);

  const columns = useMemo(() => [
    // Row number
    columnHelper.display({
      id: 'rowNum',
      header: '',
      cell: ({ row }) => (
        <span className="text-[11px] text-gray-400 tabular-nums select-none">
          {(page - 1) * pageSize + row.index + 1}
        </span>
      ),
      size: 40,
      enableSorting: false,
      enableHiding: false,
    }),

    // Drag handle
    columnHelper.display({
      id: 'drag',
      header: '',
      cell: () => <GripVerticalIcon className="w-3.5 h-3.5 text-gray-300 cursor-grab" />,
      size: 32,
      enableSorting: false,
      enableHiding: false,
    }),

    // Checkbox
    columnHelper.display({
      id: 'select',
      header: ({ table }) => (
        <input type="checkbox"
          checked={table.getIsAllPageRowsSelected()}
          ref={(el) => { if (el) el.indeterminate = table.getIsSomePageRowsSelected(); }}
          onChange={table.getToggleAllPageRowsSelectedHandler()}
          disabled={editState !== null}
          className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600 cursor-pointer disabled:opacity-40"
          aria-label="Select all"
        />
      ),
      cell: ({ row }) => (
        <input type="checkbox"
          checked={row.getIsSelected()}
          onChange={row.getToggleSelectedHandler()}
          disabled={editState !== null}
          className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600 cursor-pointer disabled:opacity-40"
          aria-label="Select row"
        />
      ),
      size: 40,
      enableSorting: false,
      enableHiding: false,
    }),

    // Actions
    columnHelper.display({
      id: 'actions',
      header: '',
      cell: ({ row }) => {
        const rowKey    = row.original.__rowKey;
        const isEditing = editState?.rowKey === rowKey;
        const anyEdit   = editState !== null;
        if (isEditing) {
          return (
            <div className="flex items-center gap-1">
              <button onClick={saveEdit} disabled={editState.saving} title="Save"
                className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold
                           bg-brand-600 hover:bg-brand-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap">
                {editState.saving ? <LoaderIcon className="w-3 h-3 animate-spin" /> : <SaveIcon className="w-3 h-3" />}
                Save
              </button>
              <button onClick={cancelEdit} disabled={editState.saving} title="Cancel"
                className="p-1 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors disabled:opacity-50">
                <XIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        }
        return (
          <button onClick={() => startEdit(rowKey, row.original)} disabled={anyEdit}
            title={anyEdit ? 'Finish editing first' : 'Edit row'}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium
                       text-gray-500 hover:text-brand-600 hover:bg-brand-50 border border-transparent
                       hover:border-brand-200 transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
            <PencilIcon className="w-3 h-3" />Edit
          </button>
        );
      },
      size: 90,
      enableSorting: false,
      enableHiding: false,
    }),

    // Grouped: Vendor
    {
      id: 'vendor-group',
      header: 'Vendor',
      columns: [
        makeDataCol('First Name', 'First Name', 120, false, 0),
        makeDataCol('Last Name',  'Last Name',  120, false, 1),
        makeDataCol('Title',      'Title',      130, false, 2),
      ],
    } as ColumnDef<VendorRow & { __rowKey: string }, unknown>,

    // Grouped: Contact
    {
      id: 'contact-group',
      header: 'Contact',
      columns: [
        makeDataCol('Email',          'Email', 200, true, 3),
        makeDataCol('Corporate Phone','Phone', 130, false, 4),
      ],
    } as ColumnDef<VendorRow & { __rowKey: string }, unknown>,

    // Grouped: Company
    {
      id: 'company-group',
      header: 'Company',
      columns: [
        makeDataCol('Company Name', 'Company',  160, false, 5),
        makeDataCol('category',     'Category', 120, false, 6),
        makeDataCol('Industry',     'Industry', 140, false, 7),
      ],
    } as ColumnDef<VendorRow & { __rowKey: string }, unknown>,

    // Last Modified (read-only, Date group)
    columnHelper.accessor('LAST_MODIFIED', {
      id: 'LAST_MODIFIED',
      header: 'Last Modified',
      cell: ({ getValue }) => {
        const raw = getValue();
        if (!raw) return <span className="text-gray-300 italic text-xs">—</span>;
        const d = new Date(raw);
        return (
          <span className="text-gray-400 text-[11px] tabular-nums whitespace-nowrap">
            {d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </span>
        );
      },
      size: 150,
      enableSorting: false,
    }),
  ], [editState, saveEdit, cancelEdit, startEdit, makeDataCol, page, pageSize]) as ColumnDef<VendorRow & { __rowKey: string }, unknown>[];

  // ── Table instance ────────────────────────────────────────────────────────

  const table = useReactTable({
    data,
    columns,
    state: {
      rowSelection,
      pagination:       { pageIndex: 0, pageSize },
      sorting,
      columnVisibility,
    },
    getRowId:               (row) => row.__rowKey,
    onRowSelectionChange:   (updater) => {
      if (editState) return;
      onRowSelectionChange(typeof updater === 'function' ? updater(rowSelection) : updater);
    },
    onSortingChange:        setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel:        getCoreRowModel(),
    getPaginationRowModel:  getPaginationRowModel(),
    getSortedRowModel:      getSortedRowModel(),
    manualPagination:       true,
    pageCount,
  });

  const selectedCount  = Object.keys(rowSelection).length;
  const anyEditing     = editState !== null;

  const activeFilterCount = [
    globalFilter,
    filters.category,
    filters.industry,
    filters.lastModifiedFrom,
    filters.lastModifiedTo,
  ].filter(Boolean).length;

  // All leaf columns (excluding un-hideable meta cols)
  const hideableLeafCols = table.getAllLeafColumns().filter(
    (c) => !['rowNum', 'drag', 'select', 'actions'].includes(c.id)
  );

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col overflow-hidden">

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-gray-200 bg-white">
        <span className="text-xs text-gray-500 font-medium">
          {total.toLocaleString()} vendors
          {selectedCount > 0 && !anyEditing && (
            <span className="ml-1.5 font-semibold text-brand-600">· {selectedCount} selected</span>
          )}
          {anyEditing && (
            <span className="ml-1.5 font-semibold text-amber-600">· editing — save or cancel to continue</span>
          )}
        </span>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setShowAddModal(true)}
            disabled={anyEditing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500
                       disabled:bg-gray-200 disabled:text-gray-400 text-white text-xs font-semibold
                       transition-colors shadow-sm disabled:shadow-none disabled:cursor-not-allowed">
            <PlusIcon className="w-3.5 h-3.5" />Add Vendor
          </button>
          <button
            onClick={() => setSidebarOpen((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors
                        ${sidebarOpen
                          ? 'bg-brand-50 border-brand-300 text-brand-700'
                          : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
            <Columns3Icon className="w-3.5 h-3.5" />Columns
            {activeFilterCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-700 text-[10px] font-bold">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Add vendor modal */}
      {showAddModal && (
        <AddVendorModal idToken={idToken} onSaved={() => { onSaved(); }} onClose={() => setShowAddModal(false)} />
      )}

      {/* Inline edit error */}
      {editState?.error && (
        <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 text-xs text-red-700 flex items-center gap-2">
          <XIcon className="w-3.5 h-3.5 flex-shrink-0" />{editState.error}
        </div>
      )}

      {/* Table + sidebar wrapper */}
      <div className="flex overflow-hidden flex-1">

        {/* Table area */}
        <div className="flex-1 overflow-auto min-w-0">

          {/* Row groups drop zone */}
          <div className="flex items-center gap-2 px-4 py-2 bg-gray-50 border-b border-dashed border-gray-300 text-[11px] text-gray-400 select-none">
            <SlidersHorizontalIcon className="w-3.5 h-3.5" />
            Drag here to set row groups
          </div>

          <table className="w-full text-xs border-collapse table-fixed">
            <thead className="sticky top-0 z-10 bg-white">
              {table.getHeaderGroups().map((headerGroup, hgIndex) => (
                <tr key={headerGroup.id}
                  className={hgIndex === 0 ? 'border-b border-gray-100' : 'border-b border-gray-200'}>
                  {headerGroup.headers.map((header) => {
                    const isGroup    = header.isPlaceholder && header.subHeaders.length > 0;
                    const isLeaf     = !header.isPlaceholder && header.depth > 0;
                    const isTopFlat  = !header.isPlaceholder && header.depth === 0 && header.subHeaders.length === 0;
                    const colId      = header.column.id;
                    const sortDir    = header.column.getIsSorted();
                    const canSort    = header.column.getCanSort();
                    const menuOpen   = openMenuColId === colId;
                    const isMetaCol  = ['rowNum', 'drag', 'select', 'actions'].includes(colId);

                    return (
                      <th
                        key={header.id}
                        colSpan={header.colSpan}
                        style={{ width: header.getSize() }}
                        className={[
                          'px-3 py-2 text-left select-none whitespace-nowrap relative',
                          isGroup
                            ? 'text-[10px] font-bold text-gray-500 uppercase tracking-wider border-b border-gray-200 bg-gray-50/80'
                            : 'text-[11px] font-semibold text-gray-600',
                          isLeaf || isTopFlat ? 'border-r border-gray-100 last:border-r-0' : '',
                        ].join(' ')}
                      >
                        <div className="flex items-center gap-1 group/hdr">
                          {header.isPlaceholder ? null : (
                            <>
                              <span
                                className={canSort && !isMetaCol ? 'cursor-pointer hover:text-brand-700' : ''}
                                onClick={canSort && !isMetaCol ? header.column.getToggleSortingHandler() : undefined}
                              >
                                {flexRender(header.column.columnDef.header, header.getContext())}
                              </span>
                              {sortDir === 'asc'  && <ArrowUpIcon   className="w-3 h-3 text-brand-600" />}
                              {sortDir === 'desc' && <ArrowDownIcon  className="w-3 h-3 text-brand-600" />}
                              {!isMetaCol && (isLeaf || isTopFlat) && (
                                <div className="relative ml-auto">
                                  <button
                                    onClick={(e) => { e.stopPropagation(); setOpenMenuColId(menuOpen ? null : colId); }}
                                    className="opacity-0 group-hover/hdr:opacity-100 p-0.5 rounded hover:bg-gray-200 transition-all"
                                  >
                                    <MoreVerticalIcon className="w-3 h-3 text-gray-500" />
                                  </button>
                                  <ColMenu
                                    colId={colId}
                                    open={menuOpen}
                                    onSort={(dir) => {
                                      setSorting([{ id: colId, desc: dir === 'desc' }]);
                                    }}
                                    onHide={() => setColumnVisibility((v) => ({ ...v, [colId]: false }))}
                                    onClose={() => setOpenMenuColId(null)}
                                  />
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              ))}

              {/* Per-column filter row */}
              <tr className="border-b border-gray-200 bg-gray-50/50">
                {table.getLeafHeaders().map((header) => {
                  const colId     = header.column.id;
                  const filterKey = COL_FILTER_MAP[colId];
                  const isMetaCol = ['rowNum', 'drag', 'select', 'actions'].includes(colId);

                  return (
                    <td key={header.id} style={{ width: header.getSize() }}
                      className="px-1.5 py-1 border-r border-gray-100 last:border-r-0">
                      {!isMetaCol && filterKey ? (
                        <div className="relative">
                          <FunnelIcon className="absolute left-1.5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 text-gray-300 pointer-events-none" />
                          {colId === 'category' ? (
                            <select
                              value={filters.category}
                              onChange={(e) => onFiltersChange({ category: e.target.value })}
                              className="w-full pl-5 pr-1 py-0.5 text-[11px] rounded border border-gray-200 bg-white
                                         text-gray-700 focus:outline-none focus:ring-1 focus:ring-brand-400">
                              <option value="">All</option>
                              {filterOptions.categories.map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                          ) : colId === 'Industry' ? (
                            <select
                              value={filters.industry}
                              onChange={(e) => onFiltersChange({ industry: e.target.value })}
                              className="w-full pl-5 pr-1 py-0.5 text-[11px] rounded border border-gray-200 bg-white
                                         text-gray-700 focus:outline-none focus:ring-1 focus:ring-brand-400">
                              <option value="">All</option>
                              {filterOptions.industries.map((i) => <option key={i} value={i}>{i}</option>)}
                            </select>
                          ) : (
                            <input
                              value={globalFilter}
                              onChange={(e) => onFilterChange(e.target.value)}
                              placeholder="Filter…"
                              className="w-full pl-5 pr-1 py-0.5 text-[11px] rounded border border-gray-200 bg-white
                                         text-gray-700 placeholder-gray-300 focus:outline-none focus:ring-1 focus:ring-brand-400"
                            />
                          )}
                        </div>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={table.getLeafHeaders().length}
                    className="px-4 py-12 text-center text-gray-400 italic text-sm">
                    No vendors found.
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => {
                  const rowKey    = row.original.__rowKey;
                  const isEditing = editState?.rowKey === rowKey;
                  const isLocked  = anyEditing && !isEditing;

                  return (
                    <tr
                      key={row.id}
                      className={[
                        'border-b border-gray-100 transition-colors',
                        isEditing  ? 'bg-brand-50 ring-1 ring-inset ring-brand-300'
                          : isLocked ? 'opacity-40 pointer-events-none'
                          : row.getIsSelected() ? 'bg-brand-50/60'
                          : 'hover:bg-gray-50 cursor-pointer',
                      ].join(' ')}
                      onClick={!isEditing && !isLocked ? row.getToggleSelectedHandler() : undefined}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td
                          key={cell.id}
                          style={{ width: cell.column.getSize() }}
                          className="px-3 py-2 overflow-hidden border-r border-gray-50 last:border-r-0"
                          onClick={
                            ['select', 'actions', 'drag'].includes(cell.column.id)
                              ? (e) => e.stopPropagation()
                              : undefined
                          }
                        >
                          <div className="truncate">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </div>
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Column visibility sidebar */}
        {sidebarOpen && (
          <aside className="w-64 shrink-0 border-l border-gray-200 bg-white overflow-y-auto flex flex-col">
            {/* Pivot Mode toggle (cosmetic) */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
              <span className="text-xs font-semibold text-gray-700">Pivot Mode</span>
              <div className="w-9 h-5 rounded-full bg-gray-200 relative cursor-not-allowed opacity-50">
                <div className="absolute left-0.5 top-0.5 w-4 h-4 rounded-full bg-white shadow-sm" />
              </div>
            </div>

            {/* Column checkboxes grouped */}
            <div className="px-3 py-2 flex-1">
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Columns</p>
              {COLUMN_GROUPS.map((group) => {
                const groupCols = hideableLeafCols.filter((c) => group.cols.includes(c.id));
                if (groupCols.length === 0) return null;
                const allVisible = groupCols.every((c) => c.getIsVisible());
                return (
                  <div key={group.label} className="mb-3">
                    <div className="flex items-center gap-2 mb-1">
                      <input type="checkbox"
                        checked={allVisible}
                        onChange={() => {
                          const next = !allVisible;
                          setColumnVisibility((v) => {
                            const updated = { ...v };
                            group.cols.forEach((id) => { updated[id] = next; });
                            return updated;
                          });
                        }}
                        className="w-3.5 h-3.5 rounded border-gray-300 text-brand-600 cursor-pointer"
                      />
                      <span className="text-[11px] font-semibold text-gray-600">{group.label}</span>
                    </div>
                    {groupCols.map((col) => (
                      <label key={col.id}
                        className="flex items-center gap-2 pl-5 py-0.5 cursor-pointer hover:bg-gray-50 rounded">
                        <input type="checkbox"
                          checked={col.getIsVisible()}
                          onChange={col.getToggleVisibilityHandler()}
                          className="w-3 h-3 rounded border-gray-300 text-brand-600 cursor-pointer"
                        />
                        <span className="text-[11px] text-gray-700 select-none">
                          {typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id}
                        </span>
                      </label>
                    ))}
                  </div>
                );
              })}
            </div>

            {/* Filters section */}
            <div className="border-t border-gray-100">
              <button
                onClick={() => setFiltersExpanded((v) => !v)}
                className="flex items-center justify-between w-full px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                <span className="flex items-center gap-1.5">
                  <SlidersHorizontalIcon className="w-3.5 h-3.5" />
                  Filters
                  {activeFilterCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-700 text-[10px] font-bold">
                      {activeFilterCount}
                    </span>
                  )}
                </span>
                {filtersExpanded ? <ChevronUpIcon className="w-3.5 h-3.5" /> : <ChevronDownIcon className="w-3.5 h-3.5" />}
              </button>

              {filtersExpanded && (
                <div className="px-4 pb-4 flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Category</label>
                    <select value={filters.category} onChange={(e) => onFiltersChange({ category: e.target.value })}
                      className="px-2 py-1.5 rounded-lg border border-gray-300 bg-white text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-brand-500">
                      <option value="">All categories</option>
                      {filterOptions.categories.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Industry</label>
                    <select value={filters.industry} onChange={(e) => onFiltersChange({ industry: e.target.value })}
                      className="px-2 py-1.5 rounded-lg border border-gray-300 bg-white text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-brand-500">
                      <option value="">All industries</option>
                      {filterOptions.industries.map((i) => <option key={i} value={i}>{i}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Modified from</label>
                    <input type="date" value={filters.lastModifiedFrom}
                      onChange={(e) => onFiltersChange({ lastModifiedFrom: e.target.value })}
                      className="px-2 py-1.5 rounded-lg border border-gray-300 bg-white text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Modified to</label>
                    <input type="date" value={filters.lastModifiedTo}
                      onChange={(e) => onFiltersChange({ lastModifiedTo: e.target.value })}
                      className="px-2 py-1.5 rounded-lg border border-gray-300 bg-white text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  {activeFilterCount > 0 && (
                    <button onClick={onClearFilters}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200
                                 bg-red-50 text-red-600 text-xs font-medium hover:bg-red-100 transition-colors">
                      <XIcon className="w-3 h-3" />Clear all filters
                    </button>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-4 py-2.5 border-t border-gray-200 bg-gray-50">
        <span className="text-xs text-gray-500">
          Rows: <span className="font-semibold text-gray-700">{total.toLocaleString()}</span>
          {pageCount > 1 && (
            <span className="ml-2 text-gray-400">
              · Page <span className="font-semibold text-gray-600">{page}</span> of{' '}
              <span className="font-semibold text-gray-600">{pageCount}</span>
            </span>
          )}
        </span>

        <div className="flex items-center gap-1">
          {[
            { icon: ChevronsLeftIcon,  label: 'First page',    onClick: () => onPageChange(1),         disabled: page <= 1 },
            { icon: ChevronLeftIcon,   label: 'Previous page', onClick: () => onPageChange(page - 1),  disabled: page <= 1 },
            { icon: ChevronRightIcon,  label: 'Next page',     onClick: () => onPageChange(page + 1),  disabled: page >= pageCount },
            { icon: ChevronsRightIcon, label: 'Last page',     onClick: () => onPageChange(pageCount), disabled: page >= pageCount },
          ].map(({ icon: Icon, label, onClick, disabled }) => (
            <button key={label} onClick={onClick} disabled={disabled || anyEditing} aria-label={label}
              className="p-1.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-200 disabled:opacity-25 disabled:cursor-default transition-colors">
              <Icon className="w-3.5 h-3.5" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
