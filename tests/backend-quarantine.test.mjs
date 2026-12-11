/**
 * Тесты workflow карантина: удаление, восстановление, очистка, recovery.
 *
 * Покрывают TC-09-01, TC-09-03, TC-13-01…TC-13-05, TC-13-12, TC-17-01…TC-17-12
 * и TC-11-08 (файлы сцены переносятся в карантин, а не стираются).
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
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

/** Минимальный корректный PNG. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Собирает multipart-тело запроса импорта. */
function multipartBody(name, content) {
  const boundary = '----migstudioquarantine';
  return {
    boundary,
    body: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\n` +
          'Content-Type: application/octet-stream\r\n\r\n',
        'utf8',
      ),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
    ]),
  };
}

/** Импортирует файл в проект и возвращает ассет. */
async function importAsset(harness, projectId, name = 'Кадр.png', content = PNG_BYTES) {
  const { body, boundary } = multipartBody(name, content);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().items[0].asset;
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

/** Абсолютный путь файла внутри storage. */
function absolutePath(harness, relativePath) {
  return join(harness.config.storageRoot, ...relativePath.split('/'));
}

/** Имя файла ассета внутри его каталога. */
function fileNameOf(asset) {
  return asset.storedPath.split('/').pop();
}

test('TC-09-01: удаление ассета переносит файл в карантин и снимает metadata', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(
    selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id),
    undefined,
    'строка ассета удалена',
  );
  assert.ok(
    !existsSync(absolutePath(harness, asset.storedPath)),
    'файл отсутствует по исходному пути',
  );

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  assert.ok(operation, 'операция карантина создана');
  assert.equal(operation.entity_type, 'asset');
  assert.equal(operation.entity_id, asset.id);
  assert.equal(operation.scope, 'file');
  assert.equal(operation.state, 'metadata_deleted');

  const quarantineFile = absolutePath(harness, `${operation.quarantine_root_path}/${fileNameOf(asset)}`);
  assert.ok(existsSync(quarantineFile), 'файл лежит в карантине');
  assert.deepEqual(readFileSync(quarantineFile), PNG_BYTES);

  const audit = selectRow(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'asset.deleted' AND entity_id = ?",
    asset.id,
  );
  assert.ok(audit, 'в журнале действий есть запись об удалении ассета');
});

test('TC-13-01: удаление одного файла создаёт манифест из одной записи', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  const entries = selectRows(harness, 'SELECT * FROM deletion_manifest_entries');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].operation_id, selectRow(harness, 'SELECT id FROM deletion_operations').id);
  assert.equal(entries[0].size_bytes, PNG_BYTES.length);
  assert.equal(entries[0].checksum_sha256, createHash('sha256').update(PNG_BYTES).digest('hex'));
  assert.equal(entries[0].move_state, 'verified');
});

test('TC-11-08: файлы сцены переносятся в карантин, а не стираются', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);

  const sceneRoot = join(
    harness.config.storageRoot,
    'projects',
    project.id,
    'scenes',
    scene.id,
  );
  mkdirSync(join(sceneRoot, 'renders'), { recursive: true });
  writeFileSync(join(sceneRoot, 'renders', 'frame-1.png'), PNG_BYTES);
  writeFileSync(join(sceneRoot, 'notes.txt'), 'заметки', 'utf8');

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(
    selectRow(harness, 'SELECT * FROM scenes WHERE id = ?', scene.id),
    undefined,
    'сцена удалена из БД',
  );

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  assert.ok(operation, 'операция карантина создана');
  assert.equal(operation.scope, 'tree');
  assert.equal(operation.entity_type, 'scene');

  const entries = selectRows(harness, 'SELECT * FROM deletion_manifest_entries ORDER BY relative_path');
  assert.equal(entries.length, 2, 'в манифесте по записи на каждый файл');
  assert.deepEqual(
    entries.map((entry) => entry.relative_path),
    ['notes.txt', 'renders/frame-1.png'],
  );

  assert.ok(
    existsSync(absolutePath(harness, operation.quarantine_root_path)),
    'каталог карантина существует',
  );
  assert.deepEqual(
    readFileSync(absolutePath(harness, `${operation.quarantine_root_path}/renders/frame-1.png`)),
    PNG_BYTES,
    'содержимое файла сохранено в карантине',
  );
});

test('TC-17-02: восстановление возвращает файл и metadata ассета', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${operation.id}/restore`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().outcome, 'restored');

  const restored = selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id);
  assert.ok(restored, 'строка ассета восстановлена');
  assert.equal(restored.stored_path, asset.storedPath);
  assert.ok(
    existsSync(absolutePath(harness, asset.storedPath)),
    'файл вернулся на исходное место',
  );
  assert.deepEqual(readFileSync(absolutePath(harness, asset.storedPath)), PNG_BYTES);
  assert.equal(
    countRows(harness, 'deletion_operations'),
    0,
    'операция карантина завершена',
  );
  assert.ok(
    selectRow(harness, "SELECT * FROM audit_logs WHERE action = 'deletion.restored'"),
    'в журнале действий есть след восстановления',
  );
});

test('TC-17-11: восстановление не перезаписывает существующий файл', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  // Посторонний файл занимает место восстановления.
  const target = absolutePath(harness, asset.storedPath);
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target, 'занято', 'utf8');

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${operation.id}/restore`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'QUARANTINE_RESTORE_TARGET_EXISTS');
  assert.equal(readFileSync(target, 'utf8'), 'занято', 'файл на месте не изменён');
  assert.ok(
    existsSync(absolutePath(harness, `${operation.quarantine_root_path}/${fileNameOf(asset)}`)),
    'файл карантина не потерян',
  );
});

test('TC-17-12: перед восстановлением сверяется checksum файла карантина', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  writeFileSync(
    absolutePath(harness, `${operation.quarantine_root_path}/${fileNameOf(asset)}`),
    'подменено',
    'utf8',
  );

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${operation.id}/restore`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'QUARANTINE_CHECKSUM_MISMATCH');
  assert.ok(
    existsSync(absolutePath(harness, `${operation.quarantine_root_path}/${fileNameOf(asset)}`)),
    'файл карантина остался на месте',
  );
});

test('TC-17-10: без подтверждённой политики автоочистка не выполняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/deletion-operations/cleanup',
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().retentionPolicyConfigured, false);
  assert.deepEqual(response.json().processedOperationIds, []);
  assert.equal(countRows(harness, 'deletion_operations'), 1, 'операция осталась в карантине');
});

test('TC-17-03: очистка обрабатывает только операции старше срока хранения', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  setQuarantinePolicy(harness, { retentionDays: 7, quotaBytes: null, cleanupIntervalMinutes: 360 });

  const fresh = await inject(harness, {
    method: 'POST',
    url: '/api/v1/deletion-operations/cleanup',
    headers: MUTATION_HEADERS,
  });
  assert.equal(fresh.statusCode, 200, fresh.body);
  assert.equal(fresh.json().retentionPolicyConfigured, true);
  assert.deepEqual(fresh.json().processedOperationIds, [], 'свежая операция не очищается');

  // Операция становится старше срока хранения.
  const old = Date.now() - 8 * 24 * 60 * 60 * 1000;
  harness.temporary.connection.sqlite
    .prepare('UPDATE deletion_operations SET created_at = ?, updated_at = ?')
    .run(old, old);

  const stale = await inject(harness, {
    method: 'POST',
    url: '/api/v1/deletion-operations/cleanup',
    headers: MUTATION_HEADERS,
  });
  assert.equal(stale.statusCode, 200, stale.body);
  assert.equal(stale.json().processedOperationIds.length, 1);
  assert.equal(countRows(harness, 'deletion_operations'), 0);
});

test('TC-17-08: после очистки строка операции удаляется, след остаётся в журнале', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${operation.id}/purge`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().outcome, 'completed');
  assert.equal(countRows(harness, 'deletion_operations'), 0);
  assert.equal(countRows(harness, 'deletion_manifest_entries'), 0);
  assert.ok(
    !existsSync(absolutePath(harness, operation.quarantine_root_path)),
    'файл карантина удалён с диска',
  );

  const audit = selectRow(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'deletion.completed' AND entity_id = ?",
    operation.id,
  );
  assert.ok(audit, 'в журнале действий осталась проверяемая запись');
});

test('TC-17-04: гонка восстановления и очистки имеет ровно одного победителя', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');

  const [restore, purge] = await Promise.all([
    inject(harness, {
      method: 'POST',
      url: `/api/v1/deletion-operations/${operation.id}/restore`,
      headers: MUTATION_HEADERS,
    }),
    inject(harness, {
      method: 'POST',
      url: `/api/v1/deletion-operations/${operation.id}/purge`,
      headers: MUTATION_HEADERS,
    }),
  ]);

  const statuses = [restore.statusCode, purge.statusCode].sort();
  assert.deepEqual(
    statuses,
    [200, 409],
    `один запрос выиграл, второй получил отказ: ${restore.body} / ${purge.body}`,
  );
  const loser = restore.statusCode === 409 ? restore : purge;
  assert.equal(parseError(loser).code, 'QUARANTINE_STATE_CHANGED');
});

test('TC-13-05: файл, используемый другой живой сущностью, блокирует удаление', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  // Второй ассет ссылается на тот же файл: удаление файла сломало бы его.
  const other = await importAsset(
    harness,
    project.id,
    'Другой.png',
    Buffer.concat([PNG_BYTES, Buffer.from([0x07])]),
  );

  harness.temporary.connection.sqlite
    .prepare('UPDATE assets SET stored_path = ? WHERE id = ?')
    .run(asset.storedPath, other.id);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'DELETE_TARGET_IN_USE');
  assert.deepEqual(error.details.conflictingAssetIds, [other.id]);
  assert.ok(existsSync(absolutePath(harness, asset.storedPath)), 'файл остался на месте');
  assert.equal(countRows(harness, 'deletion_operations'), 0);
});

test('TC-13-12: символическая ссылка не попадает в манифест', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);

  const sceneRoot = join(harness.config.storageRoot, 'projects', project.id, 'scenes', scene.id);
  mkdirSync(sceneRoot, { recursive: true });
  writeFileSync(join(sceneRoot, 'frame.png'), PNG_BYTES);

  const linkPath = join(sceneRoot, 'link.png');
  try {
    symlinkSync(join(sceneRoot, 'frame.png'), linkPath, 'file');
  } catch {
    // Создание symlink может быть запрещено политикой Windows: сценарий
    // проверяется там, где ОС разрешает ссылки.
    t.skip('создание символической ссылки запрещено');
    return;
  }

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);

  const entries = selectRows(harness, 'SELECT relative_path FROM deletion_manifest_entries');
  assert.deepEqual(
    entries.map((entry) => entry.relative_path),
    ['frame.png'],
    'ссылка в манифест не попала',
  );
  assert.ok(
    selectRow(harness, "SELECT * FROM audit_logs WHERE action = 'deletion.symlink_skipped'"),
    'пропуск ссылки зафиксирован в журнале действий',
  );
});

test('TC-17-05: нехватка свободного места отклоняет удаление на preflight', async (t) => {
  const harness = await harnessFor(t, {
    freeSpaceReader: () => 1,
    quarantineSpaceReserveBytes: 1024,
  });
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'INSUFFICIENT_SPACE_FOR_QUARANTINE');
  assert.ok(error.details.requiredBytes > error.details.freeBytes);
  assert.equal(countRows(harness, 'deletion_operations'), 0, 'операция не создавалась');
  assert.ok(existsSync(absolutePath(harness, asset.storedPath)), 'файл остался на месте');
});

test('TC-09-06: recovery продолжает операцию, прерванную до снятия metadata', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  // Имитация аварии между перемещением файла и коммитом metadata.
  const operationId = '44444444-4444-4444-8444-444444444444';
  const quarantinePath = `quarantine/${operationId}`;
  const fileName = fileNameOf(asset);
  const storedName = asset.storedPath.slice(asset.storedPath.indexOf('/') + 1);

  const quarantineFile = absolutePath(harness, `${quarantinePath}/${fileName}`);
  mkdirSync(join(quarantineFile, '..'), { recursive: true });
  writeFileSync(quarantineFile, PNG_BYTES);
  const originalFile = absolutePath(harness, asset.storedPath);
  writeFileSync(originalFile, PNG_BYTES);

  const checksum = createHash('sha256').update(PNG_BYTES).digest('hex');
  harness.temporary.connection.sqlite
    .prepare(
      'INSERT INTO deletion_operations (id, entity_type, entity_id, scope, root_path, quarantine_root_path, ' +
        'state, manifest_entry_count, total_bytes, restore_payload_json, error_code, created_at, updated_at) ' +
        "VALUES (?, 'asset', ?, 'file', ?, ?, 'prepared', 1, ?, null, null, ?, ?)",
    )
    .run(
      operationId,
      asset.id,
      `assets/${project.id}/${asset.id}`,
      quarantinePath,
      PNG_BYTES.length,
      Date.now(),
      Date.now(),
    );

  harness.temporary.connection.sqlite
    .prepare(
      'INSERT INTO deletion_manifest_entries (operation_id, relative_path, size_bytes, checksum_sha256, ' +
        'original_path, quarantine_path, move_state, moved_at, verified_at, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      operationId,
      fileName,
      PNG_BYTES.length,
      checksum,
      storedName,
      `${quarantinePath}/${fileName}`,
      'moved',
      Date.now(),
      null,
      Date.now(),
    );

  const report = await harness.composition.deletion.runRecovery();

  assert.ok(report.completedOperationIds.includes(operationId), 'операция продолжена');
  assert.equal(
    selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id),
    undefined,
    'metadata ассета снята',
  );
  const operation = selectRow(harness, 'SELECT * FROM deletion_operations WHERE id = ?', operationId);
  assert.equal(operation.state, 'metadata_deleted', 'операция ждёт срока хранения');
  assert.ok(existsSync(quarantineFile), 'файл остался в карантине и не потерян');
});

test('журнал карантина показывает операцию и её манифест', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  const list = await inject(harness, { method: 'GET', url: '/api/v1/deletion-operations' });
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(list.json().items.length, 1);

  const operationId = list.json().items[0].id;
  const detail = await inject(harness, {
    method: 'GET',
    url: `/api/v1/deletion-operations/${operationId}`,
  });
  assert.equal(detail.statusCode, 200, detail.body);
  assert.equal(detail.json().manifest.length, 1);
  assert.equal(detail.json().manifest[0].checksumSha256.length, 64);
  assert.equal(detail.json().manifest[0].moveState, 'verified');
});

test('TC-09-10: диагностика находит файл без владельца и переносит его в карантин', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);
  const orphan = createOrphanFile(harness, project.id);

  // Диагностика находит файл: он не описан ни одной строкой `assets`.
  const diagnostics = await inject(harness, {
    method: 'GET',
    url: '/api/v1/diagnostics/storage',
  });
  assert.equal(diagnostics.statusCode, 200, diagnostics.body);
  assert.equal(diagnostics.json().orphanMaxAgeHours, 24);

  const reported = diagnostics.json().orphans.filter(
    (entry) => entry.relativePath === orphan.relativePath,
  );
  assert.equal(reported.length, 1, 'orphan-файл виден в диагностике');
  assert.equal(reported[0].sizeBytes, PNG_BYTES.length);
  assert.ok(reported[0].ageHours >= 47, 'возраст файла учитывается');

  // Перенос в карантин: файл не удаляется, операция остаётся в журнале.
  const report = await harness.composition.deletion.quarantineOrphanFiles([
    { relativePath: orphan.relativePath },
  ]);
  assert.equal(report.operations.length, 1);
  assert.deepEqual(report.failures, []);

  assert.ok(
    !existsSync(orphan.absolutePath),
    'файл покинул исходное место',
  );
  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  assert.ok(operation, 'операция карантина создана');
  assert.equal(operation.state, 'metadata_deleted');
  assert.ok(
    existsSync(absolutePath(harness, `${operation.quarantine_root_path}/orphan.png`)),
    'файл лежит в карантине',
  );
  assert.deepEqual(
    readFileSync(absolutePath(harness, `${operation.quarantine_root_path}/orphan.png`)),
    PNG_BYTES,
    'содержимое файла не изменилось',
  );

  // Строки `assets` не изменились: у orphan-файла не было владельца.
  assert.ok(
    selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id),
    'ассет остался на месте',
  );
  assert.ok(
    existsSync(absolutePath(harness, asset.storedPath)),
    'файл ассета остался на месте',
  );
});

test('TC-09-10: свежий файл без владельца в карантин не переносится', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const orphan = createOrphanFile(harness, project.id, 'fresh.png', 1);

  const diagnostics = await inject(harness, {
    method: 'GET',
    url: '/api/v1/diagnostics/storage',
  });
  assert.equal(diagnostics.statusCode, 200, diagnostics.body);

  const reported = diagnostics.json().orphans.filter(
    (entry) => entry.relativePath === orphan.relativePath,
  );
  assert.equal(reported.length, 1, 'файл найден диагностикой');
  assert.ok(reported[0].ageHours < 24, 'файл ещё не достиг порога');

  assert.ok(existsSync(orphan.absolutePath), 'файл остался на месте');
  assert.equal(countRows(harness, 'deletion_operations'), 0);
});

test('файл без владельца возвращается из карантина на исходное место', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const orphan = createOrphanFile(harness, project.id);

  const report = await harness.composition.deletion.quarantineOrphanFiles([
    { relativePath: orphan.relativePath },
  ]);
  assert.equal(report.operations.length, 1);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${report.operations[0].id}/restore`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().outcome, 'restored');
  assert.ok(existsSync(orphan.absolutePath), 'файл вернулся на исходное место');
  assert.deepEqual(readFileSync(orphan.absolutePath), PNG_BYTES);
  assert.equal(countRows(harness, 'deletion_operations'), 0);
});

test('TC-09-10: файл сцены без владельца переносится в карантин', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const orphan = createOrphanSceneFile(harness, project.id);

  const diagnostics = await inject(harness, {
    method: 'GET',
    url: '/api/v1/diagnostics/storage',
  });
  assert.equal(diagnostics.statusCode, 200, diagnostics.body);

  const reported = diagnostics.json().orphans.filter(
    (entry) => entry.relativePath === orphan.relativePath,
  );
  assert.equal(reported.length, 1, 'файл сцены виден в диагностике');

  const report = await harness.composition.deletion.quarantineOrphanFiles([
    { relativePath: orphan.relativePath },
  ]);
  assert.equal(report.operations.length, 1);
  assert.ok(!existsSync(orphan.absolutePath), 'файл покинул исходное место');

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  assert.equal(operation.entity_type, 'scene');
  assert.ok(
    existsSync(absolutePath(harness, `${operation.quarantine_root_path}/orphan.png`)),
    'файл лежит в карантине',
  );
});

test('диагностика не считает файлы canonical и manifests orphan-файлами', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  // Канонические файлы и манифесты принадлежат другому workflow: у них нет
  // корня в allowlist удаления, поэтому диагностика их не проверяет.
  const canonical = absolutePath(harness, `projects/${project.id}/canonical/model.png`);
  const manifest = absolutePath(harness, `projects/${project.id}/manifests/render.json`);
  mkdirSync(join(canonical, '..'), { recursive: true });
  mkdirSync(join(manifest, '..'), { recursive: true });
  writeFileSync(canonical, PNG_BYTES);
  writeFileSync(manifest, '{}', 'utf8');

  const diagnostics = await inject(harness, {
    method: 'GET',
    url: '/api/v1/diagnostics/storage',
  });
  assert.equal(diagnostics.statusCode, 200, diagnostics.body);

  const reported = diagnostics.json().orphans.map((entry) => entry.relativePath);
  assert.ok(
    !reported.includes(`projects/${project.id}/canonical/model.png`),
    'файл canonical не считается orphan-файлом',
  );
  assert.ok(
    !reported.includes(`projects/${project.id}/manifests/render.json`),
    'файл манифеста не считается orphan-файлом',
  );
});

/** Записывает политику хранения карантина в `app_settings`. */
function setQuarantinePolicy(harness, policy) {
  harness.temporary.connection.sqlite
    .prepare(
      'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
    )
    .run('quarantine_policy', JSON.stringify(policy), Date.now());
}

/**
 * Создаёт файл без владельца в каталоге ассетов.
 *
 * Возраст файла задаётся явно: диагностика переносит в карантин только файлы
 * старше порога (24 часа).
 */
function createOrphanFile(harness, projectId, fileName = 'orphan.png', ageHours = 48) {
  const assetId = '55555555-5555-4555-8555-555555555555';
  const root = join(harness.config.storageRoot, 'assets', projectId, assetId);
  mkdirSync(root, { recursive: true });

  const filePath = join(root, fileName);
  writeFileSync(filePath, PNG_BYTES);

  const modifiedAt = (Date.now() - ageHours * 60 * 60 * 1000) / 1000;
  utimesSync(filePath, modifiedAt, modifiedAt);

  return {
    relativePath: `assets/${projectId}/${assetId}/${fileName}`,
    absolutePath: filePath,
  };
}

/**
 * Создаёт файл без владельца в каталоге сцены.
 *
 * Строка `scenes` для такого каталога не создаётся: каталог остался от
 * удалённой или потерянной сцены.
 */
function createOrphanSceneFile(harness, projectId, fileName = 'orphan.png', ageHours = 48) {
  const sceneId = '66666666-6666-4666-8666-666666666666';
  const root = join(harness.config.storageRoot, 'projects', projectId, 'scenes', sceneId);
  mkdirSync(root, { recursive: true });

  const filePath = join(root, fileName);
  writeFileSync(filePath, PNG_BYTES);

  const modifiedAt = (Date.now() - ageHours * 60 * 60 * 1000) / 1000;
  utimesSync(filePath, modifiedAt, modifiedAt);

  return {
    relativePath: `projects/${projectId}/scenes/${sceneId}/${fileName}`,
    absolutePath: filePath,
  };
}
