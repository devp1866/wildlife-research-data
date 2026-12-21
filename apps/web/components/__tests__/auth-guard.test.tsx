import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const pushMock = vi.fn();
let mockSnapshot: { initialized: boolean; session: { user: { id: string }; access_token: string } | null } = { initialized: true, session: null };

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/lib/supabase-client', () => ({
  subscribeAuth: () => () => {},
  getAuthSnapshot: () => mockSnapshot,
  getServerAuthSnapshot: () => ({ initialized: false, session: null }),
  getCachedSession: vi.fn(async () => mockSnapshot.session),
}));

import { AuthGuard } from '../auth-guard';

describe('AuthGuard', () => {
  beforeEach(() => {
    pushMock.mockClear();
  });

  it('redirects unauthenticated visitors to /login and hides private children', async () => {
    mockSnapshot = { initialized: true, session: null };
    render(
      <AuthGuard>
        <div>Secret Research Data</div>
      </AuthGuard>
    );

    expect(screen.queryByText('Secret Research Data')).not.toBeInTheDocument();
    expect(screen.getByText(/Loading workspace/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/login');
    });
  });

  it('renders protected children when a session is active', () => {
    mockSnapshot = { initialized: true, session: { user: { id: 'u1' }, access_token: 'tok' } };
    render(
      <AuthGuard>
        <div>Secret Research Data</div>
      </AuthGuard>
    );

    expect(screen.getByText('Secret Research Data')).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });
});
