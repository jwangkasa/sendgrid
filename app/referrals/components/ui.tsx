'use client';

// Small shared UI primitives for the referral admin portal.

import { XIcon } from 'lucide-react';

const STATUS_STYLES: Record<string, string> = {
  submitted:       'bg-blue-50 text-blue-700 border-blue-200',
  under_review:    'bg-amber-50 text-amber-700 border-amber-200',
  accepted:        'bg-green-50 text-green-700 border-green-200',
  converted:       'bg-indigo-50 text-indigo-700 border-indigo-200',
  commission_pending: 'bg-purple-50 text-purple-700 border-purple-200',
  paid:            'bg-emerald-100 text-emerald-800 border-emerald-300',
  rejected:        'bg-red-50 text-red-700 border-red-200',
  duplicate:       'bg-orange-50 text-orange-700 border-orange-200',
  expired:         'bg-gray-100 text-gray-500 border-gray-200',
  disputed:        'bg-rose-50 text-rose-700 border-rose-200',
  active:          'bg-green-50 text-green-700 border-green-200',
  blocked:         'bg-red-50 text-red-700 border-red-200',
  paused:          'bg-amber-50 text-amber-700 border-amber-200',
  ended:           'bg-gray-100 text-gray-500 border-gray-200',
  draft:           'bg-gray-100 text-gray-600 border-gray-200',
  approved:        'bg-blue-50 text-blue-700 border-blue-200',
};

export function StatusBadge({ status }: { status: string }) {
  const cls = STATUS_STYLES[status] ?? 'bg-gray-50 text-gray-600 border-gray-200';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cls} capitalize`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function Button({
  children, onClick, variant = 'primary', disabled, small, type = 'button', title,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  small?: boolean;
  type?: 'button' | 'submit';
  title?: string;
}) {
  const base = small
    ? 'inline-flex items-center justify-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 text-[11px] rounded-lg'
    : 'inline-flex items-center justify-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs rounded-lg';
  const styles: Record<string, string> = {
    primary:   'bg-brand-600 hover:bg-brand-500 text-white font-medium shadow-sm disabled:opacity-50 disabled:cursor-not-allowed',
    secondary: 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 hover:border-gray-400 font-medium shadow-sm disabled:opacity-50 disabled:cursor-not-allowed',
    danger:    'bg-red-600 hover:bg-red-500 text-white font-medium shadow-sm disabled:opacity-50 disabled:cursor-not-allowed',
    ghost:     'text-gray-500 hover:text-gray-800 hover:bg-gray-100 font-medium disabled:opacity-50 disabled:cursor-not-allowed',
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className={`${base} ${styles[variant]} transition-colors`}>
      {children}
    </button>
  );
}

export function Modal({
  open, onClose, title, children, wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-y-auto" onClick={onClose}>
      <div
        className={`panel w-full ${wide ? 'max-w-3xl' : 'max-w-md'} mt-10 p-6 animate-fade-in`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-gray-900">{title}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><XIcon className="w-4 h-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold text-gray-600">
      {label}
      {children}
    </label>
  );
}

export const inputCls =
  'w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors';