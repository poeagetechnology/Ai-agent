import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import { AdminRoute, ProtectedRoute, PublicOnlyRoute } from './components/layout/Guards.jsx';
import { AppShell } from './components/layout/AppShell.jsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.jsx';
import { FullScreenLoader } from './components/ui/Feedback.jsx';
import { isConfigured, missingConfig } from './config/firebase.js';

const LoginPage = lazy(() => import('./pages/AuthPages.jsx').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/AuthPages.jsx').then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = lazy(() => import('./pages/AuthPages.jsx').then((m) => ({ default: m.ForgotPasswordPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const VoicePage = lazy(() => import('./pages/VoicePage.jsx'));
const ChatPage = lazy(() => import('./pages/ChatPage.jsx'));
const HistoryPage = lazy(() => import('./pages/HistoryPage.jsx'));
const ConversationPage = lazy(() => import('./pages/ConversationPage.jsx'));
const AgentsPage = lazy(() => import('./pages/AgentsPage.jsx'));
const SettingsPage = lazy(() => import('./pages/SettingsPage.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));

function ConfigMissing() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="card max-w-lg p-8">
        <h1 className="text-lg font-semibold text-white">Firebase is not configured</h1>
        <p className="mt-2 text-sm text-slate-400">
          Copy <code className="rounded bg-navy-700 px-1">.env.example</code> to <code className="rounded bg-navy-700 px-1">.env.local</code> and fill
          in your Firebase web app settings, or run <code className="rounded bg-navy-700 px-1">npm run dev:emulated</code> to use the local emulators.
        </p>
        <p className="mt-3 text-xs text-slate-500">Missing: {missingConfig.join(', ')}</p>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <p className="text-5xl font-semibold text-brand-400">404</p>
      <p className="mt-2 text-slate-400">That page does not exist.</p>
      <Link to="/dashboard" className="mt-5 text-sm font-medium text-brand-400 hover:text-brand-300">Go to dashboard</Link>
    </div>
  );
}

export default function App() {
  if (!isConfigured) return <ConfigMissing />;

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <Suspense fallback={<FullScreenLoader />}>
              <Routes>
                <Route element={<PublicOnlyRoute />}>
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                </Route>

                <Route element={<ProtectedRoute />}>
                  <Route element={<AppShell />}>
                    <Route path="/dashboard" element={<DashboardPage />} />
                    <Route path="/voice" element={<VoicePage />} />
                    <Route path="/chat" element={<ChatPage />} />
                    <Route path="/history" element={<HistoryPage />} />
                    <Route path="/history/:id" element={<ConversationPage />} />
                    <Route path="/agents" element={<AgentsPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route element={<AdminRoute />}>
                      <Route path="/admin" element={<AdminPage />} />
                    </Route>
                    <Route path="*" element={<NotFound />} />
                  </Route>
                </Route>

                <Route path="/" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </Suspense>
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
