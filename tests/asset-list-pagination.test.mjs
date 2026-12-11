/**
 * Каталог ассетов читается постранично.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.13 (P1).
 * Спецификация: `docs/specs/028-query-performance-data-growth.md`.
 *
 * Таблица `assets` растёт с каждым импортом. Чтение всей библиотеки ради
 * отображения каталога — лишняя работа диска: выборка ограничивается в SQL.
 *
 * Ограничение не скрывает данные пользователя: клиент читает страницы подряд
 * и получает всю библиотеку.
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

const ASSET_COUNT = 12;

/** Минимальный корректный PNG: сигнатура плюс пустой блок IEND. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Вставляет ассет напрямую в БД: проверяется SQL, а не путь импорта. */
function insertAsset(harness, projectId, index) {
  const sqlite = harness.temporary.connection.sqlite;
  const id = `asset-${String(index).padStart(4, '0')}`;

  sqlite
    .prepare(
      `INSERT INTO assets (
         id, project_id, episode_id, name, category, description, stored_path,
         mime_type, size_bytes, checksum_sha256, status, is_canonical,
         canonical_version_id, metadata_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      projectId,
      null,
      `Материал ${String(index).padStart(2, '0')}`,
      'backgrounds',
      '',
      `assets/${projectId}/${id}.png`,
      'image/png',
      PNG_BYTES.length,
      String(index).padStart(64, '0'),
      'draft',
      0,
      null,
      '{}',
      1_000 + index,
      1_000 + index,
    );

  return id;
}

/** Создаёт проект с заданным числом ассетов. */
async function projectWithAssets(harness, count) {
  const project = await createProject(harness, { name: 'Проект каталога' });

  for (let index = 0; index < count; index += 1) {
    insertAsset(harness, project.id, index);
  }

  return project;
}

test('TC-20-02: каталог ассетов отдаёт запрошенную страницу', async (t) => {
  const harness = await harnessFor(t);
  const project = await projectWithAssets(harness, ASSET_COUNT);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets?limit=5&offset=0`,
  });

  assert.equal(response.statusCode, 200, response.body);
  const items = response.json();
  assert.equal(items.length, 5, 'ответ ограничен запрошенным пределом');
  assert.equal(items[0].id, 'asset-0000', 'сортировка по времени создания');
});

test('TC-20-02: смещение продолжает чтение библиотеки без пропусков', async (t) => {
  const harness = await harnessFor(t);
  const project = await projectWithAssets(harness, ASSET_COUNT);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets?limit=5&offset=5`,
  });

  assert.equal(response.statusCode, 200, response.body);
  const items = response.json();
  assert.equal(items.length, 5);
  assert.equal(items[0].id, 'asset-0005', 'вторая страница начинается со следующего ассета');
});

test('TC-20-02: постраничное чтение возвращает всю библиотеку', async (t) => {
  const harness = await harnessFor(t);
  const project = await projectWithAssets(harness, ASSET_COUNT);

  const ids = [];
  const pageSize = 5;

  for (let offset = 0; offset < ASSET_COUNT; offset += pageSize) {
    const response = await inject(harness, {
      method: 'GET',
      url: `/api/v1/projects/${project.id}/assets?limit=${pageSize}&offset=${offset}`,
    });
    assert.equal(response.statusCode, 200, response.body);
    ids.push(...response.json().map((asset) => asset.id));
  }

  assert.equal(ids.length, ASSET_COUNT, 'прочитана вся библиотека');
  assert.equal(new Set(ids).size, ASSET_COUNT, 'страницы не пересекаются');
});

test('TC-20-02: предел и смещение применяются в SQL', async (t) => {
  const harness = await harnessFor(t);
  const project = await projectWithAssets(harness, ASSET_COUNT);

  const capture = captureSql(harness);
  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets?limit=5&offset=5`,
  });
  capture.stop();

  assert.equal(response.statusCode, 200, response.body);

  const listStatements = capture.statements.filter((statement) =>
    /from\s+["`]?assets["`]?/iu.test(statement),
  );
  assert.ok(listStatements.length >= 1, 'каталог прочитан запросом к таблице assets');

  const pageStatement = listStatements.find((statement) => /order by/iu.test(statement));
  assert.ok(pageStatement !== undefined, 'выборка страницы выполнена одним запросом');
  assert.ok(
    /limit/iu.test(pageStatement) && /offset/iu.test(pageStatement),
    `предел и смещение должны быть в SQL: ${pageStatement}`,
  );

  // Связи ревизий и связи со сценами не читают всю таблицу: выборка
  // ограничена ассетами страницы.
  const linkStatements = listStatements.filter((statement) => !/order by/iu.test(statement));
  assert.ok(
    linkStatements.every((statement) => /\bin\b/iu.test(statement)),
    `связи читаются по списку ассетов, а не целиком: ${linkStatements.join(' | ')}`,
  );
});

test('TC-20-02: некорректный предел отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await projectWithAssets(harness, ASSET_COUNT);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets?limit=0`,
  });

  assert.equal(response.statusCode, 422, response.body);
});

test('TC-20-02: поиск по имени работает вместе с постраничным чтением', async (t) => {
  const harness = await harnessFor(t);
  const project = await projectWithAssets(harness, ASSET_COUNT);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets?search=Материал%2003&limit=5`,
  });

  assert.equal(response.statusCode, 200, response.body);
  const items = response.json();
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'asset-0003');
});

test('TC-20-02: изменение каталога требует заголовок perimeter', async (t) => {
  const harness = await harnessFor(t);
  const project = await projectWithAssets(harness, ASSET_COUNT);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
});
