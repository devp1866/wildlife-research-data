'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary] Uncaught error:', error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div className="flex flex-col items-center justify-center h-full min-h-50 p-8 text-center">
          <div className="h-12 w-12 rounded-full bg-error/10 flex items-center justify-center mb-4">
            <AlertTriangle className="h-6 w-6 text-error" />
          </div>
          <h3 className="font-heading font-semibold text-foreground mb-1">Something went wrong</h3>
          <p className="text-muted-foreground text-sm mb-4 max-w-xs">
            {this.state.error?.message || 'An unexpected error occurred in this section.'}
          </p>
          <button
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md bg-accent-forest text-white hover:bg-accent-forest/90 transition-colors"
          >
            <RotateCcw className="h-4 w-4" /> Try again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
