'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { TreePine, AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function Error({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    console.error('[Next.js Error]', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-base flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center">
        <div className="flex items-center justify-center gap-3 mb-8">
          <div className="h-10 w-10 rounded-xl bg-accent-forest flex items-center justify-center">
            <TreePine className="h-5 w-5 text-white" />
          </div>
          <span className="text-xl font-heading font-semibold text-primary">WildlifeData</span>
        </div>

        <div className="bg-surface border border-border-subtle rounded-xl p-8 shadow-sm">
          <div className="h-16 w-16 rounded-full bg-error/10 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="h-8 w-8 text-error" />
          </div>

          <div className="font-mono text-5xl font-bold text-error/20 mb-2">500</div>
          <h1 className="font-heading font-semibold text-xl text-primary mb-2">Something went wrong</h1>
          <p className="text-muted-foreground text-sm mb-2">
            An unexpected error occurred. The error has been logged.
          </p>
          {error?.digest && (
            <p className="text-xs font-mono text-muted-foreground mb-6">
              Error ID: {error.digest}
            </p>
          )}

          <div className="flex flex-col gap-3">
            <button
              onClick={reset}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-forest hover:bg-accent-forest/90 text-white text-sm font-medium rounded-md transition-colors"
            >
              <RotateCcw className="h-4 w-4" /> Try again
            </button>
            <Link
              href="/dashboard"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-border-subtle hover:bg-surface-sunken text-foreground text-sm font-medium rounded-md transition-colors"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
