/**
 * Browser-level проверки периметра: TC-16-10, TC-16-11, TC-16-12, TC-16-13.
 *
 * Проверяется поведение настоящего Chromium, а не только HTTP-ответ:
 * чужой origin не может прочитать данные и не может изменить состояние,
 * sandboxed-iframe отклоняется, DNS rebinding не проходит проверку `Host`,
 * а навигационный same-origin form POST отклоняется perimeter'ом.
 *
 * Сценарии выполняются против production-сборки: backend отдаёт API и frontend
 * с одного origin, отдельный fixture-сервер поднимает страницу чужого origin
 * (`scripts/e2e-server.mjs`).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { expect, test } from '@playwright/test';

const HOSTILE_PORT = Number(process.env['MIG_E2E_HOSTILE_PORT'] ?? '4321');
const HOSTILE_URL = `http://127.0.0.1:${HOSTILE_PORT}`;

/** Порт backend стенда: тот же, что и в `playwright.config.ts`. */
const BACKEND_PORT = Number(process.env['MIG_E2E_PORT'] ?? '3210');

/** Корень storage стенда: тот же, что и в `playwright.config.ts`. */
const STORAGE_ROOT = resolve(process.env['MIG_E2E_STORAGE_ROOT'] ?? 'tmp/e2e-storage');

/** Файл БД стенда: проверка состояния идёт напрямую, мимо API. */
const DATABASE_PATH = join(STORAGE_ROOT, 'database', 'mig-studio.db');

/** Файл лога backend: отклонение perimeter'а должно остаться в журнале. */
const BACKEND_LOG_PATH = resolve(process.env['MIG_E2E_BACKEND_LOG'] ?? 'tmp/e2e-backend.log');

/** Имя проекта, который попытался бы создать навигационный POST. */
const NAVIGATION_PROJECT_NAME = 'Проект навигационной формы';

/**
 * `node:sqlite` в Node 24 помечен как experimental.
 *
 * Предупреждение не относится к проверке и только шумит в выводе прогона,
 * поэтому оно отфильтровывается, а все остальные предупреждения сохраняются.
 */
process.removeAllListeners('warning');
process.on('warning', (warning) => {
  if (warning.name !== 'ExperimentalWarning') {
    console.warn(warning);
  }
});

/** Снимок состояния БД, которое не должно измениться после отказа. */
interface DatabaseState {
  readonly projects: number;
  readonly auditLogs: number;
}

/** Читает счётчики строк `projects` и `audit_logs` из файла БД стенда. */
function readDatabaseState(): DatabaseState {
  const database = new DatabaseSync(DATABASE_PATH);
  try {
    const projects = database.prepare('SELECT COUNT(*) AS total FROM projects').get() as
      | { total: number }
      | undefined;
    const auditLogs = database.prepare('SELECT COUNT(*) AS total FROM audit_logs').get() as
      | { total: number }
      | undefined;
    return {
      projects: Number(projects?.total ?? 0),
      auditLogs: Number(auditLogs?.total ?? 0),
    };
  } finally {
    database.close();
  }
}

/** Ждёт появления строки в логе backend: запись пишется асинхронно. */
async function waitForBackendLog(needle: string, timeoutMs = 10_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const text = existsSync(BACKEND_LOG_PATH) ? readFileSync(BACKEND_LOG_PATH, 'utf8') : '';
    if (text.includes(needle)) {
      return text;
    }
    if (Date.now() >= deadline) {
      return text;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
}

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
      const response = await page.goto(`http://attack.test:${BACKEND_PORT}/api/v1/projects`);
      expect(response?.status()).toBe(403);
      const body = (await response?.text()) ?? '';
      expect(body).toContain('HOST_NOT_ALLOWED');
    } finally {
      await context.close();
    }
  });

  test('TC-16-13: навигационный same-origin form POST отклоняется', async ({ page }) => {
    const before = readDatabaseState();

    // Страница собственного origin: форма отправляется навигацией, без
    // custom-заголовка `X-Mig-Request`, то есть ровно так, как это делает
    // classic cross-site POST.
    await page.goto('/');

    const [response] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          candidate.request().method() === 'POST' &&
          candidate.url().endsWith('/api/v1/projects'),
      ),
      page.evaluate((projectName) => {
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = '/api/v1/projects';
        form.hidden = true;

        const field = document.createElement('input');
        field.type = 'hidden';
        field.name = 'name';
        field.value = projectName;
        form.appendChild(field);
        document.body.appendChild(form);

        // Отправка вынесена в отдельную задачу: навигация уничтожает контекст
        // страницы, и `evaluate` не должен её дожидаться.
        window.setTimeout(() => form.submit(), 0);
      }, NAVIGATION_PROJECT_NAME),
    ]);

    expect(response.status()).toBe(403);
    const body = await response.text();
    expect(body).toContain('CROSS_SITE_REQUEST_BLOCKED');

    // Состояние не изменилось: проект не создан, запись в журнал не внесена.
    const after = readDatabaseState();
    expect(after.projects).toBe(before.projects);
    expect(after.auditLogs).toBe(before.auditLogs);

    const projects = await page.request.get('/api/v1/projects');
    expect(projects.status()).toBe(200);
    const items = (await projects.json()) as { name: string }[];
    expect(items.some((project) => project.name === NAVIGATION_PROJECT_NAME)).toBe(false);

    // Отклонение зафиксировано в backend log с указанием класса отказа.
    const log = await waitForBackendLog('CROSS_SITE_REQUEST_BLOCKED');
    expect(log).toContain('perimeter.rejected');
    expect(log).toContain('CROSS_SITE_REQUEST_BLOCKED');
  });
});
