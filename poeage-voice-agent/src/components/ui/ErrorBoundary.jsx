import { Component } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './Button.jsx';

export class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Unhandled UI error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="card max-w-md p-8 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
          <h1 className="mt-4 text-lg font-semibold text-white">Something went wrong</h1>
          <p className="mt-2 text-sm text-slate-400">An unexpected error occurred. Reloading usually fixes it.</p>
          <Button className="mt-6" onClick={() => window.location.reload()}>Reload app</Button>
        </div>
      </div>
    );
  }
}
