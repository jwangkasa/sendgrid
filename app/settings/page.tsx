'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { firebaseAuth as auth } from '@/lib/firebase-client';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { AppNav } from '@/app/components/AppNav';
import { CrmContacts } from './components/CrmContacts';
import { CustomFieldsBuilder } from './components/CustomFieldsBuilder';
import { SqlConsole } from './components/SqlConsole';
import { UsersIcon, WrenchIcon, TerminalIcon } from 'lucide-react';

type Tab = 'crm' | 'custom-fields' | 'sql';

const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
  { key: 'crm',           label: 'CRM Contacts',  icon: <UsersIcon className="w-3.5 h-3.5" /> },
  { key: 'custom-fields', label: 'Custom Fields', icon: <WrenchIcon className="w-3.5 h-3.5" /> },
  { key: 'sql',           label: 'SQL Console',   icon: <TerminalIcon className="w-3.5 h-3.5" /> },
];

export default function SettingsPage() {
  const router = useRouter();
  const [idToken,    setIdToken]    = useState<string | null>(null);
  const [userEmail,  setUserEmail]  = useState<string | null>(null);
  const [loading,    setLoading]    = useState(true);
  const [tab,        setTab]        = useState<Tab>('crm');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) { router.push('/login'); return; }
      const token = await user.getIdToken();
      setIdToken(token);
      setUserEmail(user.email ?? null);
      setLoading(false);
    });
    return unsub;
  }, [router]);

  const handleSignOut = async () => {
    await firebaseSignOut(auth);
    router.push('/login');
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50">
        <div className="w-8 h-8 rounded-full border-2 border-brand-600 border-t-transparent animate-spin" />
      </div>
    );
  }

  return (
    <div className="app-shell min-h-screen bg-gray-50">
      <AppNav active="settings" userEmail={userEmail} onSignOut={handleSignOut} />

      <main className="max-w-[1400px] mx-auto px-6 py-8 space-y-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Settings</h1>
          <p className="text-sm text-gray-500 mt-0.5">Manage CRM contacts, extend the data model, and query HANA directly.</p>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 p-1 bg-white border border-gray-200 rounded-xl w-fit">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                tab === t.key
                  ? 'bg-brand-50 border border-brand-200 text-brand-700 font-semibold'
                  : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'
              }`}
            >
              {t.icon}{t.label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className="bg-white border border-gray-200 rounded-2xl p-6">
          {tab === 'crm'           && <CrmContacts        idToken={idToken} />}
          {tab === 'custom-fields' && <CustomFieldsBuilder idToken={idToken} />}
          {tab === 'sql'           && <SqlConsole          idToken={idToken} />}
        </div>
      </main>
    </div>
  );
}
