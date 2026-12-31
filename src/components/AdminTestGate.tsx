import React, { useEffect, useState, type FormEvent, type ReactNode } from 'react';

const SESSION_KEY = 'TENZA_ADMIN_TEST_SESSION';
const NAME_KEY = 'TENZA_ADMIN_TEST_NAME';

/** The administrator who signed in on this page: the test game plays under that name. */
export function testAdminName(): string | null {
  try {
    return sessionStorage.getItem(NAME_KEY);
  } catch {
    return null;
  }
}

type GateState = 'checking' | 'login' | 'allowed';

async function verify(session: string): Promise<boolean> {
  try {
    const response = await fetch('/api/admin/test-access', {
      cache: 'no-store',
      headers: { 'X-Admin-Session': session },
    });
    return response.ok;
  } catch {
    return false;
  }
}

export const AdminTestGate: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [state, setState] = useState<GateState>('checking');
  const [session, setSession] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let saved = '';
    try {
      saved = sessionStorage.getItem(SESSION_KEY) ?? '';
    } catch {
      // The administrator can still sign in for this page session.
    }
    // (a session opened before the name was kept: sign in once more)
    if (!saved || !testAdminName()) {
      setState('login');
      return;
    }
    void verify(saved).then((ok) => {
      if (ok) {
        setSession(saved);
        setState('allowed');
      } else {
        try { sessionStorage.removeItem(SESSION_KEY); } catch { /* unavailable */ }
        setError('La session admin a expiré ou ne peut pas être vérifiée. Reconnecte-toi.');
        setState('login');
      }
    });
  }, []);

  useEffect(() => {
    if (state !== 'allowed' || !session) return;
    const until = Number(session.split('.')[1]);
    const timeout = Number.isFinite(until) ? Math.max(0, until - Date.now()) : 0;
    const timer = window.setTimeout(() => {
      try { sessionStorage.removeItem(SESSION_KEY); } catch { /* unavailable */ }
      setSession('');
      setState('login');
      setError('La session admin a expiré. Reconnecte-toi pour continuer.');
    }, timeout);
    return () => window.clearTimeout(timer);
  }, [session, state]);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const result = await response.json().catch(() => ({})) as { session?: string; username?: string; error?: string };
      if (!response.ok || !result.session) {
        setError(response.status === 404
          ? 'L’accès admin n’est pas configuré sur ce serveur.'
          : response.status === 429
            ? 'Trop de tentatives. Réessaie plus tard.'
            : 'Identifiants administrateur refusés ou serveur indisponible.');
        return;
      }
      if (!(await verify(result.session))) {
        setError('Le serveur n’a pas confirmé les droits administrateur.');
        return;
      }
      setSession(result.session);
      try {
        sessionStorage.setItem(SESSION_KEY, result.session);
        sessionStorage.setItem(NAME_KEY, result.username || username);
      } catch { /* current page session remains authorized */ }
      setPassword('');
      setState('allowed');
    } catch {
      setError('Impossible de joindre le serveur d’administration.');
    } finally {
      setBusy(false);
    }
  };

  const leave = () => {
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* unavailable */ }
    window.location.assign('/');
  };

  if (state === 'allowed') {
    return (
      <>
        {children}
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[100000] flex items-center gap-3 rounded-full border border-amber-300/40 bg-black/85 px-4 py-2 text-xs font-bold text-amber-100 shadow-lg">
          <span>ZONE DE TEST ADMIN · TENZA</span>
          <button type="button" onClick={leave} className="rounded-full bg-white/10 px-3 py-1 text-white hover:bg-white/20">Quitter</button>
        </div>
      </>
    );
  }

  return (
    <main className="fixed inset-0 flex items-center justify-center bg-[#070910] p-5 text-white">
      <form onSubmit={login} className="w-full max-w-sm space-y-4 rounded-2xl border border-white/15 bg-white/[0.04] p-6 shadow-2xl">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">TENZA HOVER · /test</p>
          <h1 className="mt-2 text-2xl font-black">Accès administrateur</h1>
          <p className="mt-2 text-sm text-white/65">Connecte-toi avec un compte administrateur du jeu. La session est vérifiée par le serveur.</p>
        </div>
        {state === 'checking' ? (
          <p role="status" className="text-sm text-white/70">Vérification de la session…</p>
        ) : (
          <>
            <label className="block space-y-1 text-sm">
              <span>Nom du compte admin</span>
              <input autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)}
                className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2.5 outline-none focus:border-amber-300" />
            </label>
            <label className="block space-y-1 text-sm">
              <span>Mot de passe</span>
              <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2.5 outline-none focus:border-amber-300" />
            </label>
            {error && <p role="alert" className="rounded-lg border border-rose-300/30 bg-rose-500/10 p-3 text-sm text-rose-100">{error}</p>}
            <button disabled={busy} className="w-full rounded-lg bg-amber-300 px-4 py-3 font-bold text-black disabled:opacity-50">
              {busy ? 'Vérification…' : 'Entrer dans la zone de test'}
            </button>
          </>
        )}
      </form>
    </main>
  );
};
