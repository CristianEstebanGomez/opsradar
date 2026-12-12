import { expect, test } from '@playwright/test';

test('a failed HTTP probe opens an outage and a successful probe records recovery', async ({
  page, request,
}) => {
  test.setTimeout(60_000);
  const target = 'http://127.0.0.1:14210';
  await page.goto('/');
  const service = page.getByRole('article').filter({ hasText: 'Test endpoint' });
  await expect(service.getByText('Operational')).toBeVisible({ timeout: 15_000 });
  await service.getByRole('button', { name: 'Diagnose' }).click();
  await expect(page.getByLabel('HTTP response and elapsed time')).toHaveValue(/curl.*monitor-target:8080/);

  try {
    expect((await request.post(target + '/fail')).ok()).toBeTruthy();
    await expect(service.getByText('Down', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(service.getByText(/HTTP 503/)).toBeVisible();
    await expect(page.getByText('Test endpoint went down')).toBeVisible();
  } finally {
    expect((await request.post(target + '/recover')).ok()).toBeTruthy();
  }
  await expect(service.getByText('Operational')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Test endpoint recovered')).toBeVisible();
});
