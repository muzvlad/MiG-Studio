/**
 * Тесты триггеров канонических материалов.
 *
 * Проверяют инварианты, которые выражает сама БД, а не сервисный слой:
 * неизменяемость содержимого версии, запрет удаления, допустимые переходы
 * статусов, обязательные метки времени и согласованность projection-строки.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

const CHECKSUM = 'a'.repeat(64);
const OTHER_CHECKSUM = 'b'.repeat(64);

/** Создаёт временную базу с применёнными миграциями. */
function createMigratedDatabase() {
  return database.createTemporaryDatabase({ prefix: 'mig-studio-triggers-' });
}

/** Готовит проект, персонажа и canonical asset. */
function prepareCanonicalFixture(sqlite) {
  sqlite
    .prepare(
      'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run('p1', 'Проект', '', 'active', 1, 1);
  sqlite
    .prepare(
      `INSERT INTO characters
        (id, project_id, name, description, age, height, appearance_features,
         personality_features, speech_style, approval_status, additional_metadata_json,
         created_at, updated_at)
       VALUES ('c1', 'p1', 'Персонаж', '', '', '', '', '', '', 'draft', '{}', 1, 1)`,
    )
    .run();
  sqlite
    .prepare(
      `INSERT INTO canonical_assets
        (id, project_id, character_id, kind, name, description, status, created_at, updated_at)
       VALUES ('ca1', 'p1', 'c1', 'model_sheet', 'Канон', '', 'draft', 1, 1)`,
    )
    .run();
}

/** Вставляет canonical version. */
function insertVersion(sqlite, id, status = 'draft', versionNumber = 1, checksum = CHECKSUM) {
  sqlite
    .prepare(
      `INSERT INTO canonical_asset_versions
        (id, canonical_asset_id, version_number, original_filename, stored_path, mime_type,
         size_bytes, checksum_sha256, status, replacement_reason, created_by, created_at,
         submitted_at, approved_at, archived_at)
       VALUES (?, 'ca1', ?, 'file.png', ?, 'image/png', 10, ?, ?, NULL, 'local_user', 1, ?, ?, ?)`,
    )
    .run(
      id,
      versionNumber,
      `canonical/${id}/file.png`,
      checksum,
      status,
      status === 'pending_approval' ? 2 : null,
      status === 'approved' ? 2 : null,
      status === 'archived' ? 2 : null,
    );
}

test('триггеры: недопустимый переход статуса отклоняется', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1', 'draft');

    assert.throws(
      () =>
        sqlite
          .prepare("UPDATE canonical_asset_versions SET status = 'approved', approved_at = 3 WHERE id = 'v1'")
          .run(),
      /invalid canonical version status transition/u,
      'переход draft → approved запрещён',
    );
  } finally {
    temporary.cleanup();
  }
});

test('триггеры: содержимое версии неизменяемо', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1');

    assert.throws(
      () =>
        sqlite
          .prepare("UPDATE canonical_asset_versions SET checksum_sha256 = ? WHERE id = 'v1'")
          .run(OTHER_CHECKSUM),
      /canonical asset version content is immutable/u,
    );
    assert.throws(
      () => sqlite.prepare("UPDATE canonical_asset_versions SET size_bytes = 20 WHERE id = 'v1'").run(),
      /canonical asset version content is immutable/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('триггеры: удаление версии запрещено', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1');

    assert.throws(
      () => sqlite.prepare('DELETE FROM canonical_asset_versions WHERE id = ?').run('v1'),
      /canonical asset versions cannot be deleted/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('триггеры: статус требует соответствующей метки времени', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1');

    assert.throws(
      () =>
        sqlite
          .prepare("UPDATE canonical_asset_versions SET status = 'pending_approval' WHERE id = 'v1'")
          .run(),
      /canonical version status requires matching timestamp/u,
      'pending_approval без submitted_at отклоняется',
    );
  } finally {
    temporary.cleanup();
  }
});

test('триггеры: approval версии пересчитывает статус entity', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1', 'pending_approval');

    sqlite
      .prepare("UPDATE canonical_asset_versions SET status = 'approved', approved_at = 3 WHERE id = 'v1'")
      .run();

    const entity = sqlite.prepare('SELECT status FROM canonical_assets WHERE id = ?').get('ca1');
    assert.equal(entity.status, 'approved', 'кэш статуса entity обновлён триггером');
  } finally {
    temporary.cleanup();
  }
});

test('триггеры: архивирование последней approved версии пересчитывает статус entity', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1', 'approved');

    sqlite
      .prepare("UPDATE canonical_asset_versions SET status = 'archived', archived_at = 4 WHERE id = 'v1'")
      .run();

    const entity = sqlite.prepare('SELECT status FROM canonical_assets WHERE id = ?').get('ca1');
    assert.equal(entity.status, 'archived', 'статус entity соответствует состоянию версий');
  } finally {
    temporary.cleanup();
  }
});

test('триггеры: удаление canonical projection запрещено', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1');

    sqlite
      .prepare(
        `INSERT INTO assets
          (id, project_id, episode_id, canonical_version_id, name, category, description,
           stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
           metadata_json, created_at, updated_at)
         VALUES ('a-canon', 'p1', NULL, 'v1', 'Канон', 'characters', '',
                 'canonical/v1/file.png', 'image/png', 10, ?, 'draft', 1, '{}', 1, 1)`,
      )
      .run(CHECKSUM);

    assert.throws(
      () => sqlite.prepare('DELETE FROM assets WHERE id = ?').run('a-canon'),
      /canonical asset projection cannot be deleted/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('триггеры: содержимое canonical projection неизменяемо', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1');

    sqlite
      .prepare(
        `INSERT INTO assets
          (id, project_id, episode_id, canonical_version_id, name, category, description,
           stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
           metadata_json, created_at, updated_at)
         VALUES ('a-canon', 'p1', NULL, 'v1', 'Канон', 'characters', '',
                 'canonical/v1/file.png', 'image/png', 10, ?, 'draft', 1, '{}', 1, 1)`,
      )
      .run(CHECKSUM);

    assert.throws(
      () => sqlite.prepare("UPDATE assets SET size_bytes = 20 WHERE id = 'a-canon'").run(),
      /canonical asset projection content is immutable/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('триггеры: projection должен совпадать с authoritative version', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1');

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO assets
              (id, project_id, episode_id, canonical_version_id, name, category, description,
               stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
               metadata_json, created_at, updated_at)
             VALUES ('a-canon', 'p1', NULL, 'v1', 'Канон', 'characters', '',
                     'canonical/v1/other.png', 'image/png', 10, ?, 'draft', 1, '{}', 1, 1)`,
          )
          .run(CHECKSUM),
      /canonical asset projection does not match authoritative version/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('CHECK: обычный ассет не может ссылаться на canonical version', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    prepareCanonicalFixture(sqlite);
    insertVersion(sqlite, 'v1');

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO assets
              (id, project_id, episode_id, canonical_version_id, name, category, description,
               stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
               metadata_json, created_at, updated_at)
             VALUES ('a-plain', 'p1', NULL, 'v1', 'Ассет', 'other', '',
                     'assets/p1/a-plain/file.png', 'image/png', 10, ?, 'draft', 0, '{}', 1, 1)`,
          )
          .run(CHECKSUM),
      /CHECK constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('CHECK: enum-поля принимают только документированные значения', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;

    assert.throws(
      () =>
        sqlite
          .prepare(
            'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .run('p-bad', 'Проект', '', 'unknown_status', 1, 1),
      /CHECK constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('CHECK: JSON-поля принимают только корректный JSON', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    sqlite
      .prepare(
        'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('p1', 'Проект', '', 'active', 1, 1);

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO project_bible
              (id, project_id, visual_style_json, script_rules_json, metadata_json,
               created_at, updated_at)
             VALUES ('b1', 'p1', 'not-json', '{}', '{}', 1, 1)`,
          )
          .run(),
      /CHECK constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('CHECK: checksum_sha256 имеет длину 64', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    sqlite
      .prepare(
        'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('p1', 'Проект', '', 'active', 1, 1);

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO assets
              (id, project_id, episode_id, canonical_version_id, name, category, description,
               stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
               metadata_json, created_at, updated_at)
             VALUES ('a1', 'p1', NULL, NULL, 'Ассет', 'other', '',
                     'assets/p1/a1/file.png', 'image/png', 10, 'short', 'draft', 0, '{}', 1, 1)`,
          )
          .run(),
      /CHECK constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('CHECK: master-профиль обязан иметь 16:9, adapted — 9:16', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    sqlite
      .prepare(
        'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('p1', 'Проект', '', 'active', 1, 1);

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO output_profiles
              (id, project_id, role, name, aspect_ratio, width, height, export_container, codec,
               bitrate, subtitle_settings_json, reframe_policy_json, revision, status,
               created_at, updated_at)
             VALUES ('op1', 'p1', 'master', 'Master', '9:16', 1080, 1920, 'mp4', 'h264', '12M',
                     '{}', '{"policy":"fit_center_safe_area","safeArea":{"top":0.1,"bottom":0.1,"left":0.1,"right":0.1}}',
                     1, 'active', 1, 1)`,
          )
          .run(),
      /CHECK constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});
