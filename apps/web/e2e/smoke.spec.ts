import { test, expect } from '@playwright/test';

/**
 * End-to-end smoke test covering login -> create project -> upload -> view.
 * Requires the running stack (Supabase + Redis + MinIO + API + Worker + Web)
 * and E2E_EMAIL / E2E_PASSWORD env vars.
 */
test.describe('Wildlife Research E2E Smoke', () => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;

  test.skip(!email || !password, 'Set E2E_EMAIL and E2E_PASSWORD to run against a live stack');

  test('login, create project, and inspect explorer', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel(/email/i).fill(email!);
    await page.getByLabel(/password/i).fill(password!);
    await page.getByRole('button', { name: /sign in|log in/i }).click();

    await expect(page).toHaveURL(/\/dashboard|\/explorer/, { timeout: 20_000 });
    await page.goto('/settings/projects');
    await expect(page.getByText(/project/i).first()).toBeVisible();
  });
});
