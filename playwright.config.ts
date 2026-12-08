import { defineConfig, devices } from '@playwright/test';

/**
 * Конфигурация браузерных проверок этапа 6.
 *
 * Сценарии идут против production-сборки: один backend отдаёт и API, и
 * собранный frontend (`http://127.0.0.1:3210`). Отдельный fixture-сервер
 * поднимает страницу «чужего» origin для TC-16-10 и TC-16-11.
 *
 * `webServer` поднимает backend с чистым storage root: состояние тестов не
 * зависит от локальных данных пользователя.
 */
const BACKEND_PORT = Number(process.env['MIG_E2E_PORT'] ?? '3210');
const HOSTILE_PORT = Number(process.env['MIG_E2E_HOSTILE_PORT'] ?? '4321');
const STORAGE_ROOT = process.env['MIG_E2E_STORAGE_ROOT'] ?? 'tmp/e2e-storage';

export const E2E_BASE_URL = `http://127.0.0.1:${BACKEND_PORT}`;
export const E2E_HOSTILE_URL = `http://127.0.0.1:${HOSTILE_PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './tmp/e2e-artifacts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: E2E_BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    launchOptions: {
      args: [
        // DNS rebinding: имя атакующего домена разрешается в loopback, но
        // заголовок `Host` остаётся чужим — perimeter отклоняет такой запрос.
        '--host-resolver-rules=MAP attack.test 127.0.0.1',
      ],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'node scripts/e2e-server.mjs',
    url: `${E2E_BASE_URL}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      MIG_STORAGE_ROOT: STORAGE_ROOT,
      MIG_BACKEND_PORT: String(BACKEND_PORT),
      MIG_LOG_LEVEL: 'warn',
      MIG_E2E_HOSTILE_PORT: String(HOSTILE_PORT),
    },
  },
});
