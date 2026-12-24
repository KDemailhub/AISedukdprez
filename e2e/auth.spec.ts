import { test, expect } from '@playwright/test';

/**
 * Auth gate smoke tests.
 * The app shows an email/password sign-in screen when no session is present.
 */
test.describe('Auth gate', () => {
  test('renders the sign-in form on first load', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/inKD|KD/i);

    // Either email input is visible, or a clear "Sign in" call to action is.
    const email = page.getByPlaceholder(/email/i).first();
    const signInBtn = page.getByRole('button', { name: /sign in|log in/i }).first();
    await expect(email.or(signInBtn)).toBeVisible({ timeout: 10_000 });
  });

  test('rejects empty submit', async ({ page }) => {
    await page.goto('/');
    const submit = page.getByRole('button', { name: /sign in|log in/i }).first();
    if (await submit.isVisible().catch(() => false)) {
      await submit.click();
      // Native browser validation should keep us on the same screen
      await expect(page).toHaveURL(/\/$|\/login|\/auth/);
    }
  });
});
