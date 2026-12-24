import { test, expect } from '@playwright/test';

/**
 * Lightweight production-readiness checks.
 * These do not require an authenticated session.
 */
test.describe('Production readiness', () => {
  test('manifest is served', async ({ request, baseURL }) => {
    const resp = await request.get(`${baseURL}/manifest.webmanifest`);
    expect(resp.ok()).toBeTruthy();
    const body = await resp.json();
    expect(body.name).toBeTruthy();
    expect(body.start_url).toBe('/');
  });

  test('robots.txt is restrictive', async ({ request, baseURL }) => {
    const resp = await request.get(`${baseURL}/robots.txt`);
    expect(resp.ok()).toBeTruthy();
    const text = await resp.text();
    expect(text).toMatch(/Disallow:/i);
  });

  test('llms.txt is present', async ({ request, baseURL }) => {
    const resp = await request.get(`${baseURL}/llms.txt`);
    expect(resp.ok()).toBeTruthy();
  });
});
