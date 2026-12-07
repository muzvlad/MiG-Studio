/**
 * Тесты partial unique indexes.
 *
 * Реализуют сценарии TC-01-01…TC-01-08 (уникальность approved canonical version)
 * и TC-08-01…TC-08-08 (уникальность voice-моделей) на уровне самой БД:
 * `docs/TEST_SPECIFICATION.md`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

const CHECKSUM = 'a'.repeat(64);

/** Создаёт временную базу с применёнными миграциями. */
function createMigratedDatabase() {
  return database.createTemporaryDatabase({ prefix: 'mig-studio-unique-' });
}

/** Вставляет проект. */
function insertProject(sqlite, id) {
  sqlite
    .prepare(
      'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(id, `Проект ${id}`, '', 'active', 1, 1);
}

/** Вставляет персонажа. */
function insertCharacter(sqlite, projectId, id) {
  sqlite
    .prepare(
      `INSERT INTO characters
        (id, project_id, name, description, age, height, appearance_features,
         personality_features, speech_style, approval_status, additional_metadata_json,
         created_at, updated_at)
       VALUES (?, ?, ?, '', '', '', '', '', '', 'draft', '{}', 1, 1)`,
    )
    .run(id, projectId, `Персонаж ${id}`);
}

/** Вставляет canonical asset. */
function insertCanonicalAsset(sqlite, projectId, characterId, id, status = 'draft') {
  sqlite
    .prepare(
      `INSERT INTO canonical_assets
        (id, project_id, character_id, kind, name, description, status, created_at, updated_at)
       VALUES (?, ?, ?, 'model_sheet', ?, '', ?, 1, 1)`,
    )
    .run(id, projectId, characterId, `Канон ${id}`, status);
}

/**
 * Вставляет canonical version.
 *
 * Статус `approved` требует заполненного `approved_at`: CHECK-подобное правило
 * выражает триггер `trg_canonical_version_timestamps_required`.
 */
function insertCanonicalVersion(sqlite, canonicalAssetId, id, status, versionNumber = 1) {
  sqlite
    .prepare(
      `INSERT INTO canonical_asset_versions
        (id, canonical_asset_id, version_number, original_filename, stored_path, mime_type,
         size_bytes, checksum_sha256, status, replacement_reason, created_by, created_at,
         submitted_at, approved_at, archived_at)
       VALUES (?, ?, ?, 'file.png', ?, 'image/png', 10, ?, ?, NULL, 'local_user', 1, ?, ?, ?)`,
    )
    .run(
      id,
      canonicalAssetId,
      versionNumber,
      `canonical/${id}/file.png`,
      CHECKSUM,
      status,
      status === 'pending_approval' ? 2 : null,
      status === 'approved' ? 2 : null,
      status === 'archived' ? 2 : null,
    );
}

test('TC-01-01: approval выполняется в порядке archive-old → approve-new', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertCanonicalAsset(sqlite, 'p1', 'c1', 'ca1', 'approved');
    insertCanonicalVersion(sqlite, 'ca1', 'v1', 'approved');
    insertCanonicalVersion(sqlite, 'ca1', 'v2', 'pending_approval', 2);

    database.withTransaction(temporary.connection.client, () => {
      sqlite
        .prepare(
          "UPDATE canonical_asset_versions SET status = 'archived', archived_at = 3 WHERE id = 'v1'",
        )
        .run();
      sqlite
        .prepare(
          "UPDATE canonical_asset_versions SET status = 'approved', approved_at = 3 WHERE id = 'v2'",
        )
        .run();
    });

    const v1 = sqlite.prepare('SELECT status, archived_at FROM canonical_asset_versions WHERE id = ?').get('v1');
    const v2 = sqlite.prepare('SELECT status, approved_at FROM canonical_asset_versions WHERE id = ?').get('v2');
    const entity = sqlite.prepare('SELECT status FROM canonical_assets WHERE id = ?').get('ca1');

    assert.equal(v1.status, 'archived');
    assert.ok(v1.archived_at !== null);
    assert.equal(v2.status, 'approved');
    assert.ok(v2.approved_at !== null);
    assert.equal(entity.status, 'approved', 'кэш статуса entity пересчитан триггером');
  } finally {
    temporary.cleanup();
  }
});

test('TC-01-02: прежний порядок операций отклоняется базой данных', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertCanonicalAsset(sqlite, 'p1', 'c1', 'ca1', 'approved');
    insertCanonicalVersion(sqlite, 'ca1', 'v1', 'approved');
    insertCanonicalVersion(sqlite, 'ca1', 'v2', 'pending_approval', 2);

    assert.throws(
      () =>
        database.withTransaction(temporary.connection.client, () => {
          sqlite
            .prepare("UPDATE canonical_asset_versions SET status = 'approved', approved_at = 3 WHERE id = 'v2'")
            .run();
          sqlite
            .prepare("UPDATE canonical_asset_versions SET status = 'archived', archived_at = 3 WHERE id = 'v1'")
            .run();
        }),
      /UNIQUE constraint failed/u,
      'partial unique index отклоняет две approved version',
    );

    const v1 = sqlite.prepare('SELECT status FROM canonical_asset_versions WHERE id = ?').get('v1');
    const v2 = sqlite.prepare('SELECT status FROM canonical_asset_versions WHERE id = ?').get('v2');
    assert.equal(v1.status, 'approved', 'прежняя версия не изменилась');
    assert.equal(v2.status, 'pending_approval', 'новая версия не изменилась');
  } finally {
    temporary.cleanup();
  }
});

test('TC-01-03: неудачный approval откатывает всю операцию', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertCanonicalAsset(sqlite, 'p1', 'c1', 'ca1', 'approved');
    insertCanonicalVersion(sqlite, 'ca1', 'v1', 'approved');
    insertCanonicalVersion(sqlite, 'ca1', 'v2', 'pending_approval', 2);

    assert.throws(() =>
      database.withTransaction(temporary.connection.client, () => {
        sqlite
          .prepare("UPDATE canonical_asset_versions SET status = 'archived', archived_at = 3 WHERE id = 'v1'")
          .run();
        throw new Error('проверка checksum не пройдена');
      }),
    );

    const v1 = sqlite.prepare('SELECT status, archived_at FROM canonical_asset_versions WHERE id = ?').get('v1');
    assert.equal(v1.status, 'approved');
    assert.equal(v1.archived_at, null, 'archived_at не заполнен');
  } finally {
    temporary.cleanup();
  }
});

test('TC-01-08: restore архивированной версии при наличии другой approved version отклоняется', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertCanonicalAsset(sqlite, 'p1', 'c1', 'ca1', 'approved');
    insertCanonicalVersion(sqlite, 'ca1', 'v1', 'archived');
    insertCanonicalVersion(sqlite, 'ca1', 'v2', 'approved', 2);

    assert.throws(
      () =>
        sqlite
          .prepare(
            "UPDATE canonical_asset_versions SET status = 'approved', approved_at = 4, archived_at = NULL WHERE id = 'v1'",
          )
          .run(),
      /UNIQUE constraint failed/u,
    );

    const approved = sqlite
      .prepare("SELECT COUNT(*) AS n FROM canonical_asset_versions WHERE status = 'approved'")
      .get();
    assert.equal(approved.n, 1, 'approved version ровно одна');
  } finally {
    temporary.cleanup();
  }
});

test('TC-08-01: повторная регистрация той же глобальной модели отклоняется', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertAssetForVoice(sqlite, 'p1', 'asset-1');

    insertVoiceModel(sqlite, 'vm1', null, 'ru_RU-denis-medium', '1', 'asset-1');
    assert.throws(
      () => insertVoiceModel(sqlite, 'vm2', null, 'ru_RU-denis-medium', '1', 'asset-1'),
      /UNIQUE constraint failed/u,
    );

    const rows = sqlite.prepare('SELECT COUNT(*) AS n FROM voice_models').get();
    assert.equal(rows.n, 1);
  } finally {
    temporary.cleanup();
  }
});

test('TC-08-02: другая версия той же глобальной модели допускается', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertAssetForVoice(sqlite, 'p1', 'asset-1');

    insertVoiceModel(sqlite, 'vm1', null, 'ru_RU-denis-medium', '1', 'asset-1');
    insertVoiceModel(sqlite, 'vm2', null, 'ru_RU-denis-medium', '2', 'asset-1');

    const rows = sqlite.prepare('SELECT COUNT(*) AS n FROM voice_models').get();
    assert.equal(rows.n, 2);
  } finally {
    temporary.cleanup();
  }
});

test('TC-08-03: одна и та же модель допускается в двух проектах', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertAssetForVoice(sqlite, 'p1', 'asset-1');
    insertAssetForVoice(sqlite, 'p2', 'asset-2');

    insertVoiceModel(sqlite, 'vm1', 'p1', 'ru_RU-denis-medium', '1', 'asset-1');
    insertVoiceModel(sqlite, 'vm2', 'p2', 'ru_RU-denis-medium', '1', 'asset-2');

    const rows = sqlite.prepare('SELECT COUNT(*) AS n FROM voice_models').get();
    assert.equal(rows.n, 2, 'проектные scope независимы');
  } finally {
    temporary.cleanup();
  }
});

test('TC-08-04: повтор в одном проекте отклоняется', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertAssetForVoice(sqlite, 'p1', 'asset-1');

    insertVoiceModel(sqlite, 'vm1', 'p1', 'ru_RU-denis-medium', '1', 'asset-1');
    assert.throws(
      () => insertVoiceModel(sqlite, 'vm2', 'p1', 'ru_RU-denis-medium', '1', 'asset-1'),
      /UNIQUE constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('TC-08-05: глобальная и проектная модели с одинаковым именем сосуществуют', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertAssetForVoice(sqlite, 'p1', 'asset-1');

    insertVoiceModel(sqlite, 'vm1', null, 'ru_RU-denis-medium', '1', 'asset-1');
    insertVoiceModel(sqlite, 'vm2', 'p1', 'ru_RU-denis-medium', '1', 'asset-1');

    const rows = sqlite.prepare('SELECT COUNT(*) AS n FROM voice_models').get();
    assert.equal(rows.n, 2, 'глобальный и проектной scope — разные пространства');
  } finally {
    temporary.cleanup();
  }
});

test('TC-08-08: регистронезависимость — контракт записи, а не свойство unique index', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertAssetForVoice(sqlite, 'p1', 'asset-1');

    insertVoiceModel(sqlite, 'vm1', null, 'ru_ru-denis-medium', '1', 'asset-1');

    // `docs/DATABASE_SCHEMA.md` §4.18 требует приводить `name` к lowercase при
    // записи; unique index сравнивает значения как есть. На уровне схемы две
    // разные по регистру строки физически возможны, поэтому нормализация —
    // обязанность слоя записи (будет реализована вместе с репозиториями).
    insertVoiceModel(sqlite, 'vm2', null, 'ru_RU-denis-medium', '1', 'asset-1');

    const rows = sqlite.prepare('SELECT COUNT(*) AS n FROM voice_models').get();
    assert.equal(rows.n, 2, 'схема не выполняет нормализацию регистра за слой записи');
  } finally {
    temporary.cleanup();
  }
});

test('uq_output_profiles_project_role: в проекте не может быть двух активных профилей одной роли', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');

    insertOutputProfile(sqlite, 'op1', 'p1', 'master', 'Master 16:9');
    assert.throws(
      () => insertOutputProfile(sqlite, 'op2', 'p1', 'master', 'Master 16:9 копия'),
      /UNIQUE constraint failed/u,
    );

    // Архивный профиль той же роли допустим: partial unique index учитывает
    // только активные профили.
    sqlite.prepare("UPDATE output_profiles SET status = 'archived' WHERE id = 'op1'").run();
    insertOutputProfile(sqlite, 'op2', 'p1', 'master', 'Master 16:9 копия');
  } finally {
    temporary.cleanup();
  }
});

test('uq_output_profiles_project_name: активные профили проекта имеют разные имена', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');

    insertOutputProfile(sqlite, 'op1', 'p1', 'master', 'Master 16:9');
    assert.throws(
      () => insertOutputProfile(sqlite, 'op2', 'p1', 'adapted', 'Master 16:9'),
      /UNIQUE constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('uq_jobs_idempotency: одинаковый idempotency_key в пределах типа недопустим', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');

    insertJob(sqlite, 'j1', 'render', 'key-1');
    assert.throws(
      () => insertJob(sqlite, 'j2', 'render', 'key-1'),
      /UNIQUE constraint failed/u,
    );

    // Другой тип задачи с тем же ключом допустим: ключ уникален в пределах типа.
    insertJob(sqlite, 'j3', 'adaptation', 'key-1');

    // Задача без ключа идемпотентности не ограничена.
    insertJob(sqlite, 'j4', 'render', null);
    insertJob(sqlite, 'j5', 'render', null);
  } finally {
    temporary.cleanup();
  }
});

/** Вставляет обычный ассет — он используется как MODEL_CARD voice-модели. */
function insertAssetForVoice(sqlite, projectId, id) {
  sqlite
    .prepare(
      `INSERT INTO assets
        (id, project_id, episode_id, canonical_version_id, name, category, description,
         stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
         metadata_json, created_at, updated_at)
       VALUES (?, ?, NULL, NULL, ?, 'other', '', ?, 'text/plain', 10, ?, 'draft', 0, '{}', 1, 1)`,
    )
    .run(id, projectId, `Ассет ${id}`, `assets/${projectId}/${id}/model-card.txt`, CHECKSUM);
}

/** Вставляет voice-модель. */
function insertVoiceModel(sqlite, id, projectId, name, version, modelCardAssetId) {
  sqlite
    .prepare(
      `INSERT INTO voice_models
        (id, project_id, name, provider, language, version, model_file_name, voices_root_label,
         model_card_asset_id, dataset_license, base_model, training_chain_json,
         commercial_use_status, status, created_at, updated_at)
       VALUES (?, ?, ?, 'piper', 'ru-RU', ?, ?, 'voices', ?, 'CC0', 'base', '{}',
               'approved', 'draft', 1, 1)`,
    )
    .run(id, projectId, name, version, `${name}.onnx`, modelCardAssetId);
}

/** Вставляет профиль выдачи. */
function insertOutputProfile(sqlite, id, projectId, role, name) {
  const aspectRatio = role === 'master' ? '16:9' : '9:16';
  const width = role === 'master' ? 1920 : 1080;
  const height = role === 'master' ? 1080 : 1920;
  sqlite
    .prepare(
      `INSERT INTO output_profiles
        (id, project_id, role, name, aspect_ratio, width, height, export_container, codec,
         bitrate, subtitle_settings_json, reframe_policy_json, revision, status,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'mp4', 'h264', '12M', '{}',
               '{"policy":"fit_center_safe_area","safeArea":{"top":0.1,"bottom":0.1,"left":0.1,"right":0.1}}',
               1, 'active', 1, 1)`,
    )
    .run(id, projectId, role, name, aspectRatio, width, height);
}

/** Вставляет задачу. */
function insertJob(sqlite, id, type, idempotencyKey) {
  sqlite
    .prepare(
      `INSERT INTO jobs
        (id, project_id, episode_id, scene_id, type, status, progress, input_json,
         output_json, error_code, error_message, attempts, max_attempts,
         cancel_requested_at, worker_id, protocol_version, idempotency_key,
         created_at, started_at, finished_at, heartbeat_at)
       VALUES (?, 'p1', NULL, NULL, ?, 'queued', 0, '{}', NULL, NULL, NULL,
               0, 1, NULL, NULL, NULL, ?, 1, NULL, NULL, NULL)`,
    )
    .run(id, type, idempotencyKey);
}
