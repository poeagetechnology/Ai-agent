import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { initializeUser, readIsAdmin, subscribeToAuth, logout, reloadCurrentUser, waitForRegistration } from '../services/authService.js';
import { subscribeProfile } from '../services/userService.js';
import { friendlyError } from '../lib/errors.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null, isAdmin: false, error: null });
  const [profile, setProfile] = useState(null);
  const bootstrapped = useRef(null);

  useEffect(() => {
    return subscribeToAuth(async (user) => {
      if (!user) {
        bootstrapped.current = null;
        setProfile(null);
        setState({ status: 'signed-out', user: null, isAdmin: false, error: null });
        return;
      }
      if (bootstrapped.current === user.uid) return;
      bootstrapped.current = user.uid;
      setState((prev) => ({ ...prev, status: 'loading', error: null }));
      try {
        await waitForRegistration();
        await initializeUser();
        const isAdmin = await readIsAdmin();
        setState({ status: 'ready', user, isAdmin, error: null });
      } catch (error) {
        bootstrapped.current = null;
        setState({ status: 'error', user, isAdmin: false, error: friendlyError(error, 'We could not set up your account.') });
      }
    });
  }, []);

  const uid = state.user?.uid;
  const ready = state.status === 'ready';
  useEffect(() => {
    if (!uid || !ready) return undefined;
    return subscribeProfile(
      uid,
      (data) => setProfile(data),
      () => setProfile(null),
    );
  }, [uid, ready]);

  const retry = useCallback(async () => {
    bootstrapped.current = null;
    setState((prev) => ({ ...prev, status: 'loading', error: null }));
    try {
      await initializeUser();
      const isAdmin = await readIsAdmin();
      bootstrapped.current = state.user?.uid ?? null;
      setState((prev) => ({ ...prev, status: 'ready', isAdmin, error: null }));
    } catch (error) {
      setState((prev) => ({ ...prev, status: 'error', error: friendlyError(error, 'We could not set up your account.') }));
    }
  }, [state.user]);

  const refreshUser = useCallback(async () => {
    await reloadCurrentUser();
    // Re-run the bootstrap so a freshly verified admin email is promoted without signing out.
    await initializeUser();
    const isAdmin = await readIsAdmin(true);
    setState((prev) => ({ ...prev, isAdmin }));
  }, []);

  const value = useMemo(
    () => ({ ...state, profile, retry, refreshUser, signOut: logout }),
    [state, profile, retry, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
