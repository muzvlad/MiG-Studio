/**
 * Тесты канонического workflow: версии, отправка на проверку, атомарное
 * утверждение, замена действующей версии и защита от конкурентного утверждения.
 *
 * Покрывают TC-01-01…TC-01-08 (атомарный approval), TC-12-06 (lifecycle-метки),
 * TC-10-06 (canonical approve для архивного проекта), TC-11-06 (файл canonical
 * version на месте) и межпроектные ссылки (ADR-033).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

/** Минимальный корректный PNG: сигнатура плюс пустой блок IEND. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Другое содержимое PNG с отличной контрольной суммой. */
const PNG_BYTES_SECOND = Buffer.concat([PNG_BYTES, Buffer.from([0x00])]);

/** Собирает multipart-тело запроса импорта. */
function multipartBody(files) {
  const boundary = '----migstudiocanonical';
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

/** Импортирует файл в проект и возвращает созданный ассет. */
async function importAsset(harness, projectId, name, content) {
  const { body, boundary } = multipartBody([{ name, content }]);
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

/** Создаёт персонажа проекта. */
async function createCharacter(harness, projectId, name = 'Мария') {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/characters`,
    headers: MUTATION_HEADERS,
    payload: { name },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Создаёт каноническую версию из ассета проекта. */
async function createCanonicalVersion(
  harness,
  projectId,
  characterId,
  assetId,
  body = {},
) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/canonical-assets/${characterId}/versions`,
    headers: MUTATION_HEADERS,
    payload: { assetId, kind: 'model_sheet', ...body },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Отправляет версию на проверку. */
async function submitVersion(harness, canonicalAssetId, versionId) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${canonicalAssetId}/versions/${versionId}/submit`,
    headers: MUTATION_HEADERS,
  });
}

/** Утверждает версию. */
async function approveVersion(harness, canonicalAssetId, versionId, payload = {}) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${canonicalAssetId}/versions/${versionId}/approve`,
    headers: MUTATION_HEADERS,
    payload,
  });
}

/** Готовит материал с двумя версиями: первая утверждена, вторая ждёт проверки. */
async function prepareTwoVersions(harness, t) {
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const firstAsset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);
  const secondAsset = await importAsset(harness, project.id, 'Кадр 02.png', PNG_BYTES_SECOND);

  const first = await createCanonicalVersion(harness, project.id, character.id, firstAsset.id);
  const firstVersion = first.versions[0];
  assert.equal((await submitVersion(harness, first.id, firstVersion.id)).statusCode, 200);
  assert.equal((await approveVersion(harness, first.id, firstVersion.id)).statusCode, 200);

  const second = await createCanonicalVersion(harness, project.id, character.id, secondAsset.id, {
    confirmReplacement: true,
    replacementReason: 'Обновлён ракурс',
  });
  const secondVersion = second.versions[0];
  assert.equal(
    (await submitVersion(harness, second.id, secondVersion.id)).statusCode,
    200,
  );

  return { project, character, canonicalAssetId: first.id, firstVersion, second, secondVersion };
}

test('создание версии переносит файл в canonical storage и сохраняет checksum', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const created = await createCanonicalVersion(harness, project.id, character.id, asset.id);

  assert.equal(created.characterId, character.id);
  assert.equal(created.kind, 'model_sheet');
  assert.equal(created.status, 'draft');
  assert.equal(created.approvedVersionId, null);
  assert.equal(created.versions.length, 1);

  const version = created.versions[0];
  assert.equal(version.status, 'draft');
  assert.equal(version.versionNumber, 1);
  assert.equal(version.checksumSha256, asset.checksumSha256);
  assert.equal(version.mimeType, 'image/png');
  assert.equal(version.sizeBytes, asset.sizeBytes);
  assert.equal(version.replacementReason, null);

  // Файл версии лежит в canonical storage, а не в каталоге обычных ассетов.
  assert.match(version.storedPath, /\/canonical\//u);
  const absolutePath = join(harness.config.storageRoot, ...version.storedPath.split('/'));
  assert.ok(existsSync(absolutePath), 'файл канонической версии лежит в storage');
  assert.deepEqual(readFileSync(absolutePath), PNG_BYTES);

  // Исходный файл ассета освобождён: содержимым владеет версия.
  const sourceAbsolute = join(harness.config.storageRoot, ...asset.storedPath.split('/'));
  assert.equal(existsSync(sourceAbsolute), false, 'исходный файл ассета удалён');

  // Строка ассета стала projection-строкой канонической версии.
  const row = selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id);
  assert.equal(row.is_canonical, 1);
  assert.equal(row.canonical_version_id, version.id);
  assert.equal(row.stored_path, version.storedPath);
});

test('TC-01-01: approval выполняется в порядке archive-old → approve-new', async (t) => {
  const harness = await harnessFor(t);
  const { project, canonicalAssetId, firstVersion, secondVersion } = await prepareTwoVersions(
    harness,
    t,
  );

  const response = await approveVersion(harness, canonicalAssetId, secondVersion.id, {
    reason: 'Обновлён ракурс',
  });

  assert.equal(response.statusCode, 200, response.body);
  const payload = response.json();
  assert.equal(payload.versionId, secondVersion.id);
  assert.equal(payload.status, 'approved');
  assert.equal(payload.archivedVersionId, firstVersion.id);

  const oldRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    firstVersion.id,
  );
  assert.equal(oldRow.status, 'archived');
  assert.ok(oldRow.archived_at !== null, 'archived_at заполнен');

  const newRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    secondVersion.id,
  );
  assert.equal(newRow.status, 'approved');
  assert.ok(newRow.approved_at !== null, 'approved_at заполнен');

  const entityRow = selectRow(
    harness,
    'SELECT * FROM canonical_assets WHERE id = ?',
    canonicalAssetId,
  );
  assert.equal(entityRow.status, 'approved');

  const actions = selectRows(
    harness,
    'SELECT action, entity_id FROM audit_logs WHERE project_id = ? ORDER BY created_at',
    project.id,
  ).map((row) => `${row.action}:${row.entity_id}`);

  assert.ok(actions.includes(`canonical.version.approved:${secondVersion.id}`));
  assert.ok(actions.includes(`canonical.version.archived:${firstVersion.id}`));
  assert.ok(
    actions.some((entry) => entry.startsWith('canonical_asset.status_changed:')),
    'запись об изменении статуса материала присутствует',
  );
});

test('TC-01-02: прежний порядок операций отклоняется базой данных', async (t) => {
  const harness = await harnessFor(t);
  const { canonicalAssetId, firstVersion, secondVersion } = await prepareTwoVersions(harness, t);

  const sqlite = harness.temporary.connection.sqlite;
  assert.throws(() => {
    sqlite.transaction(() => {
      sqlite
        .prepare(
          "UPDATE canonical_asset_versions SET status = 'approved', approved_at = 1 WHERE id = ?",
        )
        .run(secondVersion.id);
      sqlite
        .prepare(
          "UPDATE canonical_asset_versions SET status = 'archived', archived_at = 1 WHERE id = ?",
        )
        .run(firstVersion.id);
    })();
  }, /UNIQUE constraint failed/u);

  const oldRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    firstVersion.id,
  );
  assert.equal(oldRow.status, 'approved');
  assert.equal(oldRow.archived_at, null);

  const newRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    secondVersion.id,
  );
  assert.equal(newRow.status, 'pending_approval');

  const approvedCount = selectRows(
    harness,
    "SELECT * FROM canonical_asset_versions WHERE canonical_asset_id = ? AND status = 'approved'",
    canonicalAssetId,
  );
  assert.equal(approvedCount.length, 1);
});

test('TC-01-03: неудачный approval возвращает прежнюю approved version', async (t) => {
  const harness = await harnessFor(t);
  const { canonicalAssetId, firstVersion, secondVersion } = await prepareTwoVersions(harness, t);

  // Файл второй версии изменяется после импорта: проверка checksum падает.
  const absolutePath = join(
    harness.config.storageRoot,
    ...secondVersion.storedPath.split('/'),
  );
  writeFileSync(absolutePath, Buffer.concat([PNG_BYTES_SECOND, Buffer.from([0x01])]));

  const response = await approveVersion(harness, canonicalAssetId, secondVersion.id);

  assert.equal(response.statusCode, 409, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'CANONICAL_CHECKSUM_MISMATCH');
  assert.equal(error.message.includes(harness.config.storageRoot), false);
  assert.equal('stack' in error, false);

  const oldRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    firstVersion.id,
  );
  assert.equal(oldRow.status, 'approved');
  assert.equal(oldRow.archived_at, null);

  const newRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    secondVersion.id,
  );
  assert.equal(newRow.status, 'pending_approval');
  assert.equal(newRow.approved_at, null);

  const entityRow = selectRow(
    harness,
    'SELECT * FROM canonical_assets WHERE id = ?',
    canonicalAssetId,
  );
  assert.equal(entityRow.status, 'approved');

  const approvalLogs = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'canonical.version.approved' AND entity_id = ?",
    secondVersion.id,
  );
  assert.equal(approvalLogs.length, 0);
});

test('TC-01-04: checksum mismatch блокирует approval', async (t) => {
  const harness = await harnessFor(t);
  const { canonicalAssetId, firstVersion, secondVersion } = await prepareTwoVersions(harness, t);

  const absolutePath = join(harness.config.storageRoot, ...secondVersion.storedPath.split('/'));
  writeFileSync(absolutePath, Buffer.concat([PNG_BYTES_SECOND, Buffer.from([0x02])]));

  const response = await approveVersion(harness, canonicalAssetId, secondVersion.id);

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_CHECKSUM_MISMATCH');

  const oldRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    firstVersion.id,
  );
  assert.equal(oldRow.status, 'approved');

  const newRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    secondVersion.id,
  );
  assert.equal(newRow.status, 'pending_approval');
});

test('TC-01-05: отсутствующий файл версии блокирует approval', async (t) => {
  const harness = await harnessFor(t);
  const { canonicalAssetId, firstVersion, secondVersion } = await prepareTwoVersions(harness, t);

  const absolutePath = join(harness.config.storageRoot, ...secondVersion.storedPath.split('/'));
  // Файл версии удаляется с диска: содержимое больше не подтверждается checksum.
  const { rmSync } = await import('node:fs');
  rmSync(absolutePath, { force: true });

  const response = await approveVersion(harness, canonicalAssetId, secondVersion.id);

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_FILE_MISSING');

  const oldRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    firstVersion.id,
  );
  assert.equal(oldRow.status, 'approved');

  const newRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    secondVersion.id,
  );
  assert.equal(newRow.status, 'pending_approval');
});

test('TC-01-06: повторный approval уже утверждённой версии отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const created = await createCanonicalVersion(harness, project.id, character.id, asset.id);
  const version = created.versions[0];
  assert.equal((await submitVersion(harness, created.id, version.id)).statusCode, 200);
  assert.equal((await approveVersion(harness, created.id, version.id)).statusCode, 200);

  const approvedAtBefore = selectRow(
    harness,
    'SELECT approved_at FROM canonical_asset_versions WHERE id = ?',
    version.id,
  ).approved_at;

  const response = await approveVersion(harness, created.id, version.id);

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_VERSION_ALREADY_APPROVED');

  const row = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    version.id,
  );
  assert.equal(row.status, 'approved');
  assert.equal(row.approved_at, approvedAtBefore, 'approved_at не изменён');

  const approvalLogs = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'canonical.version.approved' AND entity_id = ?",
    version.id,
  );
  assert.equal(approvalLogs.length, 1);
});

test('TC-01-07: версия в статусе archived не подлежит approval', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const created = await createCanonicalVersion(harness, project.id, character.id, asset.id);
  const version = created.versions[0];

  const archiveResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${created.id}/versions/${version.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archiveResponse.statusCode, 200, archiveResponse.body);

  const response = await approveVersion(harness, created.id, version.id);

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_VERSION_NOT_APPROVABLE');

  const row = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    version.id,
  );
  assert.equal(row.status, 'archived');
  assert.ok(row.archived_at !== null);
});

test('TC-01-08: restore архивированной версии при наличии другой approved version отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const { canonicalAssetId, firstVersion, secondVersion } = await prepareTwoVersions(harness, t);

  // Утверждение второй версии архивирует первую.
  assert.equal(
    (await approveVersion(harness, canonicalAssetId, secondVersion.id)).statusCode,
    200,
  );

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${canonicalAssetId}/versions/${firstVersion.id}/restore`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_VERSION_SUPERSEDED');

  const oldRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    firstVersion.id,
  );
  assert.equal(oldRow.status, 'archived');

  const approvedCount = selectRows(
    harness,
    "SELECT * FROM canonical_asset_versions WHERE canonical_asset_id = ? AND status = 'approved'",
    canonicalAssetId,
  );
  assert.equal(approvedCount.length, 1);
});

test('restore архивированной версии без других approved version возвращает её в строй', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const created = await createCanonicalVersion(harness, project.id, character.id, asset.id);
  const version = created.versions[0];
  assert.equal((await submitVersion(harness, created.id, version.id)).statusCode, 200);
  assert.equal((await approveVersion(harness, created.id, version.id)).statusCode, 200);

  const archiveResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${created.id}/versions/${version.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archiveResponse.statusCode, 200, archiveResponse.body);

  const restoreResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${created.id}/versions/${version.id}/restore`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(restoreResponse.statusCode, 200, restoreResponse.body);
  assert.equal(restoreResponse.json().status, 'approved');

  const row = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    version.id,
  );
  assert.equal(row.status, 'approved');
  assert.equal(row.archived_at, null, 'archived_at очищен');
  assert.ok(row.approved_at !== null);

  const entityRow = selectRow(
    harness,
    'SELECT * FROM canonical_assets WHERE id = ?',
    created.id,
  );
  assert.equal(entityRow.status, 'approved');
});

test('TC-12-06: lifecycle-метки версии согласованы со статусом', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const created = await createCanonicalVersion(harness, project.id, character.id, asset.id);
  const version = created.versions[0];

  assert.equal(
    (await submitVersion(harness, created.id, version.id)).statusCode,
    200,
  );
  const submitted = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    version.id,
  );
  assert.equal(submitted.status, 'pending_approval');
  assert.ok(submitted.submitted_at !== null, 'submitted_at заполнен');

  assert.equal((await approveVersion(harness, created.id, version.id)).statusCode, 200);
  const approved = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    version.id,
  );
  assert.equal(approved.status, 'approved');
  assert.ok(approved.approved_at !== null, 'approved_at заполнен');
  assert.equal(approved.archived_at, null, 'archived_at пуст у approved version');
});

test('отклонение версии сохраняет причину в журнале и архивирует версию', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const created = await createCanonicalVersion(harness, project.id, character.id, asset.id);
  const version = created.versions[0];
  assert.equal((await submitVersion(harness, created.id, version.id)).statusCode, 200);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${created.id}/versions/${version.id}/reject`,
    headers: MUTATION_HEADERS,
    payload: { reason: 'Нечёткий силуэт' },
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().status, 'archived');

  const row = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    version.id,
  );
  assert.equal(row.status, 'archived');
  assert.ok(row.archived_at !== null);

  const log = selectRow(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'canonical.version.rejected' AND entity_id = ?",
    version.id,
  );
  assert.ok(log, 'запись об отклонении присутствует');
  assert.match(log.details_json, /Нечёткий силуэт/u);
});

test('замена утверждённого материала требует подтверждения и причины', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const firstAsset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const first = await createCanonicalVersion(harness, project.id, character.id, firstAsset.id);
  const firstVersion = first.versions[0];
  assert.equal((await submitVersion(harness, first.id, firstVersion.id)).statusCode, 200);
  assert.equal((await approveVersion(harness, first.id, firstVersion.id)).statusCode, 200);

  const secondAsset = await importAsset(harness, project.id, 'Кадр 02.png', PNG_BYTES_SECOND);

  // Без подтверждения замена отклоняется.
  const unconfirmed = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/canonical-assets/${character.id}/versions`,
    headers: MUTATION_HEADERS,
    payload: {
      assetId: secondAsset.id,
      kind: 'model_sheet',
      replacementReason: 'Обновлён ракурс',
    },
  });
  assert.equal(unconfirmed.statusCode, 409, unconfirmed.body);
  assert.equal(parseError(unconfirmed).code, 'CANONICAL_REPLACEMENT_NOT_CONFIRMED');

  // С подтверждением, но без причины утверждение замены отклоняется.
  const second = await createCanonicalVersion(harness, project.id, character.id, secondAsset.id, {
    confirmReplacement: true,
  });
  const secondVersion = second.versions[0];
  assert.equal((await submitVersion(harness, second.id, secondVersion.id)).statusCode, 200);

  const withoutReason = await approveVersion(harness, second.id, secondVersion.id);
  assert.equal(withoutReason.statusCode, 409, withoutReason.body);
  assert.equal(parseError(withoutReason).code, 'CANONICAL_REPLACEMENT_REASON_REQUIRED');

  const oldRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    firstVersion.id,
  );
  assert.equal(oldRow.status, 'approved', 'прежняя версия не тронута');

  // С причиной замена выполняется.
  const withReason = await approveVersion(harness, second.id, secondVersion.id, {
    reason: 'Обновлён ракурс',
  });
  assert.equal(withReason.statusCode, 200, withReason.body);
  assert.equal(withReason.json().archivedVersionId, firstVersion.id);

  const reasonRow = selectRow(
    harness,
    'SELECT * FROM canonical_asset_versions WHERE id = ?',
    secondVersion.id,
  );
  assert.equal(reasonRow.replacement_reason, 'Обновлён ракурс');
});

test('канонический материал персонажа чужого проекта отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const firstProject = await createProject(harness, { name: 'Первый' });
  const secondProject = await createProject(harness, { name: 'Второй' });
  const character = await createCharacter(harness, secondProject.id);
  const asset = await importAsset(harness, secondProject.id, 'Кадр 01.png', PNG_BYTES);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${firstProject.id}/canonical-assets/${character.id}/versions`,
    headers: MUTATION_HEADERS,
    payload: { assetId: asset.id, kind: 'model_sheet' },
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CROSS_PROJECT_REFERENCE');
});

test('ассет чужого проекта не может стать источником версии', async (t) => {
  const harness = await harnessFor(t);
  const firstProject = await createProject(harness, { name: 'Первый' });
  const secondProject = await createProject(harness, { name: 'Второй' });
  const character = await createCharacter(harness, firstProject.id);
  const asset = await importAsset(harness, secondProject.id, 'Кадр 01.png', PNG_BYTES);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${firstProject.id}/canonical-assets/${character.id}/versions`,
    headers: MUTATION_HEADERS,
    payload: { assetId: asset.id, kind: 'model_sheet' },
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CROSS_PROJECT_REFERENCE');
});

test('canonical approve для архивного проекта отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const created = await createCanonicalVersion(harness, project.id, character.id, asset.id);
  const version = created.versions[0];
  assert.equal((await submitVersion(harness, created.id, version.id)).statusCode, 200);

  const archiveResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archiveResponse.statusCode, 200, archiveResponse.body);

  const response = await approveVersion(harness, created.id, version.id);

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'PROJECT_ARCHIVED');
});

test('обычное архивирование projection-ассета отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  await createCanonicalVersion(harness, project.id, character.id, asset.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/assets/${asset.id}/archive`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_ASSET_ARCHIVE_FORBIDDEN');

  const row = selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id);
  assert.notEqual(row.status, 'archived', 'canonical-статус не отозван обычным архивированием');
});

test('canonical projection не удаляется обычным workflow удаления', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const created = await createCanonicalVersion(harness, project.id, character.id, asset.id);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_DELETE_FORBIDDEN');

  const row = selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id);
  assert.ok(row, 'projection-строка осталась на месте');
  assert.equal(row.canonical_version_id, created.versions[0].id);
});

test('TC-11-06: файл canonical version остаётся на месте после замены', async (t) => {
  const harness = await harnessFor(t);
  const { canonicalAssetId, firstVersion, secondVersion } = await prepareTwoVersions(harness, t);

  assert.equal(
    (await approveVersion(harness, canonicalAssetId, secondVersion.id)).statusCode,
    200,
  );

  const oldPath = join(harness.config.storageRoot, ...firstVersion.storedPath.split('/'));
  const newPath = join(harness.config.storageRoot, ...secondVersion.storedPath.split('/'));

  assert.ok(existsSync(oldPath), 'файл прежней версии остался на месте');
  assert.ok(existsSync(newPath), 'файл действующей версии на месте');
  assert.deepEqual(readFileSync(oldPath), PNG_BYTES);
});

test('список канонических материалов проекта содержит историю версий', async (t) => {
  const harness = await harnessFor(t);
  const { project, canonicalAssetId, firstVersion, secondVersion } = await prepareTwoVersions(
    harness,
    t,
  );

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/canonical-assets`,
  });

  assert.equal(response.statusCode, 200, response.body);
  const payload = response.json();
  assert.equal(payload.length, 1);
  assert.equal(payload[0].id, canonicalAssetId);
  assert.equal(payload[0].approvedVersionId, firstVersion.id);
  assert.equal(payload[0].versions.length, 2);
  assert.equal(payload[0].versions[0].id, secondVersion.id, 'версии отсортированы от новых к старым');
  assert.equal(payload[0].versions[1].id, firstVersion.id);
});

test('содержимое версии выдаётся по идентификатору версии', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  const created = await createCanonicalVersion(harness, project.id, character.id, asset.id);
  const version = created.versions[0];

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/canonical-assets/${created.id}/versions/${version.id}/content`,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.headers['content-type'], 'image/png');
  assert.deepEqual(response.rawPayload, PNG_BYTES);
});

test('ассет-источник не может быть использован повторно', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importAsset(harness, project.id, 'Кадр 01.png', PNG_BYTES);

  await createCanonicalVersion(harness, project.id, character.id, asset.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/canonical-assets/${character.id}/versions`,
    headers: MUTATION_HEADERS,
    payload: { assetId: asset.id, kind: 'turnaround' },
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_SOURCE_ASSET_INVALID');
});
