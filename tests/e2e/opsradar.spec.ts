import { expect, test } from '@playwright/test';

test.describe('OpsRadar Intense Full-Stack E2E & Visual Verification', () => {
  test('war-room boots clean, exercises chaos scenarios, AI Commander Q&A, infra config diff, span explainer, and auto-fix', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto('/war-room');

    await expect(page.getByRole('heading', { name: 'Incident room', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Service Dependency Topology/, level: 2 })).toBeVisible();
    await expect(page.getByText('MESH: HEALTHY').first()).toBeVisible();
    await expect(page.locator('canvas').first()).toBeVisible();

    await expect(page.getByText('Explore a simulated checkout system whose telemetry updates live.')).toBeVisible();
    await page.getByRole('button', { name: 'Explore the service map' }).click();
    await expect(page.getByRole('combobox', { name: 'Inspect a service' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Inspect a service' }).selectOption('checkout-api');
    await expect(page.locator('strong').filter({ hasText: /^checkout-api$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Redis Stall' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Reviewer access' }).click();

    // Test quick scenario pills (Redis Stall -> DB Pool Saturation)
    await page.getByRole('button', { name: 'Redis Stall' }).click();
    await expect(page.getByText(/Executed redis_latency_spike/i)).toBeVisible();

    await page.getByLabel('Chaos fault scenario').selectOption('db_pool_exhaustion');
    const openedIncident = page.waitForResponse(
      (response) => response.url().endsWith('/api/v1/chaos/inject') && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Execute Scenario' }).click();
    const opened = await openedIncident;
    expect(opened.ok()).toBeTruthy();
    const { openedIncident: incident } = await opened.json();
    expect(incident.rootService).toBe('postgres-primary');
    await expect(page.getByText('MESH: CRITICAL').first()).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: test.info().outputPath('warroom.png'), fullPage: true });

    // Jump into AI Commander
    await page.getByRole('group', { name: `Incident ${incident.id}`, exact: true })
      .getByRole('button', { name: 'Summon AI Commander' }).click();
    await expect(page).toHaveURL(new RegExp(`incidentId=${incident.id}$`));
    await expect(page.locator('h1')).toContainText('AI Incident Commander');
    await expect(page.getByText(/ROOT: postgres-primary/i)).toBeVisible();
    await expect(page.getByText(/AI Infra Config Patch:/i)).toBeVisible();
    await page.getByRole('button', { name: 'Copy Config Diff' }).click();
    await expect(page.getByText('Patch Copied!')).toBeVisible();

    // Ask custom triage prompt and quick prompt
    await page.getByLabel('Ask AI Incident Commander').fill('Why is checkout-api timing out?');
    await page.getByRole('button', { name: 'Ask Commander' }).click();
    await expect(page.getByText(/Regarding "Why is checkout-api timing out\?"/i)).toBeVisible();

    await page.getByRole('button', { name: 'Draft Customer Status Update' }).click();
    await expect(page.getByText(/STATUS UPDATE DRAFT/i)).toBeVisible();
    await expect(page.getByText(/AI_COMMANDER_QUERY/).first()).toBeVisible();

    // Click first trace span bar -> AI Span Explainer
    await page.getByText('POST /v1/orders/checkout').first().click();
    await page.getByRole('button', { name: 'Explain Span with AI' }).click();
    await expect(page.getByText(/AI Span Diagnosis/i)).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath('commander.png'), fullPage: true });

    // Apply auto-fix directly from Commander
    await page.getByRole('button', { name: /Apply Auto-Fix/i }).click();
    await expect(page.getByText(/cluster restored to HEALTHY/i)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('duckdb logql, AI log summarizer, AST verifier, slos & otlp ingest emit zero console/network errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto('/logs');

    await expect(page.locator('h1')).toContainText('Zero-Trust DuckDB LogQL');
    await expect(page.getByText(/row\(s\) returned/)).toBeVisible();

    // CI runs without provider credentials and must identify the local summary.
    await page.getByRole('button', { name: 'Summarize Result with AI' }).click();
    await expect(page.getByText('Local summary · AI unavailable')).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: test.info().outputPath('logs.png'), fullPage: true });

    // Verify AST/sandbox guard reports safely cleanly without firing red 400 errors
    await page.getByRole('button', { name: 'Verify SQL Injection Guard' }).click();
    await expect(page.getByText(/BLOCKED SAFELY/i)).toBeVisible();

    // SLOs + OTLP custom span ingestion + GraphQL @BatchMapping
    await page.goto('/slos');
    await expect(page.locator('h1')).toContainText('SLO Error Budgets');
    await page.getByRole('button', { name: 'Ingest OTLP Span' }).click();
    await expect(page.getByText(/total spans in DuckDB/i)).toBeVisible();
    await page.getByRole('button', { name: /Inspect GraphQL/i }).click();
    await expect(page.getByText(/Zero N\+1 DataLoader Pattern/i)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('slos.png'), fullPage: true });

    expect(errors).toEqual([]);
  });

  test('mobile responsive 390px layout across all routes has zero horizontal overflow', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.setViewportSize({ width: 390, height: 844 });
    for (const r of ['/war-room', '/commander', '/logs', '/slos']) {
      await page.goto(r);
      await page.waitForTimeout(250);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(hasOverflow, `Horizontal overflow on mobile route ${r}`).toBe(false);
    }
    await page.goto('/war-room');
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: test.info().outputPath('mobile.png'), fullPage: true });
    expect(errors).toEqual([]);
  });
});
