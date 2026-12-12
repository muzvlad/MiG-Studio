/**
 * Stage 18: контроль качества эпизода.
 *
 * Preflight — производная проверка: она ничего не сохраняет, а всегда
 * отражает текущее состояние. Тест проверяет, что проверка находит все
 * блокирующие дефекты кадра и честно различает «готово к сборке» и «можно
 * работать, но есть замечания» (TC-27-04…TC-27-11, `docs/TEST_SPECIFICATION.md`,
 * ISSUE-27).
 */
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
} from './lib/backend-harness.mjs';
import { createPng } from './lib/png.mjs';
import { createWav, multipartBody } from './lib/production-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Создаёт эпизод и указанное число сцен. */
async function createEpisodeWithScenes(harness, projectId, count = 1) {
  const episodeResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(episodeResponse.statusCode, 201, episodeResponse.body);
  const episode = episodeResponse.json();

  const scenes = [];
  for (let index = 0; index < count; index += 1) {
    const sceneResponse = await inject(harness, {
      method: 'POST',
      url: `/api/v1/episodes/${episode.id}/scenes`,
      headers: MUTATION_HEADERS,
      payload: { title: `Сцена ${index + 1}` },
    });
    assert.equal(sceneResponse.statusCode, 201, sceneResponse.body);
    scenes.push(sceneResponse.json());
  }

  return { episode, scenes };
}

/** Импортирует файл в проект через Asset Manager. */
async function importAsset(harness, projectId, name, content, category) {
  const { body, boundary } = multipartBody([
    {
      name,
      content,
      contentType: name.endsWith('.png') ? 'image/png' : 'audio/wav',
    },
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

/**
 * Ставит композицию сцены.
 *
 * Реплика без голоса допустима: постановка сцены не требует озвучки, а
 * контроль качества обязан показать, что голос не прикреплён.
 */
async function composeScene(harness, scene, options) {
  const layer =
    options.background === null && options.canonicalVersionId === undefined
      ? null
      : {
          id: '77777777-7777-4777-8777-777777777777',
          kind: 'background',
          name: 'Фон',
          assetId:
            options.canonicalVersionId === undefined
              ? (options.background?.id ?? null)
              : null,
          canonicalVersionId: options.canonicalVersionId ?? null,
          characterId: null,
          positionX: 0.5,
          positionY: 0.5,
          scale: 1,
          zIndex: 0,
          animation: 'static',
          startMs: 0,
          endMs: null,
        };

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: layer === null ? [] : [layer],
      dialogue:
        options.audio === null
          ? []
          : [
              {
                id: '99999999-9999-4999-8999-999999999999',
                characterId: null,
                text: 'Привет!',
                voiceModelId: null,
                audioAssetId: options.audio.id,
                startMs: 0,
                durationMs: options.durationMs ?? 1000,
              },
            ],
    },
  });
  assert.equal(response.statusCode, 200, response.body);
}

/** Читает отчёт контроля качества эпизода. */
async function readPreflight(harness, episodeId) {
  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episodeId}/preflight`,
  });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

/** Коды находок отчёта. */
function codesOf(report, sceneId = null) {
  return report.findings
    .filter((finding) => sceneId === null || finding.sceneId === sceneId)
    .map((finding) => finding.code);
}

test('TC-27-04: сцена без слоёв блокирует эпизод', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, false);
  assert.equal(report.readyToAssemble, false);
  assert.ok(report.errorCount >= 1, 'пустая сцена — блокирующая находка');
  assert.ok(codesOf(report, scenes[0].id).includes('PREFLIGHT_SCENE_EMPTY'));
  assert.equal(report.scenes.length, 1);
  assert.equal(report.scenes[0].current, false);
  assert.equal(report.scenes[0].staleJobId, null);
});

test('TC-27-05: материал слоя, отсутствующий в каталоге, блокирует эпизод', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);
  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  await composeScene(harness, scenes[0], { background, audio: null });

  // Материал исчез из каталога: сцена ссылается на то, чего больше нет.
  harness.temporary.connection.sqlite
    .prepare('DELETE FROM assets WHERE id = ?')
    .run(background.id);

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, false);
  assert.ok(codesOf(report, scenes[0].id).includes('PREFLIGHT_ASSET_INVALID'));
});

test('TC-27-06: исчезнувший файл материала блокирует эпизод', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);
  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  await composeScene(harness, scenes[0], { background, audio: null });

  rmSync(join(harness.temporary.storageRoot, background.storedPath));

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, false);
  assert.ok(codesOf(report, scenes[0].id).includes('PREFLIGHT_ASSET_FILE_MISSING'));
});

test('TC-27-07: материал в архиве блокирует эпизод', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);
  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  await composeScene(harness, scenes[0], { background, audio: null });

  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/assets/${background.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archived.statusCode, 200, archived.body);

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, false);
  assert.ok(codesOf(report, scenes[0].id).includes('PREFLIGHT_ASSET_INVALID'));
});

test('TC-27-08: реплика без голоса блокирует эпизод', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);
  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  const voice = await importAsset(
    harness,
    project.id,
    'Реплика.wav',
    createWav({ seconds: 1.5 }),
    'audio',
  );

  // Реплика есть, а голоса нет: постановка допускает, контроль качества — нет.
  await composeScene(harness, scenes[0], { background, audio: { ...voice, id: voice.id } });
  const composition = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${scenes[0].id}/composition`,
  });
  assert.equal(composition.statusCode, 200, composition.body);

  harness.temporary.connection.sqlite
    .prepare(
      "UPDATE scenes SET metadata_json = json_set(metadata_json, '$.composition.dialogue[0].audioAssetId', NULL) WHERE id = ?",
    )
    .run(scenes[0].id);

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, false);
  assert.ok(codesOf(report, scenes[0].id).includes('PREFLIGHT_AUDIO_MISSING'));
});

test('TC-27-09: пустой аудиофайл реплики блокирует эпизод', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);
  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  const voice = await importAsset(
    harness,
    project.id,
    'Реплика.wav',
    createWav({ seconds: 1.5 }),
    'audio',
  );
  await composeScene(harness, scenes[0], { background, audio: voice });

  writeFileSync(join(harness.temporary.storageRoot, voice.storedPath), Buffer.alloc(0));

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, false);
  assert.ok(codesOf(report, scenes[0].id).includes('PREFLIGHT_AUDIO_EMPTY'));
});

test('TC-27-10: неутверждённая каноническая версия блокирует эпизод', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);

  const characterResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Мирон' },
  });
  assert.equal(characterResponse.statusCode, 201, characterResponse.body);
  const character = characterResponse.json();

  const asset = await importAsset(
    harness,
    project.id,
    'Кадр.png',
    createPng(320, 180, { r: 90, g: 40, b: 20 }),
    'characters',
  );

  const canonicalResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/canonical-assets/${character.id}/versions`,
    headers: MUTATION_HEADERS,
    payload: { assetId: asset.id, kind: 'model_sheet' },
  });
  assert.equal(canonicalResponse.statusCode, 201, canonicalResponse.body);
  const canonicalAsset = canonicalResponse.json();
  const version = canonicalAsset.versions[0];

  const submitted = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${canonicalAsset.id}/versions/${version.id}/submit`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(submitted.statusCode, 200, submitted.body);
  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${canonicalAsset.id}/versions/${version.id}/approve`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(approved.statusCode, 200, approved.body);

  await composeScene(harness, scenes[0], {
    background: null,
    audio: null,
    canonicalVersionId: version.id,
  });

  // Версия отозвана: кадр ссылается на версию, которая больше не утверждена.
  harness.temporary.connection.sqlite
    .prepare(
      "UPDATE canonical_asset_versions SET status = 'archived', archived_at = ? WHERE id = ?",
    )
    .run(Date.now(), version.id);

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, false);
  assert.ok(codesOf(report, scenes[0].id).includes('PREFLIGHT_CANONICAL_INVALID'));
});

test('TC-27-11: реплика длиннее сцены — предупреждение, а не блокировка', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);
  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  const voice = await importAsset(
    harness,
    project.id,
    'Реплика.wav',
    createWav({ seconds: 45 }),
    'audio',
  );
  await composeScene(harness, scenes[0], { background, audio: voice, durationMs: 45_000 });

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, true, 'длинная реплика не мешает производству');
  assert.equal(report.errorCount, 0);
  assert.ok(codesOf(report, scenes[0].id).includes('PREFLIGHT_DIALOGUE_OVERFLOW'));
  assert.ok(report.warningCount >= 1);
});

test('TC-27-11: без master-профиля эпизод не проходит контроль качества', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);
  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  await composeScene(harness, scenes[0], { background, audio: null });

  const profiles = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/output-profiles`,
  });
  assert.equal(profiles.statusCode, 200, profiles.body);
  const master = profiles.json().find((profile) => profile.role === 'master');
  assert.ok(master !== undefined, 'в проекте есть master-профиль');

  // Доменное правило не даёт архивировать профиль, пока его использует
  // эпизод, поэтому состояние «эпизод без активного master-профиля»
  // воспроизводится на уровне базы: так выглядит повреждённая база после
  // восстановления из копии.
  harness.temporary.connection.sqlite
    .prepare("UPDATE output_profiles SET status = 'archived' WHERE id = ?")
    .run(master.id);

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, false);
  assert.ok(codesOf(report).includes('PREFLIGHT_MASTER_PROFILE_MISSING'));
});

test('TC-27-11: готовый кадр без ошибок оставляет эпизод готовым к сборке', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);
  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  await composeScene(harness, scenes[0], { background, audio: null });

  const report = await readPreflight(harness, episode.id);

  assert.equal(report.passed, true);
  assert.equal(report.readyToAssemble, false, 'кадр ещё не отрисован');
  assert.ok(codesOf(report, scenes[0].id).includes('PREFLIGHT_RENDER_MISSING'));
  assert.equal(report.scenes[0].current, false);
  assert.equal(report.scenes[0].staleJobId, null);
});
