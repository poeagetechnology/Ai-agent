import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { AgentsProvider } from '../../context/AgentsContext.jsx';
import { Button } from '../ui/Button.jsx';
import { ErrorNotice, FullScreenLoader } from '../ui/Feedback.jsx';

export function ProtectedRoute() {
  const { status, error, retry, signOut } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullScreenLoader label="Preparing your workspace" />;
  if (status === 'signed-out') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (status === 'error') {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-4">
        <ErrorNotice message={error} />
        <div className="flex gap-2">
          <Button onClick={retry}>Try again</Button>
          <Button variant="secondary" onClick={signOut}>Sign out</Button>
        </div>
      </div>
    );
  }

  return (
    <AgentsProvider>
      <Outlet />
    </AgentsProvider>
  );
}

export function AdminRoute() {
  const { isAdmin } = useAuth();
  return isAdmin ? <Outlet /> : <Navigate to="/dashboard" replace />;
}

export function PublicOnlyRoute() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullScreenLoader />;
  if (status === 'ready' || status === 'error') return <Navigate to={location.state?.from || '/dashboard'} replace />;
  return <Outlet />;
}
