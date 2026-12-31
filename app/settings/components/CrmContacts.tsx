'use client';

import { useState, useCallback } from 'react';
import useSWR from 'swr';
import { SearchIcon, ChevronDownIcon, ChevronRightIcon } from 'lucide-react';
import type { CrmContact, CrmCampaignHistory } from '@/lib/types';

const makeFetcher = (token: string | null) => (url: string) =>
  fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    .then(r => { if (!r.ok) throw new Error(r.statusText); return r.json(); });

interface ContactsResponse {
  contacts: CrmContact[];
  total: number;
  page: number;
  pageSize: number;
}

interface ContactDetailResponse {
  contact: CrmContact;
  history: CrmCampaignHistory[];
}

const CONTACT_TYPE_COLORS: Record<string, string> = {
  'Vendor':          'bg-blue-100 text-blue-700',
  'Event Organizer': 'bg-purple-100 text-purple-700',
};

function HistoryRow({ history }: { history: CrmCampaignHistory }) {
  const statusColor = {
    success: 'bg-green-100 text-green-700',
    partial: 'bg-amber-100 text-amber-700',
    failed:  'bg-red-100 text-red-700',
  }[history.STATUS] ?? 'bg-gray-100 text-gray-700';

  return (
    <tr className="text-xs text-gray-600">
      <td className="py-1.5 pl-8 pr-3">{new Date(history.SENT_AT).toLocaleDateString()}</td>
      <td className="py-1.5 pr-3 font-medium">{history.CAMPAIGN_NAME}</td>
      <td className="py-1.5 pr-3">{history.BATCH_ID.slice(0, 12)}…</td>
      <td className="py-1.5 pr-3">
        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${statusColor}`}>
          {history.STATUS}
        </span>
      </td>
    </tr>
  );
}

function ContactRow({ contact, idToken }: { contact: CrmContact; idToken: string | null }) {
  const [expanded, setExpanded] = useState(false);
  const fetcher = makeFetcher(idToken);
  const { data: detail, isLoading } = useSWR<ContactDetailResponse>(
    expanded ? `/api/crm/contacts/${encodeURIComponent(contact.EMAIL)}` : null,
    fetcher
  );

  return (
    <>
      <tr className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer" onClick={() => setExpanded(e => !e)}>
        <td className="py-2.5 px-4 w-6">
          {expanded ? <ChevronDownIcon className="w-3.5 h-3.5 text-gray-400" /> : <ChevronRightIcon className="w-3.5 h-3.5 text-gray-400" />}
        </td>
        <td className="py-2.5 px-3 text-sm font-medium text-brand-700">{contact.EMAIL}</td>
        <td className="py-2.5 px-3 text-sm text-gray-700">
          {[contact.FIRST_NAME, contact.LAST_NAME].filter(Boolean).join(' ') || <span className="text-gray-400">—</span>}
        </td>
        <td className="py-2.5 px-3 text-sm text-gray-600">{contact.COMPANY || <span className="text-gray-400">—</span>}</td>
        <td className="py-2.5 px-3">
          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${CONTACT_TYPE_COLORS[contact.CONTACT_TYPE] ?? 'bg-gray-100 text-gray-700'}`}>
            {contact.CONTACT_TYPE}
          </span>
        </td>
        <td className="py-2.5 px-3 text-xs text-gray-400">{contact.SOURCE || '—'}</td>
        <td className="py-2.5 px-3 text-xs text-gray-400">{new Date(contact.UPDATED_AT).toLocaleDateString()}</td>
      </tr>
      {expanded && (
        <tr className="bg-gray-50 border-b border-gray-200">
          <td colSpan={7} className="px-4 py-3">
            {isLoading && <p className="text-xs text-gray-400">Loading history…</p>}
            {!isLoading && detail && detail.history.length === 0 && (
              <p className="text-xs text-gray-400 italic">No campaign history found.</p>
            )}
            {!isLoading && detail && detail.history.length > 0 && (
              <table className="w-full">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wide text-gray-400 border-b border-gray-200">
                    <th className="pb-1 pl-8 pr-3 text-left font-semibold">Date</th>
                    <th className="pb-1 pr-3 text-left font-semibold">Campaign</th>
                    <th className="pb-1 pr-3 text-left font-semibold">Batch ID</th>
                    <th className="pb-1 pr-3 text-left font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.history.map(h => <HistoryRow key={h.ID} history={h} />)}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

export function CrmContacts({ idToken }: { idToken: string | null }) {
  const [search, setSearch]           = useState('');
  const [debouncedSearch, setDeb]     = useState('');
  const [contactType, setContactType] = useState<string>('');
  const [page, setPage]               = useState(1);
  const pageSize = 20;

  const handleSearch = useCallback((v: string) => {
    setSearch(v);
    clearTimeout((handleSearch as { _t?: ReturnType<typeof setTimeout> })._t);
    (handleSearch as { _t?: ReturnType<typeof setTimeout> })._t = setTimeout(() => {
      setDeb(v);
      setPage(1);
    }, 350);
  }, []);

  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (debouncedSearch) params.set('search', debouncedSearch);
  if (contactType) params.set('contactType', contactType);

  const fetcher = makeFetcher(idToken);
  const { data, isLoading, error } = useSWR<ContactsResponse>(`/api/crm/contacts?${params}`, fetcher);

  const totalPages = data ? Math.ceil(data.total / pageSize) : 1;

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            value={search}
            onChange={e => handleSearch(e.target.value)}
            placeholder="Search email, name, company…"
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-300"
          />
        </div>
        <select
          value={contactType}
          onChange={e => { setContactType(e.target.value); setPage(1); }}
          className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-300"
        >
          <option value="">All types</option>
          <option value="Vendor">Vendor</option>
          <option value="Event Organizer">Event Organizer</option>
        </select>
        {data && (
          <span className="text-xs text-gray-400 ml-auto">{data.total.toLocaleString()} contacts</span>
        )}
      </div>

      {/* Table */}
      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <table className="w-full text-left">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200 text-[10px] uppercase tracking-wide text-gray-500">
              <th className="py-2.5 px-4 w-6" />
              <th className="py-2.5 px-3 font-semibold">Email</th>
              <th className="py-2.5 px-3 font-semibold">Name</th>
              <th className="py-2.5 px-3 font-semibold">Company</th>
              <th className="py-2.5 px-3 font-semibold">Type</th>
              <th className="py-2.5 px-3 font-semibold">Source</th>
              <th className="py-2.5 px-3 font-semibold">Last Updated</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr><td colSpan={7} className="py-12 text-center text-sm text-gray-400">Loading…</td></tr>
            )}
            {error && (
              <tr><td colSpan={7} className="py-12 text-center text-sm text-red-500">Failed to load contacts.</td></tr>
            )}
            {!isLoading && !error && data?.contacts.length === 0 && (
              <tr><td colSpan={7} className="py-12 text-center text-sm text-gray-400 italic">No contacts found.</td></tr>
            )}
            {!isLoading && !error && data?.contacts.map(c => <ContactRow key={c.ID} contact={c} idToken={idToken} />)}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage(p => p - 1)}
            className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50"
          >
            Previous
          </button>
          <span className="text-xs text-gray-500">Page {page} of {totalPages}</span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage(p => p + 1)}
            className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
