import React, { useState } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { auth, googleProvider, isFirebaseConfigured, useEmulators } from '../lib/firebase';
import { useI18n } from '../lib/i18n';
import { useApp } from '../context/AppContext';
import { HardHat, LogIn, UserPlus, AlertCircle, Languages, Terminal } from 'lucide-react';

function friendlyAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return 'Incorrect email or password.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Switch to Sign In.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password must be at least 6 characters.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return 'This website domain is not yet added under Firebase Console → Auth → Settings → Authorized domains.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing.';
  }
  if (raw.includes('auth/configuration-not-found')) {
    return 'Email/Password sign-in is not enabled in Firebase Console yet.';
  }
  return raw;
}

export function LoginScreen({ authError }: { authError?: string | null }) {
  const { lang, setLang, t } = useI18n();
  const { setPendingSignupName } = useApp();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isFirebaseConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-900 p-4">
        <div className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-100 text-orange-600">
              <Terminal className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Firebase Setup Required</h1>
              <p className="text-sm text-slate-500">Road Construction ERP — Phase 1</p>
            </div>
          </div>
          <p className="mb-4 text-sm text-slate-700">
            This app has no fake data or mock logins. Connect your own free-tier Firebase project (Spark plan = ₹0/month) by creating <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold">.env.local</code> in the project root:
          </p>
          <pre className="mb-4 overflow-x-auto rounded-2xl bg-slate-900 p-4 text-xs leading-relaxed text-emerald-300">
{`VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_APP_ID=your_app_id
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id`}
          </pre>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
            <li>Create a project at console.firebase.google.com</li>
            <li>Enable <b>Authentication</b> → Email/Password &amp; Google Sign-In</li>
            <li>Create a <b>Cloud Firestore</b> database (Standard edition, Mumbai <code>asia-south1</code>)</li>
            <li>Copy <code>.env.example</code> to <code>.env.local</code>, paste your Web App config, and restart <code>npm run dev</code></li>
            <li>Deploy rules &amp; indexes: <code>firebase deploy --only firestore:rules,firestore:indexes</code></li>
          </ol>
          <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
            Full step-by-step instructions in Hindi-friendly plain English are in <code>README.md</code>. The very first account that signs in automatically becomes the <b>Owner</b>.
          </p>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth) return;
    setError('');
    setInfoMsg('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        setPendingSignupName(name.trim().slice(0, 100));
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (name.trim()) {
          await updateProfile(cred.user, { displayName: name.trim().slice(0, 100) });
        }
      }
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!auth) return;
    setError('');
    setInfoMsg('');
    if (!email.trim()) {
      setError('Enter your email above first, then click Forgot Password.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setInfoMsg('Password reset link sent to your email.');
    } catch (err) {
      setError(friendlyAuthError(err));
    }
  };

  const handleGoogle = async () => {
    if (!auth || !googleProvider) return;
    setError('');
    setInfoMsg('');
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-orange-500">
              <HardHat className="h-7 w-7" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">{t('appName')}</h1>
              <p className="text-xs text-slate-500">{t('appSubtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Languages className="h-3.5 w-3.5" />
            {lang === 'en' ? 'हिन्दी' : 'EN'}
          </button>
        </div>

        {useEmulators && (
          <div className="mb-4 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            Emulator mode enabled (localhost:8080 / 9099)
          </div>
        )}

        {(error || authError) && (
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error || authError}</span>
          </div>
        )}
        {infoMsg && (
          <div className="mb-4 rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-700">
            {infoMsg}
          </div>
        )}

        <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`rounded-lg py-2 text-sm font-semibold transition ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('signup')}
            className={`rounded-lg py-2 text-sm font-semibold transition ${
              mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'signup' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Full Name / नाम
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rajesh Kumar"
                className="input-lg"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="input-lg"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Password</label>
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="input-lg"
            />
          </div>

          <button type="submit" disabled={busy} className="btn-primary w-full py-3 text-base">
            {mode === 'login' ? <LogIn className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            {mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
          {mode === 'login' && (
            <button
              type="button"
              onClick={handleForgotPassword}
              className="w-full text-center text-xs font-medium text-slate-500 hover:text-orange-600 hover:underline"
            >
              Forgot Password?
            </button>
          )}
        </form>

        <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
          <div className="h-px flex-1 bg-slate-200" />
          <span>OR</span>
          <div className="h-px flex-1 bg-slate-200" />
        </div>

        <button
          type="button"
          onClick={handleGoogle}
          disabled={busy}
          className="btn-secondary w-full py-2.5"
        >
          Continue with Google
        </button>

        <p className="mt-5 text-center text-[11px] text-slate-400">
          First account created becomes Owner. All subsequent accounts wait for Owner activation.
        </p>
      </div>
    </div>
  );
}
