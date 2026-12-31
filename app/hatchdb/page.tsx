'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { firebaseAuth as auth } from '@/lib/firebase-client';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { AppNav } from '@/app/components/AppNav';
import SchemaExplorer from './components/SchemaExplorer';

export default function HatchDbPage() {
  const router                     = useRouter();
  const [idToken,   setIdToken]    = useState<string | null>(null);
  const [userEmail, setUserEmail]  = useState<string | null>(null);
  const [loading,   setLoading]    = useState(true);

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
        <div className="mb-4">
          <h1 className="text-xl font-bold text-gray-900">HatchEvent DB</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Browse the HatchEvent MySQL schema and preview live data.
          </p>
        </div>
        <div className="panel flex-1 overflow-hidden">
          <SchemaExplorer idToken={idToken} />
        </div>
      </div>
    </div>
  );
}
