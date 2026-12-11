/**
 * Чтение канонических материалов не превращается в N+1.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.14 (P2).
 * Спецификация: `docs/specs/028-query-performance-data-growth.md`.
 *
 * Связанные данные читаются пачками: имена персонажей, версии материалов и
 * projection-строки. Число запросов не зависит от размера библиотеки.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  captureSql,
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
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
function multipartBody(name, content) {
  const boundary = '----migstudiocanonicalcount';
  return {
    boundary,
    body: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
          `filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
        'utf8',
      ),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
    ]),
  };
}

/** Импортирует файл в проект и возвращает созданный ассет. */
async function importAsset(harness, projectId, name, content) {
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

/**
 * Наполняет проект каноническими материалами.
 *
 * Каждый персонаж получает один канонический материал с несколькими версиями:
 * версии создаются напрямую в БД, чтобы тест измерял чтение, а не запись.
 */
async function fillCanonicalLibrary(harness, projectId, characterCount, versionCount) {
  const sqlite = harness.temporary.connection.sqlite;

  for (let characterIndex = 0; characterIndex < characterCount; characterIndex += 1) {
    const character = await createCharacter(
      harness,
      projectId,
      `Персонаж ${String(characterIndex + 1).padStart(2, '0')}`,
    );

    const canonicalAssetId = `canonical-${characterIndex}`;
    sqlite
      .prepare(
        `INSERT INTO canonical_assets (
           id, project_id, character_id, kind, name, description, status,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        canonicalAssetId,
        projectId,
        character.id,
        'model_sheet',
        `Ракурс ${characterIndex}`,
        '',
        'approved',
        1_000 + characterIndex,
        1_000 + characterIndex,
      );

    for (let versionIndex = 0; versionIndex < versionCount; versionIndex += 1) {
      const versionId = `version-${characterIndex}-${versionIndex}`;
      const assetId = `asset-${characterIndex}-${versionIndex}`;

      sqlite
        .prepare(
          `INSERT INTO canonical_asset_versions (
             id, canonical_asset_id, version_number, original_filename, stored_path,
             mime_type, size_bytes, checksum_sha256, status, replacement_reason,
             created_by, created_at, submitted_at, approved_at, archived_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          versionId,
          canonicalAssetId,
          versionCount - versionIndex,
          `кадр-${versionIndex}.png`,
          `projects/${projectId}/canonical/${canonicalAssetId}/${versionId}.png`,
          'image/png',
          PNG_BYTES.length,
          String(characterIndex * 100 + versionIndex).padStart(64, '0'),
          versionIndex === 0 ? 'approved' : 'draft',
          null,
          'local_user',
          2_000 + versionIndex,
          null,
          null,
          null,
        );

      sqlite
        .prepare(
          `INSERT INTO assets (
             id, project_id, episode_id, name, category, description, stored_path,
             mime_type, size_bytes, checksum_sha256, status, is_canonical,
             canonical_version_id, metadata_json, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          assetId,
          projectId,
          null,
          `кадр-${versionIndex}.png`,
          'characters',
          '',
          `projects/${projectId}/canonical/${canonicalAssetId}/${versionId}.png`,
          'image/png',
          PNG_BYTES.length,
          String(characterIndex * 100 + versionIndex).padStart(64, '0'),
          'draft',
          1,
          versionId,
          '{}',
          2_000 + versionIndex,
          2_000 + versionIndex,
        );
    }
  }
}

test('TC-20-04: число запросов не растёт вместе с библиотекой канонических материалов', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  // Наполнение выполняется вне измерения: считаются только запросы чтения.
  await fillCanonicalLibrary(harness, project.id, 20, 10);

  const capture = captureSql(harness);
  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/canonical-assets`,
  });
  capture.stop();

  assert.equal(response.statusCode, 200, response.body);

  const selects = capture.statements.filter((statement) =>
    /^\s*select\b/iu.test(statement),
  );
  assert.ok(
    selects.length <= 6,
    `чтение выполнено пачками, а не по запросу на строку: ${selects.length} запросов`,
  );
  assert.ok(
    selects.length >= 1,
    'чтение выполнено хотя бы одним запросом',
  );
});

test('TC-20-04: содержимое ответа не меняется после перехода на пакетное чтение', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  await fillCanonicalLibrary(harness, project.id, 3, 2);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/canonical-assets`,
  });

  assert.equal(response.statusCode, 200, response.body);
  const payload = response.json();
  assert.equal(payload.length, 3, 'все материалы проекта прочитаны');

  const first = payload[0];
  assert.equal(first.characterName, 'Персонаж 01', 'имя персонажа прочитано');
  assert.equal(first.versions.length, 2, 'история версий прочитана');
  assert.equal(first.versions[0].versionNumber, 2, 'версии отсортированы от новых к старым');
  assert.equal(
    first.versions[0].assetId,
    'asset-0-0',
    'projection-строка версии прочитана пачкой',
  );
  assert.equal(first.approvedVersionId, 'version-0-0', 'утверждённая версия определена');
});
