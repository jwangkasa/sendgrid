'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { firebaseAuth as auth } from '@/lib/firebase-client';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { AppNav } from '@/app/components/AppNav';
import SchemaExplorer from './components/SchemaExplorer';
import SnapshotDashboard from './components/SnapshotDashboard';
import EtlBuilder from './components/EtlBuilder';
import QueryCanvas from './components/QueryCanvas';

type Tab = 'schema' | 'snapshot' | 'etl' | 'canvas';

export default function HatchDbPage() {
  const router                     = useRouter();
  const [idToken,   setIdToken]    = useState<string | null>(null);
  const [userEmail, setUserEmail]  = useState<string | null>(null);
  const [loading,   setLoading]    = useState(true);
  const [activeTab, setActiveTab]  = useState<Tab>('schema');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) { router.push('/login'); return; }
      const tok = await user.getIdToken();
      setIdToken(tok);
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
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-sm text-gray-400">Loading…</div>
      </div>
    );
  }

  return (
    <div className="app-shell min-h-screen bg-gray-50 flex flex-col">
      <AppNav active="hatchdb" userEmail={userEmail} onSignOut={handleSignOut} />
      <div className="flex flex-col flex-1 p-6">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900">HatchEvent DB</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              Browse schema, preview live data, and audit data quality.
            </p>
          </div>
          {/* Tab switcher */}
          <div className="flex gap-1 bg-gray-200 p-1 rounded-lg text-sm">
            {(['schema', 'snapshot', 'etl', 'canvas'] as Tab[]).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-4 py-1.5 rounded-md font-medium capitalize transition-colors ${
                  activeTab === tab
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {tab === 'schema' ? 'Schema Explorer' : tab === 'snapshot' ? 'Data Snapshot' : tab === 'etl' ? 'ETL Builder' : 'Query Canvas'}
              </button>
            ))}
          </div>
        </div>
        <div className="panel flex-1 overflow-hidden">
          {activeTab === 'schema'
            ? <SchemaExplorer idToken={idToken} />
            : activeTab === 'snapshot'
            ? <SnapshotDashboard idToken={idToken} />
            : activeTab === 'etl'
            ? <EtlBuilder idToken={idToken} />
            : <QueryCanvas idToken={idToken} />}
        </div>
      </div>
    </div>
  );
}

