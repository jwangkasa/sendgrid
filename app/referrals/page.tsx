'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { AppNav } from '@/app/components/AppNav';
import { OverviewPanel } from './components/OverviewPanel';
import { ReferralsPanel } from './components/ReferralsPanel';
import { ReferrersPanel } from './components/ReferrersPanel';
import { ProgramsPanel } from './components/ProgramsPanel';
import { PayoutsPanel } from './components/PayoutsPanel';
import { LayoutDashboardIcon, InboxIcon, ShieldQuestionIcon, UsersIcon, GiftIcon, BanknoteIcon } from 'lucide-react';

type Tab = 'overview' | 'referrals' | 'review' | 'referrers' | 'programs' | 'payouts';

const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
  { key: 'overview',   label: 'Overview',    icon: <LayoutDashboardIcon className="w-3.5 h-3.5" /> },
  { key: 'referrals',  label: 'Referrals',   icon: <InboxIcon className="w-3.5 h-3.5" /> },
  { key: 'review',     label: 'Review queue', icon: <ShieldQuestionIcon className="w-3.5 h-3.5" /> },
  { key: 'referrers',  label: 'Referrers',   icon: <UsersIcon className="w-3.5 h-3.5" /> },
  { key: 'programs',   label: 'Programs',    icon: <GiftIcon className="w-3.5 h-3.5" /> },
  { key: 'payouts',    label: 'Payouts',     icon: <BanknoteIcon className="w-3.5 h-3.5" /> },
];

export default function ReferralsPage() {
  const { user, loading, signOut, idToken } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('overview');

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  if (loading || !user || !idToken) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-sm text-gray-400">Loading…</div>
      </div>
    );
  }

  return (
    <div className="app-shell min-h-screen bg-gray-50">
      <AppNav active="referrals" userEmail={user.email} onSignOut={signOut} />
      <main className="max-w-[1400px] mx-auto px-6 py-6 flex flex-col gap-4 animate-fade-in">
        <div>
          <h1 className="text-lg font-bold text-gray-900 tracking-tight">Referral Management</h1>
          <p className="text-xs text-gray-500">HatchEvent Partnership Program — track referrals, run reward matrix, pay out referrers.</p>
        </div>

        <div className="flex items-center gap-0.5 border-b border-gray-200 flex-wrap">
          {TABS.map(({ key, label, icon }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors ${
                tab === key
                  ? 'border-brand-600 text-brand-700 font-semibold'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              {icon}{label}
            </button>
          ))}
        </div>

        {tab === 'overview' && <OverviewPanel token={idToken} onGo={(t) => setTab(t as Tab)} />}
        {tab === 'referrals' && <ReferralsPanel token={idToken} />}
        {tab === 'review' && <ReferralsPanel token={idToken} reviewOnly />}
        {tab === 'referrers' && <ReferrersPanel token={idToken} />}
        {tab === 'programs' && <ProgramsPanel token={idToken} />}
        {tab === 'payouts' && <PayoutsPanel token={idToken} />}
      </main>
    </div>
  );
}