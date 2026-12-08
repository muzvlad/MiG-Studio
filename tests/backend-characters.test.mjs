/**
 * Тесты домена персонажей и межпроектной ссылочной целостности.
 *
 * Покрывают TC-05-10 (уровень домена/API) и доменные правила персонажей:
 * уникальность имени в проекте, запрет изменений в архивном проекте.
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
  selectRows,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t, options) {
  const harness = await createHarness(options);
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Создаёт персонажа через API. */
async function createCharacter(harness, projectId, body = {}) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/characters`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Мирон', ...body },
  });
}

/** Создаёт эпизод и сцену через API. */
async function createScene(harness, projectId) {
  const episode = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(episode.statusCode, 201, episode.body);

  const scene = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.json().id}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Первая сцена' },
  });
  assert.equal(scene.statusCode, 201, scene.body);
  return scene.json();
}

test('TC-05-10: frontend не может обойти запрет через подмену тела запроса', async (t) => {
  const harness = await harnessFor(t);
  const first = await createProject(harness, { name: 'Первый проект' });
  const second = await createProject(harness, { name: 'Второй проект' });

  const scene = await createScene(harness, first.id);
  const foreignCharacter = await createCharacter(harness, second.id, { name: 'Чужой персонаж' });
  assert.equal(foreignCharacter.statusCode, 201);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { characterId: foreignCharacter.json().id },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(parseError(response).code, 'CROSS_PROJECT_REFERENCE');

  const links = selectRows(
    harness,
    'SELECT * FROM scene_characters WHERE scene_id = ?',
    scene.id,
  );
  assert.equal(links.length, 0, 'связь не создана');
  assert.equal(
    selectRows(
      harness,
      'SELECT * FROM scene_characters WHERE character_id = ?',
      foreignCharacter.json().id,
    ).length,
    0,
  );
});

test('имя персонажа уникально в пределах проекта', async (t) => {
  const harness = await harnessFor(t);
  const first = await createProject(harness, { name: 'Первый проект' });
  const second = await createProject(harness, { name: 'Второй проект' });

  const created = await createCharacter(harness, first.id, { name: 'Мирон' });
  assert.equal(created.statusCode, 201);

  const conflict = await createCharacter(harness, first.id, { name: 'Мирон' });
  assert.equal(conflict.statusCode, 409);
  assert.equal(parseError(conflict).code, 'CHARACTER_NAME_CONFLICT');

  // В другом проекте то же имя допустимо.
  const other = await createCharacter(harness, second.id, { name: 'Мирон' });
  assert.equal(other.statusCode, 201);

  assert.equal(
    selectRows(harness, "SELECT * FROM characters WHERE name = 'Мирон'").length,
    2,
  );
});

test('персонаж создаётся с нормализованными полями и approval status', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await createCharacter(harness, project.id, {
    name: 'Гера',
    description: 'Серебристая лиса',
    age: '8',
    height: '120',
    appearanceFeatures: 'Серебристая шерсть',
    personalityFeatures: 'Любопытная',
    speechStyle: 'Короткие фразы',
    approvalStatus: 'pending_approval',
    additionalMetadata: { voice: 'female-a' },
  });

  assert.equal(response.statusCode, 201);
  const body = response.json();
  assert.equal(body.name, 'Гера');
  assert.equal(body.approvalStatus, 'pending_approval');
  assert.deepEqual(body.additionalMetadata, { voice: 'female-a' });
  assert.equal(typeof body.createdAt, 'string');
  assert.equal(new Date(body.createdAt).toISOString(), body.createdAt);

  const row = selectRow(harness, 'SELECT * FROM characters WHERE id = ?', body.id);
  assert.equal(row.project_id, project.id);
  assert.equal(row.approval_status, 'pending_approval');
  assert.equal(JSON.parse(row.additional_metadata_json).voice, 'female-a');
});

test('связь сцены с персонажем создаётся один раз и идемпотентна', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const scene = await createScene(harness, project.id);
  const character = await createCharacter(harness, project.id, { name: 'Мирон' });

  const first = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.json().id },
  });
  assert.equal(first.statusCode, 204);

  const second = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.json().id },
  });
  assert.equal(second.statusCode, 204);

  const links = selectRows(
    harness,
    'SELECT * FROM scene_characters WHERE scene_id = ?',
    scene.id,
  );
  assert.equal(links.length, 1);
  assert.equal(links[0].project_id, project.id);
});

test('изменение персонажа в архивном проекте запрещено', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const character = await createCharacter(harness, project.id, { name: 'Мирон' });
  assert.equal(character.statusCode, 201);

  const archive = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archive.statusCode, 200);

  const response = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/characters/${character.json().id}`,
    headers: MUTATION_HEADERS,
    payload: { description: 'Новое описание' },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(parseError(response).code, 'PROJECT_ARCHIVED');

  const row = selectRow(harness, 'SELECT * FROM characters WHERE id = ?', character.json().id);
  assert.equal(row.description, '');
});
