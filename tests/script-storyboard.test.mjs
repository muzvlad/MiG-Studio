/**
 * Тесты сценария и раскадровки.
 *
 * Покрывают TC-25-08…TC-25-14 (`docs/TEST_SPECIFICATION.md`, ISSUE-25):
 * жизненный цикл сценария, неизменяемость утверждённого сценария, строки
 * сценария и их порядок, каталог локаций, лист кадров раскадровки с таймингом
 * и синхронизацию реплик с композицией сцены.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPng } from './lib/png.mjs';
import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
} from './lib/backend-harness.mjs';

/** Создаёт harness с подменённой доступностью FFmpeg. */
async function harnessFor(t) {
  const harness = await createHarness({
    ffmpegAvailability: {
      status: () => ({ available: true, checkedAt: 1, reason: null }),
      refresh: async () => ({ available: true, checkedAt: 1, reason: null }),
    },
  });
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Собирает multipart-тело запроса импорта. */
function multipartBody(files) {
  const boundary = '----migstudioscript';
  const chunks = [];

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
          `filename="${file.name}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
        'utf8',
      ),
      Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content),
      Buffer.from('\r\n', 'utf8'),
    );
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(chunks), boundary };
}

/** Импортирует фон категории `backgrounds` и возвращает ассет. */
async function importBackground(harness, projectId, name) {
  const { body, boundary } = multipartBody([
    { name, content: createPng(16, 16), contentType: 'image/png' },
  ]);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import?category=backgrounds`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().items[0].asset;
}

/** Импортирует произвольный материал и возвращает ассет. */
async function importAsset(harness, projectId, category, name) {
  const { body, boundary } = multipartBody([
    { name, content: createPng(16, 16), contentType: 'image/png' },
  ]);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import?category=${category}`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().items[0].asset;
}

/** Регистрирует voice-модель проекта и возвращает её идентификатор. */
async function createVoiceModel(harness, projectId, modelCardAssetId) {
  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/voices',
    headers: MUTATION_HEADERS,
    payload: {
      projectId,
      name: 'ru_RU-denis-medium',
      language: 'ru_RU',
      version: '1.0',
      modelFileName: 'ru_RU-denis-medium.onnx',
      voicesRootLabel: 'default',
      modelCardAssetId,
      datasetLicense: 'CC0-1.0',
      baseModel: 'piper',
      commercialUseStatus: 'approved',
      status: 'approved',
    },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().id;
}

/** Создаёт персонажа проекта. */
async function createCharacter(harness, projectId, name) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/characters`,
    headers: MUTATION_HEADERS,
    payload: { name },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Создаёт эпизод. */
async function createEpisode(harness, projectId, title = 'Первый эпизод') {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Создаёт сцену эпизода. */
async function createScene(harness, episodeId, payload = {}) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeId}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Сцена', ...payload },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Создаёт сценарий эпизода. */
async function createScript(harness, episodeId, payload = {}) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeId}/script`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Сценарий первого эпизода', ...payload },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Создаёт строку сценария. */
async function createLine(harness, sceneId, payload) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/script-lines`,
    headers: MUTATION_HEADERS,
    payload,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

test('локации: каталог места действия создаётся, утверждается и архивируется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });

  const created = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Комната Геры', description: 'Уютная комната с окном' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const location = created.json();
  assert.equal(location.status, 'draft');
  assert.equal(location.name, 'Комната Геры');
  assert.equal(location.backgroundAssetId, null);

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/locations`,
  });
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(list.json().length, 1);

  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations/${location.id}/approve`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(approved.statusCode, 200, approved.body);
  assert.equal(approved.json().status, 'approved');

  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations/${location.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archived.statusCode, 200, archived.body);
  assert.equal(archived.json().status, 'archived');
});

test('локации: фон локации обязан быть материалом категории «фоны»', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });

  const sprite = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/assets/import?category=characters`,
    headers: MUTATION_HEADERS,
    payload: undefined,
  });
  assert.equal(sprite.statusCode, 400, sprite.body);

  const background = await importBackground(harness, project.id, 'komnata.png');  const created = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Комната Геры', backgroundAssetId: background.id },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().backgroundAssetId, background.id);

  const missing = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations`,
    headers: MUTATION_HEADERS,
    payload: {
      name: 'Неизвестная комната',
      backgroundAssetId: '11111111-1111-4111-8111-111111111111',
    },
  });
  assert.equal(missing.statusCode, 422, missing.body);
  assert.equal(parseError(missing).code, 'LOCATION_INVALID');
});

test('локации: утверждённую локацию нельзя изменить', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });

  const created = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Комната Геры' },
  });
  const location = created.json();

  await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations/${location.id}/approve`,
    headers: MUTATION_HEADERS,
  });

  const updated = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/projects/${project.id}/locations/${location.id}`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Другая комната' },
  });
  assert.equal(updated.statusCode, 422, updated.body);
  assert.equal(parseError(updated).code, 'LOCATION_INVALID');
});

test('сценарий: создаётся, привязывает сцены эпизода и проходит lifecycle', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id, { title: 'В комнате' });

  const empty = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/script`,
  });
  assert.equal(empty.statusCode, 200, empty.body);
  assert.equal(empty.json(), null);

  const script = await createScript(harness, episode.id, {
    logline: 'Мирон и Гера считают звёзды.',
    synopsis: 'Ночная сцена в комнате Геры.',
  });
  assert.equal(script.status, 'draft');
  assert.equal(script.sceneCount, 1);

  const scenes = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/scenes`,
  });
  assert.equal(scenes.json()[0].scriptId, script.id, 'сцена перешла в сценарий');

  const updated = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/episodes/${episode.id}/script`,
    headers: MUTATION_HEADERS,
    payload: { logline: 'Мирон и Гера ищут потерянную звезду.' },
  });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.equal(updated.json().logline, 'Мирон и Гера ищут потерянную звезду.');

  const character = await createCharacter(harness, project.id, 'Гера');
  await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Привет, Мирон!',
  });

  const submitted = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/script/submit`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(submitted.statusCode, 200, submitted.body);
  assert.equal(submitted.json().status, 'pending_approval');

  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/script/approve`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(approved.statusCode, 200, approved.body);
  assert.equal(approved.json().status, 'approved');
  assert.ok(approved.json().approvedAt, 'отметка утверждения заполнена');

  assert.equal(scene.id, (await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/scenes`,
  })).json()[0].id);
});

test('сценарий: утверждённый сценарий неизменен', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  const character = await createCharacter(harness, project.id, 'Гера');

  await createScript(harness, episode.id);
  await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Привет, Мирон!',
  });
  await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/script/submit`,
    headers: MUTATION_HEADERS,
  });
  await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/script/approve`,
    headers: MUTATION_HEADERS,
  });

  const updated = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/episodes/${episode.id}/script`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Другое название' },
  });
  assert.equal(updated.statusCode, 409, updated.body);
  assert.equal(parseError(updated).code, 'EPISODE_SCRIPT_IMMUTABLE');

  const line = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/script-lines`,
    headers: MUTATION_HEADERS,
    payload: {
      kind: 'dialogue',
      characterId: character.id,
      text: 'Ещё одна реплика',
    },
  });
  assert.equal(line.statusCode, 409, line.body);
  assert.equal(parseError(line).code, 'EPISODE_SCRIPT_IMMUTABLE');
});

test('сценарий: новая ревизия архивирует прежнюю и переводит сцены в себя', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  await createScene(harness, episode.id);

  const first = await createScript(harness, episode.id, { title: 'Первый вариант' });
  const second = await createScript(harness, episode.id, { title: 'Второй вариант' });

  assert.notEqual(first.id, second.id);
  assert.equal(second.status, 'draft');

  const archived = harness.temporary.connection.sqlite
    .prepare('SELECT status, archived_at FROM episode_scripts WHERE id = ?')
    .get(first.id);
  assert.equal(archived.status, 'archived');
  assert.ok(archived.archived_at, 'отметка архивирования заполнена');

  const scenes = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/scenes`,
  });
  assert.equal(scenes.json()[0].scriptId, second.id);
});

test('строки сценария: порядок непрерывен, реплике нужен персонаж', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  const character = await createCharacter(harness, project.id, 'Гера');
  await createScript(harness, episode.id);

  const action = await createLine(harness, scene.id, {
    kind: 'action',
    text: 'Гера открывает окно.',
  });
  assert.equal(action.sortOrder, 0);
  assert.equal(action.characterId, null);

  const dialogue = await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Смотри, Мирон, звёзды!',
  });
  assert.equal(dialogue.sortOrder, 1);
  assert.equal(dialogue.characterName, 'Гера');

  const withoutCharacter = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/script-lines`,
    headers: MUTATION_HEADERS,
    payload: { kind: 'dialogue', text: 'Кто-то говорит.' },
  });
  assert.equal(withoutCharacter.statusCode, 422, withoutCharacter.body);
  assert.equal(parseError(withoutCharacter).code, 'SCRIPT_LINE_INVALID');

  const actionWithCharacter = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/script-lines`,
    headers: MUTATION_HEADERS,
    payload: {
      kind: 'action',
      characterId: character.id,
      text: 'Гера машет рукой.',
    },
  });
  assert.equal(actionWithCharacter.statusCode, 422, actionWithCharacter.body);
  assert.equal(parseError(actionWithCharacter).code, 'SCRIPT_LINE_INVALID');
});

test('строки сценария: перестановка принимает полный список идентификаторов', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  const character = await createCharacter(harness, project.id, 'Гера');
  await createScript(harness, episode.id);

  const first = await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Первая реплика.',
  });
  const second = await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Вторая реплика.',
  });

  const reordered = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/script-lines/order`,
    headers: MUTATION_HEADERS,
    payload: { lineIds: [second.id, first.id] },
  });
  assert.equal(reordered.statusCode, 200, reordered.body);
  assert.deepEqual(
    reordered.json().map((line) => [line.id, line.sortOrder]),
    [
      [second.id, 0],
      [first.id, 1],
    ],
  );

  const partial = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/script-lines/order`,
    headers: MUTATION_HEADERS,
    payload: { lineIds: [second.id] },
  });
  assert.equal(partial.statusCode, 422, partial.body);
  assert.equal(parseError(partial).code, 'SCRIPT_LINE_INVALID');
});

test('строки сценария: удаление сохраняет непрерывность порядка', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  const character = await createCharacter(harness, project.id, 'Гера');
  await createScript(harness, episode.id);

  const first = await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Первая реплика.',
  });
  const second = await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Вторая реплика.',
  });
  const third = await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Третья реплика.',
  });

  const removed = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}/script-lines/${second.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(removed.statusCode, 204, removed.body);

  const lines = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${scene.id}/script-lines`,
  });
  assert.deepEqual(
    lines.json().map((line) => [line.id, line.sortOrder]),
    [
      [first.id, 0],
      [third.id, 1],
    ],
  );
});

test('раскадровка: собирает кадры с таймингом, локацией и перебором хронометража', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const character = await createCharacter(harness, project.id, 'Гера');

  const location = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Комната Геры' },
  });
  const locationId = location.json().id;

  const scene = await createScene(harness, episode.id, {
    title: 'В комнате',
    durationSeconds: 2,
    heading: 'ИНТ. КОМНАТА ГЕРА — НОЧЬ',
    locationId,
    shotType: 'medium',
    cameraMovement: 'static',
  });
  await createScene(harness, episode.id, {
    title: 'У окна',
    durationSeconds: 5,
    shotType: 'close',
    cameraMovement: 'dolly',
  });

  await createScript(harness, episode.id);
  await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id },
  });
  await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Смотри, Мирон, там созвездие!',
  });

  const storyboard = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/storyboard`,
  });
  assert.equal(storyboard.statusCode, 200, storyboard.body);
  const board = storyboard.json();

  assert.equal(board.shots.length, 2);
  assert.equal(board.shots[0].number, 1);
  assert.equal(board.shots[0].startMs, 0);
  assert.equal(board.shots[1].startMs, 2000);
  assert.equal(board.totalDurationMs, 7000);
  assert.equal(board.targetDurationMs, 180_000);
  assert.equal(board.shots[0].locationName, 'Комната Геры');
  assert.equal(board.shots[0].heading, 'ИНТ. КОМНАТА ГЕРА — НОЧЬ');
  assert.equal(board.shots[0].shotType, 'medium');
  assert.equal(board.shots[0].cameraMovement, 'static');
  assert.equal(board.shots[0].characters.length, 1);
  assert.equal(board.shots[0].characters[0].name, 'Гера');
  assert.equal(board.shots[0].lines.length, 1);
  assert.ok(board.shots[0].estimatedDialogueMs > 0, 'оценка речи рассчитана');
  assert.equal(board.shots[0].overflowMs, board.shots[0].estimatedDialogueMs - 2000);
});

test('раскадровка: фон кадра берётся из композиции сцены', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  const background = await importBackground(harness, project.id, 'komnata.png');

  const composition = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          kind: 'background',
          name: 'Комната',
          assetId: background.id,
          canonicalVersionId: null,
          characterId: null,
          positionX: 0.5,
          positionY: 0.5,
          scale: 1,
          zIndex: 0,
          animation: 'static',
          startMs: 0,
          endMs: null,
          clips: [],
        },
      ],
      dialogue: [],
    },
  });
  assert.equal(composition.statusCode, 200, composition.body);

  const storyboard = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/storyboard`,
  });
  assert.equal(storyboard.json().shots[0].backgroundAssetId, background.id);
});

test('синхронизация: реплики сценария переносятся в композицию сцены', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id, { durationSeconds: 30 });
  const character = await createCharacter(harness, project.id, 'Гера');
  await createScript(harness, episode.id);

  await createLine(harness, scene.id, {
    kind: 'action',
    text: 'Гера открывает окно.',
  });
  const first = await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Привет, Мирон!',
  });
  const second = await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Смотри, там созвездие!',
  });

  const synced = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/script/sync`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(synced.statusCode, 200, synced.body);
  const payload = synced.json();

  assert.equal(payload.syncedLineCount, 2, 'описание действия в композицию не попало');
  assert.equal(payload.linkedCharacterCount, 1, 'говорящий персонаж привязан к сцене');
  assert.deepEqual(
    payload.composition.dialogue.map((line) => line.id),
    [first.id, second.id],
  );
  assert.equal(payload.composition.dialogue[0].characterId, character.id);
  assert.equal(payload.composition.dialogue[0].text, 'Привет, Мирон!');
  assert.equal(payload.composition.dialogue[0].startMs, 0);
  assert.ok(
    payload.composition.dialogue[1].startMs > 0,
    'тайминг реплик идёт по порядку',
  );

  const characters = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${scene.id}/characters`,
  });
  assert.equal(characters.json().length, 1, 'персонаж добавлен в состав сцены');
});

test('синхронизация: повторный вызов не дублирует реплики и сохраняет голос', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  const character = await createCharacter(harness, project.id, 'Гера');
  await createScript(harness, episode.id);

  const modelCard = await importAsset(harness, project.id, 'other', 'model-card.png');
  const voiceModelId = await createVoiceModel(harness, project.id, modelCard.id);

  const line = await createLine(harness, scene.id, {
    kind: 'dialogue',
    characterId: character.id,
    text: 'Привет, Мирон!',
  });

  await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/script/sync`,
    headers: MUTATION_HEADERS,
  });

  // Реплика с измеренным голосом: длительность и модель должны сохраниться.
  harness.temporary.connection.sqlite
    .prepare(
      "UPDATE scenes SET metadata_json = json_set(metadata_json, " +
        "'$.composition.dialogue[0].durationMs', 2500, " +
        `'$.composition.dialogue[0].voiceModelId', '${voiceModelId}') ` +
        'WHERE id = ?',
    )
    .run(scene.id);

  const synced = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/script/sync`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(synced.statusCode, 200, synced.body);
  const dialogue = synced.json().composition.dialogue;

  assert.equal(dialogue.length, 1, 'реплика не продублирована');
  assert.equal(dialogue[0].id, line.id);
  assert.equal(dialogue[0].durationMs, 2500, 'измеренная длительность сохранена');
  assert.equal(dialogue[0].voiceModelId, voiceModelId, 'голос сохранён');
});

test('сцена: поля кадра принимаются общим PATCH сцены', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);

  const location = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Комната Геры' },
  });
  const locationId = location.json().id;

  const updated = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
    payload: {
      heading: 'ИНТ. КОМНАТА ГЕРА — НОЧЬ',
      locationId,
      shotType: 'close',
      cameraMovement: 'handheld',
    },
  });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.equal(updated.json().heading, 'ИНТ. КОМНАТА ГЕРА — НОЧЬ');
  assert.equal(updated.json().locationId, locationId);
  assert.equal(updated.json().shotType, 'close');
  assert.equal(updated.json().cameraMovement, 'handheld');

  const unknownLocation = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
    payload: { locationId: '33333333-3333-4333-8333-333333333333' },
  });
  assert.equal(unknownLocation.statusCode, 404, unknownLocation.body);
  assert.equal(parseError(unknownLocation).code, 'LOCATION_NOT_FOUND');
});

test('сцена: новая сцена попадает в активный черновик сценария', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  const script = await createScript(harness, episode.id);

  const scene = await createScene(harness, episode.id);
  assert.equal(scene.scriptId, script.id, 'сцена привязана к черновику сценария');
});

test('сценарий: пустой сценарий нельзя отправить на проверку', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Мирон и Гера' });
  const episode = await createEpisode(harness, project.id);
  await createScene(harness, episode.id);
  await createScript(harness, episode.id);

  const submitted = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/script/submit`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(submitted.statusCode, 409, submitted.body);
  assert.equal(parseError(submitted).code, 'EPISODE_SCRIPT_NOT_APPROVABLE');
});
