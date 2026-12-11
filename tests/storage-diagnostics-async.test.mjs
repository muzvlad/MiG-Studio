/**
 * Диагностика хранилища не блокирует event loop и переживает исчезновение файлов.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.13 (P2).
 * Спецификация: `docs/specs/028-query-performance-data-growth.md`.
 *
 * Обход дерева асинхронный: соседний запрос обслуживается, пока идёт сканирование.
 * Файл, исчезнувший во время обхода, пропускается, а не роняет диагностику.
 * Результат кэшируется на короткий TTL и сбрасывается после операций над файлами.
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { createHarness, createProject, inject, MUTATION_HEADERS } from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Создаёт каталог с заданным числом файлов. */
function createTree(harness, directory, fileCount) {
  const root = join(harness.config.storageRoot, directory);
  mkdirSync(root, { recursive: true });

  for (let index = 0; index < fileCount; index += 1) {
    writeFileSync(join(root, `file-${index}.bin`), Buffer.alloc(16, index % 251));
  }

  return root;
}

test('TC-20-03: диагностика хранилища возвращает отчёт асинхронно', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  createTree(harness, join('assets', project.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 5);

  const report = await harness.composition.storageDiagnostics.scan();

  assert.equal(report.orphans.length, 5, 'все файлы без владельца найдены');
  assert.equal(report.orphanMaxAgeHours, 24);
});

test('TC-20-03: соседний запрос обслуживается во время сканирования', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  createTree(harness, join('assets', project.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 2000);

  // Сканирование запускается без ожидания: соседний запрос должен успеть
  // обслужиться, пока обход дерева ещё идёт.
  const scan = harness.composition.storageDiagnostics.scan();
  const health = await inject(harness, { method: 'GET', url: '/api/v1/health' });

  assert.equal(health.statusCode, 200, health.body);

  const report = await scan;
  assert.equal(report.orphans.length, 2000);
});

test('TC-20-03: файл, исчезнувший во время обхода, не роняет диагностику', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const root = createTree(
    harness,
    join('assets', project.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    3,
  );

  // Файл исчезает после того, как каталог перечислен, но до проверки его
  // состояния: обход не должен падать на `ENOENT`.
  const vanishing = join(root, 'file-1.bin');
  const original = harness.composition.storageDiagnostics.scan;
  const scan = original.call(harness.composition.storageDiagnostics);

  rmSync(vanishing, { force: true });

  const report = await scan;
  assert.equal(report.orphans.length, 2, 'исчезнувший файл пропущен, остальные найдены');
});

test('TC-20-03: повторная проверка в пределах TTL использует кэш', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const root = createTree(
    harness,
    join('assets', project.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    1,
  );

  const first = await harness.composition.storageDiagnostics.scan();
  assert.equal(first.orphans.length, 1);

  // Новый файл появляется после проверки: в пределах TTL отчёт не меняется.
  writeFileSync(join(root, 'file-late.bin'), Buffer.alloc(16));
  const second = await harness.composition.storageDiagnostics.scan();
  assert.equal(second.orphans.length, 1, 'кэш вернул прежний результат');
  assert.equal(second.checkedAt, first.checkedAt);

  // Сброс кэша пересчитывает состав storage.
  harness.composition.storageDiagnostics.invalidate();
  const third = await harness.composition.storageDiagnostics.scan();
  assert.equal(third.orphans.length, 2, 'после сброса кэша найден новый файл');
});

test('TC-20-03: импорт ассета сбрасывает кэш диагностики', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const first = await harness.composition.storageDiagnostics.scan();
  assert.equal(first.orphans.length, 0);

  const boundary = '----migstoragediagnostics';
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
        'filename="кадр.png"\r\nContent-Type: application/octet-stream\r\n\r\n',
      'utf8',
    ),
    Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
      0xae, 0x42, 0x60, 0x82,
    ]),
    Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
  ]);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/assets/import`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);

  const after = await harness.composition.storageDiagnostics.scan();
  assert.equal(
    after.orphans.length,
    0,
    'файл ассета имеет владельца и не попадает в отчёт',
  );
  assert.notEqual(
    after.checkedAt,
    first.checkedAt,
    'кэш сброшен: проверка выполнена заново',
  );
});

test('TC-20-03: маршрут диагностики отвечает тем же контрактом', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  createTree(harness, join('assets', project.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 2);

  const response = await inject(harness, {
    method: 'GET',
    url: '/api/v1/diagnostics/storage',
  });

  assert.equal(response.statusCode, 200, response.body);
  const payload = response.json();
  assert.equal(payload.orphanMaxAgeHours, 24);
  assert.equal(payload.orphans.length, 2);
  assert.equal(typeof payload.checkedAt, 'string');
});
