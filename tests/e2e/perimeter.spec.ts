/**
 * Browser-level проверки периметра: TC-16-10, TC-16-11, TC-16-12.
 *
 * Проверяется поведение настоящего Chromium, а не только HTTP-ответ:
 * чужой origin не может прочитать данные и не может изменить состояние,
 * sandboxed-iframe отклоняется, а DNS rebinding не проходит проверку `Host`.
 *
 * Сценарии выполняются против production-сборки: backend отдаёт API и frontend
 * с одного origin, отдельный fixture-сервер поднимает страницу чужого origin
 * (`scripts/e2e-server.mjs`).
 */
import { expect, test } from '@playwright/test';

const HOSTILE_PORT = Number(process.env['MIG_E2E_HOSTILE_PORT'] ?? '4321');
const HOSTILE_URL = `http://127.0.0.1:${HOSTILE_PORT}`;

test.describe('browser perimeter', () => {
  test('TC-16-10: чужой origin не читает данные и не меняет состояние', async ({ page }) => {
    await page.goto(HOSTILE_URL);

    const result = page.locator('#result');

    // Чтение: браузер блокирует ответ чужого origin.
    await page.locator('#read').click();
    await expect(result).not.toHaveAttribute('data-state', 'idle');
    await expect(result).toHaveAttribute('data-state', 'failed');

    // Запись: запрос с чужого origin не должен изменить состояние.
    await page.locator('#write').click();
    await expect(result).toHaveAttribute('data-state', 'failed');

    // Проверка на самом backend: проект чужого origin не создан.
    const projects = await page.request.get('/api/v1/projects');
    expect(projects.status()).toBe(200);
    const items = (await projects.json()) as { name: string }[];
    expect(items.some((project) => project.name === 'Проект чужого origin')).toBe(false);
  });

  test('TC-16-10: preflight чужого origin отклоняется', async ({ request }) => {
    const response = await request.fetch('/api/v1/projects', {
      method: 'OPTIONS',
      headers: {
        origin: HOSTILE_URL,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-mig-request',
      },
    });

    expect(response.status()).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ORIGIN_NOT_ALLOWED');
    expect(response.headers()['access-control-allow-origin']).toBeUndefined();
  });

  test('TC-16-11: sandboxed iframe получает отказ', async ({ page }) => {
    await page.goto(HOSTILE_URL);

    // Страница помещается в sandboxed-iframe: origin становится `null`.
    const frame = page.frameLocator('iframe[data-testid="sandbox"]');
    await frame.locator('#read').click();

    await expect(frame.locator('#result')).toHaveAttribute('data-state', 'failed');
  });

  test('TC-16-11: origin `null` отклоняется сервером', async ({ request }) => {
    const response = await request.fetch('/api/v1/projects', {
      headers: { origin: 'null' },
    });

    expect(response.status()).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  test('TC-16-12: DNS rebinding отклоняется проверкой Host', async ({ browser }) => {
    // Имя атакующего домена разрешается в loopback, но заголовок `Host`
    // остаётся чужим: именно его проверяет perimeter.
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      const response = await page.goto('http://attack.test:3210/api/v1/projects');
      expect(response?.status()).toBe(403);
      const body = (await response?.text()) ?? '';
      expect(body).toContain('HOST_NOT_ALLOWED');
    } finally {
      await context.close();
    }
  });
});
