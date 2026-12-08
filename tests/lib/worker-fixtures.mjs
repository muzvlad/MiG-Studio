/**
 * Хелперы тестов Worker Protocol.
 *
 * Тесты запускают настоящие процессы worker'ов: fixture-worker'ы лежат в
 * `tests/fixtures/workers` и реализуют минимальную часть протокола вручную.
 * Общий каркас позволяет проверять негативные сценарии, которые невозможно
 * получить от корректного встроенного worker'а.
 */
import { join } from 'node:path';

import { repoRoot } from './backend-harness.mjs';

/**
 * Уменьшенные таймауты Job Manager для тестов.
 *
 * Документальные значения (15 s / 60 s / 30 s) слишком велики для модульных
 * тестов: тесты проверяют ту же логику, но с сокращённым временем ожидания.
 */
export const FAST_JOB_TIMEOUTS = {
  heartbeatIntervalMs: 100,
  workerTimeoutMs: 800,
  cancelWindowMs: 800,
  schedulerIntervalMs: 50,
};

/**
 * Создаёт registry с одним fixture-worker'ом.
 *
 * @param {object} modules загруженные модули backend
 * @param {object} options параметры worker'а
 */
export function createFixtureRegistry(modules, options) {
  const {
    key = 'fixture-worker',
    file,
    jobTypes = ['diagnostic.demo'],
  } = options ?? {};

  const registry = modules.integrations.createWorkerRegistry();
  registry.register({
    key,
    jobTypes,
    launch: () => ({
      command: process.execPath,
      args: [join(repoRoot, 'tests', 'fixtures', 'workers', file)],
    }),
    capabilities: jobTypes,
  });

  return registry;
}
