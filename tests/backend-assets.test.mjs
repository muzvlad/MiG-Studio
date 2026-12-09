/**
 * Тесты домена ассетов: импорт, каталог, связи, ревизии.
 *
 * Покрывают TC-13-01…TC-13-04 на стороне импорта, правила allowlist типов,
 * лимиты импорта, определение MIME по содержимому, дедупликацию по SHA-256 и
 * защиту связанного ассета от удаления (TC-09-03).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  countRows,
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

/** Минимальный корректный PNG: сигнатура плюс пустой блок IEND. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Собирает multipart-тело запроса импорта. */
function multipartBody(files) {
  const boundary = '----migstudioassets';
  const chunks = [];

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
          `filename="${file.name}"\r\nContent-Type: ${file.contentType ?? 'application/octet-stream'}\r\n\r\n`,
        'utf8',
      ),
      Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content),
      Buffer.from('\r\n', 'utf8'),
    );
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(chunks), boundary };
}

/** Выполняет импорт файлов в проект. */
async function importAssets(harness, projectId, files, query = '') {
  const { body, boundary } = multipartBody(files);
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import${query}`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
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

test('импорт файла создаёт ассет с MIME по содержимому и файлом в storage', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await importAssets(harness, project.id, [
    { name: 'Кадр 01.png', content: PNG_BYTES },
  ]);

  assert.equal(response.statusCode, 201, response.body);
  const payload = response.json();
  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].duplicate, false);
  assert.equal(payload.totalBytes, PNG_BYTES.length);

  const asset = payload.items[0].asset;
  assert.equal(asset.name, 'Кадр 01.png');
  assert.equal(asset.mimeType, 'image/png');
  assert.equal(asset.category, 'other');
  assert.equal(asset.status, 'draft');
  assert.equal(asset.isCanonical, false);
  assert.equal(asset.checksumSha256.length, 64);

  const absolutePath = join(harness.config.storageRoot, ...asset.storedPath.split('/'));
  assert.ok(existsSync(absolutePath), 'файл ассета лежит в storage');
  assert.deepEqual(readFileSync(absolutePath), PNG_BYTES);

  const row = selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id);
  assert.ok(row, 'строка ассета создана');
  assert.equal(row.mime_type, 'image/png');
  assert.equal(row.project_id, project.id);
});

test('путь файла не может выйти за пределы каталога ассета', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await importAssets(harness, project.id, [
    { name: '../../escape.png', content: PNG_BYTES },
  ]);

  assert.equal(response.statusCode, 201, response.body);
  const asset = response.json().items[0].asset;

  assert.ok(
    asset.storedPath.startsWith(`assets/${project.id}/${asset.id}/`),
    `путь остаётся внутри каталога ассета: ${asset.storedPath}`,
  );
  assert.ok(!asset.storedPath.includes('..'), 'в пути нет выхода за пределы');
  assert.ok(
    existsSync(join(harness.config.storageRoot, ...asset.storedPath.split('/'))),
    'файл сохранён внутри storage',
  );
});

test('дубликат по SHA-256 в пределах проекта не создаёт второй файл', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const first = await importAssets(harness, project.id, [
    { name: 'Кадр.png', content: PNG_BYTES },
  ]);
  assert.equal(first.statusCode, 201, first.body);
  const firstAsset = first.json().items[0].asset;

  const second = await importAssets(harness, project.id, [
    { name: 'Копия кадра.png', content: PNG_BYTES },
  ]);
  assert.equal(second.statusCode, 201, second.body);
  const secondItem = second.json().items[0];

  assert.equal(secondItem.duplicate, true);
  assert.equal(secondItem.asset.id, firstAsset.id);
  assert.equal(countAssetRows(harness), 1, 'второй ассет не создан');
});

test('содержимое, не соответствующее расширению, отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await importAssets(harness, project.id, [
    { name: 'Не картинка.png', content: Buffer.from('это не png') },
  ]);

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'ASSET_TYPE_MISMATCH');
  assert.equal(countAssetRows(harness), 0);
});

test('тип файла вне allowlist отклоняется до записи', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await importAssets(harness, project.id, [
    { name: 'Скрипт.exe', content: Buffer.from('MZ') },
  ]);

  assert.equal(response.statusCode, 415, response.body);
  assert.equal(parseError(response).code, 'ASSET_TYPE_NOT_ALLOWED');
  assert.equal(countAssetRows(harness), 0);
});

test('лимит размера файла импорта отклоняет файл и сообщает фактическое значение', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  setImportLimits(harness, { maxFileBytes: 16, maxBatchBytes: 1024 });

  const response = await importAssets(harness, project.id, [
    { name: 'Большой.png', content: PNG_BYTES },
  ]);

  assert.equal(response.statusCode, 413, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'ASSET_IMPORT_LIMIT_EXCEEDED');
  assert.equal(error.details.maxFileBytes, 16);
  assert.ok(error.details.actualBytes > 16, 'фактический размер сообщается');
  assert.equal(countAssetRows(harness), 0);
});

test('лимит размера пакета импорта учитывает сумму файлов', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  setImportLimits(harness, { maxFileBytes: 1024, maxBatchBytes: PNG_BYTES.length + 4 });

  const response = await importAssets(harness, project.id, [
    { name: 'Первый.png', content: PNG_BYTES },
    { name: 'Второй.png', content: PNG_BYTES },
  ]);

  assert.equal(response.statusCode, 413, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'ASSET_IMPORT_LIMIT_EXCEEDED');
  assert.equal(error.details.maxBatchBytes, PNG_BYTES.length + 4);
});

test('каталог ассетов фильтруется по категории, статусу и поиску', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const imported = await importAssets(
    harness,
    project.id,
    [
      { name: 'Кадр.png', content: PNG_BYTES },
      { name: 'Дубль.png', content: Buffer.concat([PNG_BYTES, Buffer.from([0x00])]) },
    ],
    '?category=backgrounds',
  );
  assert.equal(imported.statusCode, 201, imported.body);

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets?category=backgrounds`,
  });
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(list.json().length, 2, 'оба файла импортированы как backgrounds');

  const other = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets?category=audio`,
  });
  assert.equal(other.json().length, 0);

  const search = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets?search=Кадр`,
  });
  assert.equal(search.json().length, 1);
  assert.equal(search.json()[0].name, 'Кадр.png');
});

test('ассет связывается со сценой и теряет связь при явном отвязывании', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);

  const imported = await importAssets(harness, project.id, [
    { name: 'Кадр.png', content: PNG_BYTES },
  ]);
  const asset = imported.json().items[0].asset;

  const linked = await inject(harness, {
    method: 'POST',
    url: `/api/v1/assets/${asset.id}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { sceneId: scene.id, purpose: 'фон' },
  });
  assert.equal(linked.statusCode, 200, linked.body);
  assert.deepEqual(linked.json().sceneIds, [scene.id]);

  const unlinked = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(unlinked.statusCode, 200, unlinked.body);
  assert.deepEqual(unlinked.json().sceneIds, []);
});

test('ассет, связанный со сценой, удалить нельзя', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);

  const imported = await importAssets(harness, project.id, [
    { name: 'Кадр.png', content: PNG_BYTES },
  ]);
  const asset = imported.json().items[0].asset;

  await inject(harness, {
    method: 'POST',
    url: `/api/v1/assets/${asset.id}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { sceneId: scene.id },
  });

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'DELETE_TARGET_IN_USE');
  assert.deepEqual(error.details.conflictingSceneIds, [scene.id]);
  assert.ok(selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id), 'ассет на месте');
});

test('архивирование ассета меняет статус и не удаляет файл', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const imported = await importAssets(harness, project.id, [
    { name: 'Кадр.png', content: PNG_BYTES },
  ]);
  const asset = imported.json().items[0].asset;

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/assets/${asset.id}/archive`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().status, 'archived');
  assert.ok(
    existsSync(join(harness.config.storageRoot, ...asset.storedPath.split('/'))),
    'файл остался на месте',
  );
});

test('ревизия ассета связывает предшественника и преемника', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const first = await importAssets(harness, project.id, [
    { name: 'Версия 1.png', content: PNG_BYTES },
  ]);
  const firstAsset = first.json().items[0].asset;

  const second = await importAssets(harness, project.id, [
    { name: 'Версия 2.png', content: Buffer.concat([PNG_BYTES, Buffer.from([0x01])]) },
  ]);
  const secondAsset = second.json().items[0].asset;

  const updated = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/assets/${secondAsset.id}`,
    headers: MUTATION_HEADERS,
    payload: { supersedesAssetId: firstAsset.id },
  });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.equal(updated.json().supersedesAssetId, firstAsset.id);
  assert.equal(updated.json().supersededByAssetId, null);

  const predecessor = await inject(harness, {
    method: 'GET',
    url: `/api/v1/assets/${firstAsset.id}`,
  });
  assert.equal(predecessor.json().supersededByAssetId, secondAsset.id);
});

test('ревизия, у которой предшественник уже заменён, отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const first = await importAssets(harness, project.id, [
    { name: 'Версия 1.png', content: PNG_BYTES },
  ]);
  const firstAsset = first.json().items[0].asset;

  const second = await importAssets(harness, project.id, [
    { name: 'Версия 2.png', content: Buffer.concat([PNG_BYTES, Buffer.from([0x01])]) },
  ]);
  const secondAsset = second.json().items[0].asset;

  const third = await importAssets(harness, project.id, [
    { name: 'Версия 3.png', content: Buffer.concat([PNG_BYTES, Buffer.from([0x02])]) },
  ]);
  const thirdAsset = third.json().items[0].asset;

  await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/assets/${secondAsset.id}`,
    headers: MUTATION_HEADERS,
    payload: { supersedesAssetId: firstAsset.id },
  });

  const response = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/assets/${thirdAsset.id}`,
    headers: MUTATION_HEADERS,
    payload: { supersedesAssetId: firstAsset.id },
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'ASSET_VERSION_CONFLICT');
});

test('canonical projection обычным workflow не удаляется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const imported = await importAssets(harness, project.id, [
    { name: 'Кадр.png', content: PNG_BYTES },
  ]);
  const asset = imported.json().items[0].asset;

  const versionId = createCanonicalVersionFixture(harness, project.id);

  harness.temporary.connection.sqlite
    .prepare('UPDATE assets SET is_canonical = 1, canonical_version_id = ? WHERE id = ?')
    .run(versionId, asset.id);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_DELETE_FORBIDDEN');
  assert.ok(selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id), 'ассет на месте');
  assert.equal(
    countRows(harness, 'deletion_operations'),
    0,
    'операция карантина не создавалась',
  );
});

test('содержимое ассета выдаётся потоком по проверенному пути', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const imported = await importAssets(harness, project.id, [
    { name: 'Кадр.png', content: PNG_BYTES },
  ]);
  const asset = imported.json().items[0].asset;

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/assets/${asset.id}/content`,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.headers['content-type'], 'image/png');
  assert.deepEqual(response.rawPayload, PNG_BYTES);
});

test('импорт в архивный проект отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });

  const response = await importAssets(harness, project.id, [
    { name: 'Кадр.png', content: PNG_BYTES },
  ]);

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'PROJECT_ARCHIVED');
  assert.equal(countAssetRows(harness), 0);
});

test('журнал действий фиксирует импорт и правку ассета', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const imported = await importAssets(harness, project.id, [
    { name: 'Кадр.png', content: PNG_BYTES },
  ]);
  const asset = imported.json().items[0].asset;

  await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
    payload: { description: 'Описание кадра' },
  });

  const actions = selectRows(
    harness,
    'SELECT action FROM audit_logs WHERE entity_id = ? ORDER BY created_at',
    asset.id,
  ).map((row) => row.action);

  assert.deepEqual(actions, ['asset.imported', 'asset.updated']);
});

/** Считает строки таблицы `assets`. */
function countAssetRows(harness) {
  return selectRows(harness, 'SELECT id FROM assets').length;
}

/**
 * Создаёт каноническую версию для проекта.
 *
 * Канонический workflow появляется на этапе 8, поэтому фикстура создаётся
 * напрямую в тестовой БД: тесту нужен лишь валидный `canonical_version_id`.
 */
function createCanonicalVersionFixture(harness, projectId) {
  const sqlite = harness.temporary.connection.sqlite;
  const now = Date.now();

  const character = sqlite
    .prepare(
      'INSERT INTO characters (id, project_id, name, description, age, height, appearance_features, ' +
        "personality_features, speech_style, approval_status, additional_metadata_json, created_at, updated_at) " +
        "VALUES (?, ?, ?, '', '', '', '', '', '', 'draft', '{}', ?, ?)",
    )
    .run('11111111-1111-4111-8111-111111111111', projectId, 'Канонический персонаж', now, now);

  assert.ok(character.changes > 0, 'персонаж создан');

  sqlite
    .prepare(
      'INSERT INTO canonical_assets (id, project_id, character_id, kind, name, description, status, created_at, updated_at) ' +
        "VALUES (?, ?, ?, 'reference', 'Референс', '', 'approved', ?, ?)",
    )
    .run(
      '22222222-2222-4222-8222-222222222222',
      projectId,
      '11111111-1111-4111-8111-111111111111',
      now,
      now,
    );

  sqlite
    .prepare(
      'INSERT INTO canonical_asset_versions (' +
        'id, canonical_asset_id, version_number, original_filename, stored_path, mime_type, ' +
        'size_bytes, checksum_sha256, status, replacement_reason, created_by, created_at, submitted_at, approved_at, archived_at' +
        ") VALUES (?, ?, 1, 'reference.png', 'projects/canonical/reference.png', 'image/png', 1, ?, 'approved', null, 'local_user', ?, ?, ?, null)",
    )
    .run(
      '33333333-3333-4333-8333-333333333333',
      '22222222-2222-4222-8222-222222222222',
      'a'.repeat(64),
      now,
      now,
      now,
    );

  return '33333333-3333-4333-8333-333333333333';
}

/** Записывает лимиты импорта в `app_settings`. */
function setImportLimits(harness, limits) {
  harness.temporary.connection.sqlite
    .prepare(
      'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
    )
    .run('import_limits', JSON.stringify(limits), Date.now());
}
