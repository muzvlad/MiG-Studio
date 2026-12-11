/**
 * Проверка ролей профиля выдачи в эпизодах (ADR-058).
 *
 * Покрывает TC-21-01…TC-21-03:
 *
 * - TC-21-01: правка эпизода не зависит от состояния профиля своей роли;
 * - TC-21-02: назначение роли без активного профиля отклоняется;
 * - TC-21-03: архивирование профиля, используемого эпизодом, отклоняется.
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
async function createEpisode(harness, projectId, body = {}) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод', ...body },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Возвращает профиль выдачи проекта по роли. */
function profileByRole(harness, projectId, role) {
  const row = selectRow(
    harness,
    'SELECT * FROM output_profiles WHERE project_id = ? AND role = ?',
    projectId,
    role,
  );
  assert.ok(row, `профиль роли ${role} существует`);
  return row;
}

/**
 * Архивирует профиль напрямую в БД.
 *
 * Так воспроизводится состояние, достижимое до ADR-058: профиль роли
 * архивирован, а эпизод продолжает на него ссылаться.
 */
function archiveProfileInDatabase(harness, profileId) {
  harness.temporary.connection.sqlite
    .prepare("UPDATE output_profiles SET status = 'archived' WHERE id = ?")
    .run(profileId);
}

test('TC-21-01: правка эпизода не зависит от состояния профиля своей роли', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);

  // Профиль вторичной роли архивирован, но роль в эпизоде не меняется.
  archiveProfileInDatabase(harness, profileByRole(harness, project.id, 'adapted').id);

  const response = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/episodes/${episode.id}`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Переименованный эпизод' },
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().title, 'Переименованный эпизод');
  assert.equal(response.json().secondaryProfileRole, 'adapted');
});

test('TC-21-02: назначение роли без активного профиля отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id, {
    secondaryProfileRole: 'master',
  });

  archiveProfileInDatabase(harness, profileByRole(harness, project.id, 'adapted').id);

  const response = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/episodes/${episode.id}`,
    headers: MUTATION_HEADERS,
    payload: { secondaryProfileRole: 'adapted' },
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'OUTPUT_PROFILE_ROLE_MISSING');

  const row = selectRow(harness, 'SELECT secondary_profile_role FROM episodes WHERE id = ?', episode.id);
  assert.equal(row.secondary_profile_role, 'master');
});

test('TC-21-03: архивирование профиля, используемого эпизодом, отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  await createEpisode(harness, project.id);

  const adapted = profileByRole(harness, project.id, 'adapted');
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/output-profiles/${adapted.id}/archive`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'OUTPUT_PROFILE_IN_USE');

  const row = selectRow(harness, 'SELECT status FROM output_profiles WHERE id = ?', adapted.id);
  assert.equal(row.status, 'active');
});

test('TC-21-03: профиль без ссылок эпизодов архивируется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const adapted = profileByRole(harness, project.id, 'adapted');
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/output-profiles/${adapted.id}/archive`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().status, 'archived');
});
