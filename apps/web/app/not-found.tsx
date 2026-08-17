import Link from 'next/link';
import type { Metadata } from 'next';
import { TreePine, ArrowLeft, Search } from 'lucide-react';

export const metadata: Metadata = {
  title: '404 — Page Not Found',
  description: 'The page you are looking for does not exist or has been moved.',
};

export default function NotFound() {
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
          <div className="h-16 w-16 rounded-full bg-surface-sunken flex items-center justify-center mx-auto mb-4">
            <Search className="h-8 w-8 text-muted-foreground" />
          </div>

          <div className="font-mono text-5xl font-bold text-accent-forest/30 mb-2">404</div>
          <h1 className="font-heading font-semibold text-xl text-primary mb-2">Page not found</h1>
          <p className="text-muted-foreground text-sm mb-6">
            This page doesn&apos;t exist or has been moved. It may have been a sighting that got away.
          </p>

          <div className="flex flex-col gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-forest hover:bg-accent-forest/90 text-white text-sm font-medium rounded-md transition-colors"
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
