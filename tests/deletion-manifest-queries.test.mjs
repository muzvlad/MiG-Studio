/**
 * Операция карантина не перечитывает манифест на каждой строке.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.11 (P2).
 * Спецификация: `docs/specs/028-query-performance-data-growth.md`.
 *
 * Манифест читается один раз после цикла перемещений и складывается в карту по
 * идентификатору. Переходы состояний записываются пачками: одна транзакция на
 * операцию, а не по одной на файл.
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  captureSql,
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  selectRows,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Создаёт эпизод через API. */
async function createEpisode(harness, projectId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Создаёт сцену через API. */
async function createScene(harness, episodeId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeId}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Первая сцена' },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/**
 * Создаёт сцену с заданным числом файлов.
 *
 * Файлы различаются содержимым: одинаковые файлы схлопываются по checksum.
 */
async function sceneWithFiles(harness, projectId, fileCount) {
  const episode = await createEpisode(harness, projectId);
  const scene = await createScene(harness, episode.id);
  const sceneRoot = join(harness.config.storageRoot, 'projects', projectId, 'scenes', scene.id);
  mkdirSync(join(sceneRoot, 'renders'), { recursive: true });

  for (let index = 0; index < fileCount; index += 1) {
    writeFileSync(
      join(sceneRoot, 'renders', `frame-${index}.png`),
      Buffer.from([index % 251, index % 251, index % 251, 0x00]),
    );
  }

  return scene;
}

test('TC-20-05: удаление каталога с файлами выполняет единичное число запросов к манифесту', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const scene = await sceneWithFiles(harness, project.id, 200);

  const capture = captureSql(harness);
  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });
  capture.stop();

  assert.equal(response.statusCode, 200, response.body);

  const manifestStatements = capture.statements.filter((statement) =>
    /deletion_manifest_entries/iu.test(statement),
  );
  assert.ok(
    manifestStatements.length <= 12,
    `число запросов к манифесту не растёт вместе с числом файлов: ${manifestStatements.length}`,
  );

  const updates = manifestStatements.filter((statement) => /^\s*update\b/iu.test(statement));
  assert.ok(
    updates.length <= 4,
    `состояние манифеста обновляется пачками: ${updates.length} обновлений`,
  );
});

test('TC-20-05: манифест удалённой сцены содержит запись на каждый файл', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const scene = await sceneWithFiles(harness, project.id, 20);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);

  const entries = selectRows(harness, 'SELECT * FROM deletion_manifest_entries');
  assert.equal(entries.length, 20, 'в манифесте по записи на каждый файл');
  assert.ok(
    entries.every((entry) => entry.move_state === 'verified'),
    'все файлы подтверждены по checksum',
  );
});

test('TC-20-05: отметка времени подтверждения у каждой записи своя', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const scene = await sceneWithFiles(harness, project.id, 3);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);

  const entries = selectRows(harness, 'SELECT * FROM deletion_manifest_entries');
  assert.ok(
    entries.every((entry) => typeof entry.verified_at === 'number'),
    'у каждой записи есть отметка подтверждения',
  );
  assert.ok(
    entries.every((entry) => typeof entry.moved_at === 'number'),
    'у каждой записи есть отметка перемещения',
  );
});
