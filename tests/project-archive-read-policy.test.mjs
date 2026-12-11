/**
 * Единая политика доступа к архивному проекту (ADR-058).
 *
 * Покрывает TC-21-05:
 *
 * - чтение данных архивного проекта разрешено во всех модулях;
 * - запись в архивный проект запрещена во всех модулях.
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
  parseError,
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

/** Архивирует проект. */
async function archiveProject(harness, projectId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200, response.body);
}

test('TC-21-05: архивный проект читается во всех модулях', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  await archiveProject(harness, project.id);

  const reads = [
    `/api/v1/projects/${project.id}`,
    `/api/v1/projects/${project.id}/episodes`,
    `/api/v1/episodes/${episode.id}`,
    `/api/v1/episodes/${episode.id}/scenes`,
    `/api/v1/scenes/${scene.id}`,
    `/api/v1/projects/${project.id}/characters`,
    `/api/v1/projects/${project.id}/canonical-assets`,
    `/api/v1/projects/${project.id}/output-profiles`,
    `/api/v1/projects/${project.id}/assets`,
    `/api/v1/projects/${project.id}/bible`,
    `/api/v1/projects/${project.id}/production-settings`,
  ];

  for (const url of reads) {
    const response = await inject(harness, { method: 'GET', url });
    assert.equal(response.statusCode, 200, `${url}: ${response.body}`);
  }

  const episodes = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/episodes`,
  });
  assert.equal(episodes.json().length, 1);

  const scenes = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/scenes`,
  });
  assert.equal(scenes.json().length, 1);
});

test('TC-21-05: запись в архивный проект запрещена во всех модулях', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  const profile = selectRow(
    harness,
    "SELECT * FROM output_profiles WHERE project_id = ? AND role = 'master'",
    project.id,
  );
  await archiveProject(harness, project.id);

  const writes = [
    {
      method: 'POST',
      url: `/api/v1/projects/${project.id}/episodes`,
      payload: { episodeNumber: 2, title: 'Второй эпизод' },
    },
    {
      method: 'PATCH',
      url: `/api/v1/episodes/${episode.id}`,
      payload: { title: 'Переименованный эпизод' },
    },
    {
      method: 'POST',
      url: `/api/v1/episodes/${episode.id}/scenes`,
      payload: { title: 'Вторая сцена' },
    },
    {
      method: 'PATCH',
      url: `/api/v1/scenes/${scene.id}`,
      payload: { title: 'Переименованная сцена' },
    },
    {
      method: 'POST',
      url: `/api/v1/projects/${project.id}/characters`,
      payload: { name: 'Новый персонаж' },
    },
    {
      method: 'PATCH',
      url: `/api/v1/projects/${project.id}/output-profiles/${profile.id}`,
      payload: { name: 'Переименованный профиль' },
    },
    {
      method: 'PUT',
      url: `/api/v1/projects/${project.id}/production-settings`,
      payload: { fps: 30 },
    },
  ];

  for (const write of writes) {
    const response = await inject(harness, {
      method: write.method,
      url: write.url,
      headers: MUTATION_HEADERS,
      payload: write.payload,
    });
    assert.equal(response.statusCode, 409, `${write.url}: ${response.body}`);
    assert.equal(parseError(response).code, 'PROJECT_ARCHIVED');
  }
});
