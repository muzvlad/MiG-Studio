/**
 * Ответ `PATCH /scenes/:id` совпадает с сохранённой строкой (ADR-058).
 *
 * Покрывает TC-21-04:
 *
 * - ответ содержит сохранённую композицию сцены, а не переданный запрос;
 * - повторное чтение возвращает то же значение;
 * - идемпотентный PATCH не пишет в аудит список изменённых полей.
 *
 * Тесты выполняются против собранного backend и реальной временной SQLite.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  selectRow,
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

/** Сохраняет композицию сцены: она попадает в метаданные сцены. */
async function saveComposition(harness, sceneId) {
  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${sceneId}/composition`,
    headers: MUTATION_HEADERS,
    payload: { layers: [], dialogue: [] },
  });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}
/** Возвращает последнюю запись аудита о сцене. */
function lastSceneAudit(harness, sceneId) {
  return selectRow(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'scene.updated' AND entity_id = ? " +
      'ORDER BY created_at DESC, rowid DESC LIMIT 1',
    sceneId,
  );
}

test('TC-21-04: ответ PATCH сцены содержит сохранённую композицию', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  await saveComposition(harness, scene.id);

  const response = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
    payload: { metadata: { note: 'Правка заметок' } },
  });

  assert.equal(response.statusCode, 200, response.body);
  const metadata = response.json().metadata;
  assert.equal(metadata.note, 'Правка заметок');
  assert.deepEqual(metadata.composition, {
    version: 1,
    layers: [],
    dialogue: [],
  });

  const reread = await inject(harness, { method: 'GET', url: `/api/v1/scenes/${scene.id}` });
  assert.equal(reread.statusCode, 200, reread.body);
  assert.deepEqual(reread.json().metadata, metadata);
});

test('TC-21-04: идемпотентный PATCH сцены не пишет изменённые поля', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  await saveComposition(harness, scene.id);

  const first = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
    payload: { metadata: { note: 'Правка заметок' }, title: 'Первая сцена' },
  });
  assert.equal(first.statusCode, 200, first.body);

  const second = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
    payload: { metadata: { note: 'Правка заметок' }, title: 'Первая сцена' },
  });
  assert.equal(second.statusCode, 200, second.body);
  assert.deepEqual(second.json().metadata, first.json().metadata);

  const audit = lastSceneAudit(harness, scene.id);
  const details = JSON.parse(audit.details_json);
  assert.deepEqual(details.fields, []);
});
