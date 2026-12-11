'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword } from 'firebase/auth';
import { firebaseAuth } from '@/lib/firebase-client';
import { Button, Field, inputCls } from '@/app/referrals/components/ui';
import { Logo } from '@/app/components/Logo';

export default function ReferrerLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function enterDashboard() {
    const user = firebaseAuth.currentUser;
    if (!user) throw new Error('Not signed in');
    const token = await user.getIdToken(true);
    const res = await fetch('/api/referrals/me', { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      router.replace('/referrer/dashboard');
    } else if (res.status === 403) {
      // no referrer account → offer signup, prefilled by email
      const params = new URLSearchParams();
      if (user.email) params.set('email', user.email);
      router.replace(`/referrer/signup?${params.toString()}`);
    } else {
      throw new Error('Could not verify your referrer account');
    }
  }

  const withGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(firebaseAuth, provider);
      await enterDashboard();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError('Google sign-in failed. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const withEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(firebaseAuth, email.trim().toLowerCase(), password);
      await enterDashboard();
    } catch {
      setError('Invalid email or password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-6">
      <div className="panel w-full max-w-md p-8 flex flex-col items-center gap-5">
        <Logo size="md" />
        <div className="text-center">
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">Referrer log in</h1>
          <p className="text-sm text-gray-500 mt-1">Track your referrals and earnings</p>
        </div>

        {error && <div className="w-full px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 text-center">{error}</div>}

        <form onSubmit={withEmail} className="w-full flex flex-col gap-3">
          <Field label="Email">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} required autoComplete="email" />
          </Field>
          <Field label="Password">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} required autoComplete="current-password" />
          </Field>
          <Button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Log in'}</Button>
        </form>

        <div className="w-full flex items-center gap-3">
          <div className="flex-1 h-px bg-gray-200" />
          <span className="text-xs text-gray-400 font-medium">or</span>
          <div className="flex-1 h-px bg-gray-200" />
        </div>

        <Button variant="secondary" onClick={withGoogle} disabled={busy}>Continue with Google</Button>

        <p className="text-xs text-gray-400 text-center">
          New referrer? <a href="/referrer/signup" className="text-brand-600 underline">Sign up</a>
        </p>
      </div>
    </div>
  );
}