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
    <div className="min-h-dvh bg-base bg-topo-pattern flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-md w-full text-center">
        <div className="flex items-center justify-center gap-2.5 mb-7">
          <div className="h-9 w-9 rounded-md bg-accent-forest flex items-center justify-center shadow-xs">
            <TreePine className="h-5 w-5 text-white" />
          </div>
          <span className="text-xl font-heading font-semibold text-foreground">WildlifeData</span>
        </div>

        <div className="bg-surface border border-border-subtle rounded-md p-6 sm:p-8 shadow-sm">
          <div className="h-14 w-14 rounded-md bg-error/10 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="h-7 w-7 text-error" />
          </div>

          <div className="font-mono text-4xl font-bold text-error/50 mb-2">500</div>
          <h1 className="font-heading font-semibold text-xl text-foreground mb-2">Something went wrong</h1>
          <p className="text-muted-foreground text-sm mb-2">
            An unexpected error occurred while loading this page. Try again or return to the dashboard.
          </p>
          {error?.digest && (
            <p className="text-xs font-mono text-muted-foreground mb-6">
              Error ID: {error.digest}
            </p>
          )}

          <div className="flex flex-col gap-2.5 mt-4">
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-forest hover:bg-canopy-mid text-white text-sm font-medium rounded-md transition-colors"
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
