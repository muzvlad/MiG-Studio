/**
 * Тесты ссылочной целостности.
 *
 * Реализуют negative matrix TC-05-01…TC-05-11 (`docs/TEST_SPECIFICATION.md`):
 * composite foreign keys запрещают межпроектные связи, каскады работают по
 * документированным правилам, `foreign_key_check` пуст.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

const CHECKSUM = 'a'.repeat(64);

/** Создаёт временную базу с применёнными миграциями. */
function createMigratedDatabase() {
  return database.createTemporaryDatabase({ prefix: 'mig-studio-fk-' });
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

/** Вставляет эпизод. */
function insertEpisode(sqlite, projectId, id) {
  sqlite
    .prepare(
      `INSERT INTO episodes
        (id, project_id, episode_number, title, description, status,
         target_duration_seconds, primary_profile_role, secondary_profile_role,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, '', 'idea', 180, 'master', 'adapted', 1, 1)`,
    )
    .run(id, projectId, 1, `Эпизод ${id}`);
}

/** Вставляет сцену. */
function insertScene(sqlite, projectId, episodeId, id) {
  sqlite
    .prepare(
      `INSERT INTO scenes
        (id, project_id, episode_id, sort_order, title, description, duration_seconds,
         script_text, readiness_status, notes, metadata_json, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, '', 10, '', 'draft', '', '{}', 1, 1)`,
    )
    .run(id, projectId, episodeId, `Сцена ${id}`);
}

/** Вставляет обычный ассет. */
function insertAsset(sqlite, projectId, id) {
  sqlite
    .prepare(
      `INSERT INTO assets
        (id, project_id, episode_id, canonical_version_id, name, category, description,
         stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
         metadata_json, created_at, updated_at)
       VALUES (?, ?, NULL, NULL, ?, 'other', '', ?, 'image/png', 10, ?, 'draft', 0, '{}', 1, 1)`,
    )
    .run(id, projectId, `Ассет ${id}`, `assets/${projectId}/${id}/file.png`, CHECKSUM);
}

/** Вставляет canonical asset. */
function insertCanonicalAsset(sqlite, projectId, characterId, id, kind = 'model_sheet') {
  sqlite
    .prepare(
      `INSERT INTO canonical_assets
        (id, project_id, character_id, kind, name, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '', 'draft', 1, 1)`,
    )
    .run(id, projectId, characterId, kind, `Канон ${id}`);
}

/** Вставляет canonical version. */
function insertCanonicalVersion(sqlite, canonicalAssetId, id, versionNumber = 1) {
  sqlite
    .prepare(
      `INSERT INTO canonical_asset_versions
        (id, canonical_asset_id, version_number, original_filename, stored_path, mime_type,
         size_bytes, checksum_sha256, status, replacement_reason, created_by, created_at,
         submitted_at, approved_at, archived_at)
       VALUES (?, ?, ?, 'file.png', ?, 'image/png', 10, ?, 'draft', NULL, 'local_user', 1, NULL, NULL, NULL)`,
    )
    .run(id, canonicalAssetId, versionNumber, `canonical/${id}/file.png`, CHECKSUM);
}

test('TC-05-01: сцена не может ссылаться на персонажа другого проекта', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 's1');
    insertCharacter(sqlite, 'p2', 'c2');

    assert.throws(
      () =>
        sqlite
          .prepare(
            'INSERT INTO scene_characters (project_id, scene_id, character_id, created_at) VALUES (?, ?, ?, 1)',
          )
          .run('p1', 's1', 'c2'),
      /FOREIGN KEY constraint failed/u,
    );

    const rows = sqlite.prepare('SELECT COUNT(*) AS n FROM scene_characters').get();
    assert.equal(rows.n, 0, 'строка не создана');
  } finally {
    temporary.cleanup();
  }
});

test('TC-05-02: сцена не может ссылаться на asset другого проекта', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 's1');
    insertAsset(sqlite, 'p2', 'a2');

    assert.throws(
      () =>
        sqlite
          .prepare(
            'INSERT INTO scene_assets (project_id, scene_id, asset_id, purpose, created_at) VALUES (?, ?, ?, NULL, 1)',
          )
          .run('p1', 's1', 'a2'),
      /FOREIGN KEY constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('TC-05-03: asset не может ссылаться на episode другого проекта', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertEpisode(sqlite, 'p2', 'e2');

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO assets
              (id, project_id, episode_id, canonical_version_id, name, category, description,
               stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
               metadata_json, created_at, updated_at)
             VALUES ('a1', 'p1', 'e2', NULL, 'Ассет', 'other', '', 'path', 'image/png', 10, ?, 'draft', 0, '{}', 1, 1)`,
          )
          .run(CHECKSUM),
      /FOREIGN KEY constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('TC-05-04: canonical asset не может ссылаться на персонажа другого проекта', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertCharacter(sqlite, 'p2', 'c2');

    assert.throws(
      () => insertCanonicalAsset(sqlite, 'p1', 'c2', 'ca1'),
      /FOREIGN KEY constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('TC-05-05: canonical reference не может ссылаться на version чужого canonical asset', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 's1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertCanonicalAsset(sqlite, 'p1', 'c1', 'ca1');
    insertCanonicalVersion(sqlite, 'ca1', 'v1');
    insertCanonicalAsset(sqlite, 'p1', 'c1', 'ca2', 'turnaround');
    insertCanonicalVersion(sqlite, 'ca2', 'v2');

    sqlite
      .prepare(
        'INSERT INTO scene_characters (project_id, scene_id, character_id, created_at) VALUES (?, ?, ?, 1)',
      )
      .run('p1', 's1', 'c1');

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO scene_canonical_references
              (project_id, scene_id, character_id, canonical_asset_id, version_id, role, created_at)
             VALUES (?, ?, ?, ?, ?, 'model_sheet', 1)`,
          )
          .run('p1', 's1', 'c1', 'ca2', 'v1'),
      /FOREIGN KEY constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('TC-05-06: canonical reference требует наличия scene link', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 's1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertCanonicalAsset(sqlite, 'p1', 'c1', 'ca1');
    insertCanonicalVersion(sqlite, 'ca1', 'v1');

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO scene_canonical_references
              (project_id, scene_id, character_id, canonical_asset_id, version_id, role, created_at)
             VALUES (?, ?, ?, ?, ?, 'model_sheet', 1)`,
          )
          .run('p1', 's1', 'c1', 'ca1', 'v1'),
      /FOREIGN KEY constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('TC-05-07: связи внутри одного проекта принимаются', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 's1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertAsset(sqlite, 'p1', 'a1');
    insertCanonicalAsset(sqlite, 'p1', 'c1', 'ca1');
    insertCanonicalVersion(sqlite, 'ca1', 'v1');

    sqlite
      .prepare(
        'INSERT INTO scene_characters (project_id, scene_id, character_id, created_at) VALUES (?, ?, ?, 1)',
      )
      .run('p1', 's1', 'c1');
    sqlite
      .prepare(
        'INSERT INTO scene_assets (project_id, scene_id, asset_id, purpose, created_at) VALUES (?, ?, ?, NULL, 1)',
      )
      .run('p1', 's1', 'a1');
    sqlite
      .prepare(
        `INSERT INTO scene_canonical_references
          (project_id, scene_id, character_id, canonical_asset_id, version_id, role, created_at)
         VALUES (?, ?, ?, ?, ?, 'model_sheet', 1)`,
      )
      .run('p1', 's1', 'c1', 'ca1', 'v1');

    const sceneCharacters = sqlite.prepare('SELECT COUNT(*) AS n FROM scene_characters').get();
    const sceneAssets = sqlite.prepare('SELECT COUNT(*) AS n FROM scene_assets').get();
    const references = sqlite
      .prepare('SELECT COUNT(*) AS n FROM scene_canonical_references')
      .get();

    assert.equal(sceneCharacters.n, 1);
    assert.equal(sceneAssets.n, 1);
    assert.equal(references.n, 1);
  } finally {
    temporary.cleanup();
  }
});

test('TC-05-08: job не может ссылаться на сцену другого проекта', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertEpisode(sqlite, 'p2', 'e2');
    insertScene(sqlite, 'p2', 'e2', 's2');

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO jobs
              (id, project_id, episode_id, scene_id, type, status, progress, input_json,
               output_json, error_code, error_message, attempts, max_attempts,
               cancel_requested_at, worker_id, protocol_version, idempotency_key,
               created_at, started_at, finished_at, heartbeat_at)
             VALUES ('j1', 'p1', NULL, 's2', 'render', 'queued', 0, '{}', NULL, NULL, NULL,
                     0, 1, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL)`,
          )
          .run(),
      /FOREIGN KEY constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('TC-05-09: foreign_key_check пуст после сценариев', () => {
  const temporary = createMigratedDatabase();
  try {
    const violations = temporary.connection.sqlite.pragma('foreign_key_check');
    assert.deepEqual(violations, [], 'нарушений ссылочной целостности нет');
  } finally {
    temporary.cleanup();
  }
});

test('TC-05-11: откат транзакции не оставляет частично созданных связей', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 's1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertCharacter(sqlite, 'p2', 'c2');

    assert.throws(() =>
      database.withTransaction(temporary.connection.client, () => {
        sqlite
          .prepare(
            'INSERT INTO scene_characters (project_id, scene_id, character_id, created_at) VALUES (?, ?, ?, 1)',
          )
          .run('p1', 's1', 'c1');
        sqlite
          .prepare(
            'INSERT INTO scene_characters (project_id, scene_id, character_id, created_at) VALUES (?, ?, ?, 1)',
          )
          .run('p1', 's1', 'c2');
      }),
    );

    const rows = sqlite.prepare('SELECT COUNT(*) AS n FROM scene_characters').get();
    assert.equal(rows.n, 0, 'успешная первая вставка откачена вместе с ошибочной второй');
    assert.deepEqual(sqlite.pragma('foreign_key_check'), []);
  } finally {
    temporary.cleanup();
  }
});

test('ON DELETE CASCADE: удаление проекта уносит его содержимое', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 's1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertAsset(sqlite, 'p1', 'a1');

    sqlite
      .prepare(
        'INSERT INTO scene_characters (project_id, scene_id, character_id, created_at) VALUES (?, ?, ?, 1)',
      )
      .run('p1', 's1', 'c1');
    sqlite
      .prepare(
        'INSERT INTO scene_assets (project_id, scene_id, asset_id, purpose, created_at) VALUES (?, ?, ?, NULL, 1)',
      )
      .run('p1', 's1', 'a1');

    sqlite.prepare('DELETE FROM projects WHERE id = ?').run('p1');

    const counts = {
      episodes: sqlite.prepare('SELECT COUNT(*) AS n FROM episodes').get().n,
      scenes: sqlite.prepare('SELECT COUNT(*) AS n FROM scenes').get().n,
      characters: sqlite.prepare('SELECT COUNT(*) AS n FROM characters').get().n,
      assets: sqlite.prepare('SELECT COUNT(*) AS n FROM assets').get().n,
      sceneCharacters: sqlite.prepare('SELECT COUNT(*) AS n FROM scene_characters').get().n,
      sceneAssets: sqlite.prepare('SELECT COUNT(*) AS n FROM scene_assets').get().n,
    };

    assert.deepEqual(
      counts,
      {
        episodes: 0,
        scenes: 0,
        characters: 0,
        assets: 0,
        sceneCharacters: 0,
        sceneAssets: 0,
      },
      'всё содержимое проекта удалено каскадом',
    );
  } finally {
    temporary.cleanup();
  }
});

test('ON DELETE SET NULL: журнал действий сохраняется после удаления проекта', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    sqlite
      .prepare(
        `INSERT INTO audit_logs
          (id, project_id, actor, action, entity_type, entity_id, summary, details_json, created_at)
         VALUES ('a1', 'p1', 'local_user', 'project.created', 'project', 'p1', 'Создан', '{}', 1)`,
      )
      .run();

    sqlite.prepare('DELETE FROM projects WHERE id = ?').run('p1');

    const row = sqlite.prepare('SELECT project_id, entity_id FROM audit_logs WHERE id = ?').get('a1');
    assert.equal(row.project_id, null, 'project_id обнулён');
    assert.equal(row.entity_id, 'p1', 'история сохранена');
  } finally {
    temporary.cleanup();
  }
});

test('ON DELETE RESTRICT: канонический материал защищает персонажа и проект', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertCanonicalAsset(sqlite, 'p1', 'c1', 'ca1');

    assert.throws(
      () => sqlite.prepare('DELETE FROM characters WHERE id = ?').run('c1'),
      /FOREIGN KEY constraint failed/u,
      'персонажа с каноническим материалом удалить нельзя',
    );
    assert.throws(
      () => sqlite.prepare('DELETE FROM projects WHERE id = ?').run('p1'),
      /FOREIGN KEY constraint failed/u,
      'проект с каноническим материалом удалить нельзя',
    );
  } finally {
    temporary.cleanup();
  }
});

test('ADR-049: удаление проекта при живых jobs отклоняется внешним ключом', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    sqlite
      .prepare(
        `INSERT INTO jobs
          (id, project_id, episode_id, scene_id, type, status, progress, input_json,
           output_json, error_code, error_message, attempts, max_attempts,
           cancel_requested_at, worker_id, protocol_version, idempotency_key,
           created_at, started_at, finished_at, heartbeat_at)
         VALUES ('j1', 'p1', NULL, NULL, 'render', 'queued', 0, '{}', NULL, NULL, NULL,
                 0, 1, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL)`,
      )
      .run();

    assert.throws(
      () => sqlite.prepare('DELETE FROM projects WHERE id = ?').run('p1'),
      /FOREIGN KEY constraint failed/u,
      'удаление отклонено внешним ключом, а не CHECK-ограничением',
    );

    const job = sqlite.prepare('SELECT project_id FROM jobs WHERE id = ?').get('j1');
    assert.equal(job.project_id, 'p1', 'задача осталась привязанной к проекту');
  } finally {
    temporary.cleanup();
  }
});

test('job_attempts.seq монотонно возрастает и не переиспользуется', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    sqlite
      .prepare(
        `INSERT INTO jobs
          (id, project_id, episode_id, scene_id, type, status, progress, input_json,
           output_json, error_code, error_message, attempts, max_attempts,
           cancel_requested_at, worker_id, protocol_version, idempotency_key,
           created_at, started_at, finished_at, heartbeat_at)
         VALUES ('j1', NULL, NULL, NULL, 'render', 'queued', 0, '{}', NULL, NULL, NULL,
                 0, 1, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL)`,
      )
      .run();

    const insertAttempt = sqlite.prepare(
      `INSERT INTO job_attempts
        (id, job_id, attempt_number, worker_id, status, temp_dir, cancel_requested_at,
         started_at, finished_at, result_manifest_json, created_at, updated_at)
       VALUES (?, 'j1', ?, NULL, 'assigned', NULL, NULL, NULL, NULL, NULL, 1, 1)`,
    );

    insertAttempt.run('a1', 1);
    insertAttempt.run('a2', 2);
    const firstSeq = sqlite.prepare('SELECT seq FROM job_attempts WHERE id = ?').get('a1').seq;
    const secondSeq = sqlite.prepare('SELECT seq FROM job_attempts WHERE id = ?').get('a2').seq;
    assert.ok(secondSeq > firstSeq, 'seq возрастает');

    sqlite.prepare('DELETE FROM job_attempts WHERE id = ?').run('a2');
    insertAttempt.run('a3', 3);
    const thirdSeq = sqlite.prepare('SELECT seq FROM job_attempts WHERE id = ?').get('a3').seq;
    assert.ok(thirdSeq > secondSeq, 'seq не переиспользуется после удаления строки');
  } finally {
    temporary.cleanup();
  }
});
