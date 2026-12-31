'use client';

import Link from 'next/link';
import { TreePine, ArrowLeft, Search } from 'lucide-react';

export default function NotFound() {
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
          <div className="h-14 w-14 rounded-md bg-surface-sunken flex items-center justify-center mx-auto mb-4">
            <Search className="h-7 w-7 text-muted-foreground" />
          </div>

          <div className="font-mono text-4xl font-bold text-accent-forest/50 mb-2">404</div>
          <h1 className="font-heading font-semibold text-xl text-foreground mb-2">Page not found</h1>
          <p className="text-muted-foreground text-sm mb-6">
            This page doesn&apos;t exist or has been moved. Check the URL or return to your workspace.
          </p>

          <div className="flex flex-col gap-2.5">
            <Link
              href="/dashboard"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-forest hover:bg-canopy-mid text-white text-sm font-medium rounded-md transition-colors"
            >
              <ArrowLeft className="h-4 w-4" /> Back to Dashboard
            </Link>
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-border-subtle hover:bg-surface-sunken text-foreground text-sm font-medium rounded-md transition-colors"
            >
              Go to homepage
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
