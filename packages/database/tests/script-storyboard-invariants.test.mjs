/**
 * Инварианты базы данных для сценария и раскадровки.
 *
 * Проверяют то, что не может обеспечить сервис: единственность неархивированного
 * и утверждённого сценария эпизода, уникальность порядка строк, границу
 * проектов для локаций и реплик, каскадное удаление связей (TC-25-03…TC-25-07,
 * `docs/TEST_SPECIFICATION.md`, ISSUE-25).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

/** Создаёт временную базу с применёнными миграциями. */
function createMigratedDatabase() {
  return database.createTemporaryDatabase({ prefix: 'mig-studio-script-' });
}

/** Вставляет проект. */
function insertProject(sqlite, id) {
  sqlite
    .prepare(
      'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(id, `Проект ${id}`, '', 'active', 1, 1);
}

/** Вставляет эпизод. */
function insertEpisode(sqlite, projectId, id) {
  sqlite
    .prepare(
      `INSERT INTO episodes
        (id, project_id, episode_number, title, description, status, target_duration_seconds,
         primary_profile_role, secondary_profile_role, created_at, updated_at)
       VALUES (?, ?, 1, 'Эпизод', '', 'idea', 180, 'master', 'adapted', 1, 1)`,
    )
    .run(id, projectId);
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

/** Вставляет ассет категории `backgrounds`. */
function insertAsset(sqlite, projectId, id) {
  sqlite
    .prepare(
      `INSERT INTO assets
        (id, project_id, episode_id, canonical_version_id, name, category, description,
         stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
         metadata_json, created_at, updated_at)
       VALUES (?, ?, NULL, NULL, ?, 'backgrounds', '', ?, 'image/png', 1, ?, 'approved', 0, '{}', 1, 1)`,
    )
    .run(id, projectId, `Фон ${id}`, `assets/${projectId}/${id}/background.png`, 'b'.repeat(64));
}

/** Вставляет сцену. */
function insertScene(sqlite, projectId, episodeId, id, extra = {}) {
  sqlite
    .prepare(
      `INSERT INTO scenes
        (id, project_id, episode_id, sort_order, title, description, duration_seconds,
         script_text, readiness_status, notes, metadata_json, script_id, heading, location_id,
         shot_type, camera_movement, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'Сцена', '', 30, '', 'draft', '', '{}', ?, ?, ?, ?, ?, 1, 1)`,
    )
    .run(
      id,
      projectId,
      episodeId,
      extra.sortOrder ?? 0,
      extra.scriptId ?? null,
      extra.heading ?? null,
      extra.locationId ?? null,
      extra.shotType ?? null,
      extra.cameraMovement ?? null,
    );
}

/** Вставляет сценарий эпизода. */
function insertScript(sqlite, projectId, episodeId, id, status = 'draft') {
  sqlite
    .prepare(
      `INSERT INTO episode_scripts
        (id, project_id, episode_id, title, logline, synopsis, status,
         created_at, updated_at, submitted_at, approved_at, archived_at)
       VALUES (?, ?, ?, 'Сценарий', '', '', ?, 1, 1, NULL, NULL, NULL)`,
    )
    .run(id, projectId, episodeId, status);
}

/** Вставляет локацию. */
function insertLocation(sqlite, projectId, id, backgroundAssetId = null, status = 'draft') {
  sqlite
    .prepare(
      `INSERT INTO locations
        (id, project_id, name, description, background_asset_id, status, created_at, updated_at)
       VALUES (?, ?, ?, '', ?, ?, 1, 1)`,
    )
    .run(id, projectId, `Локация ${id}`, backgroundAssetId, status);
}

/** Вставляет строку сценария. */
function insertLine(sqlite, projectId, sceneId, id, sortOrder, characterId = null) {
  sqlite
    .prepare(
      `INSERT INTO script_lines
        (id, project_id, scene_id, sort_order, kind, character_id, text, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'Текст', 1, 1)`,
    )
    .run(id, projectId, sceneId, sortOrder, characterId === null ? 'action' : 'dialogue', characterId);
}

test('сценарий: неархивированный сценарий один на эпизод', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');

    insertScript(sqlite, 'p1', 'e1', 's1', 'draft');

    assert.throws(
      () => insertScript(sqlite, 'p1', 'e1', 's2', 'pending_approval'),
      /UNIQUE constraint failed/iu,
      'второй сценарий в работе отклоняется базой',
    );

    // Архивный сценарий не занимает место: новая ревизия создаётся свободно.
    sqlite.prepare("UPDATE episode_scripts SET status = 'archived' WHERE id = 's1'").run();
    insertScript(sqlite, 'p1', 'e1', 's2', 'draft');
  } finally {
    temporary.cleanup();
  }
});

test('сценарий: утверждённый сценарий один на эпизод', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');

    insertScript(sqlite, 'p1', 'e1', 's1', 'approved');

    assert.throws(
      () => insertScript(sqlite, 'p1', 'e1', 's2', 'approved'),
      /UNIQUE constraint failed/iu,
      'второй утверждённый сценарий отклоняется базой',
    );
  } finally {
    temporary.cleanup();
  }
});

test('строки сценария: порядок внутри сцены уникален', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 'sc1');

    insertLine(sqlite, 'p1', 'sc1', 'l1', 0);
    insertLine(sqlite, 'p1', 'sc1', 'l2', 1);

    assert.throws(
      () => insertLine(sqlite, 'p1', 'sc1', 'l3', 1),
      /UNIQUE constraint failed/iu,
      'повтор позиции строки отклоняется базой',
    );
  } finally {
    temporary.cleanup();
  }
});

test('локации: название локации уникально среди неархивированных', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');

    insertLocation(sqlite, 'p1', 'loc1');

    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO locations
              (id, project_id, name, description, background_asset_id, status, created_at, updated_at)
             VALUES ('loc2', 'p1', 'Локация loc1', '', NULL, 'draft', 1, 1)`,
          )
          .run(),
      /UNIQUE constraint failed/iu,
      'повтор названия локации отклоняется базой',
    );

    // Архивная локация освобождает название.
    sqlite.prepare("UPDATE locations SET status = 'archived' WHERE id = 'loc1'").run();
    sqlite
      .prepare(
        `INSERT INTO locations
          (id, project_id, name, description, background_asset_id, status, created_at, updated_at)
         VALUES ('loc2', 'p1', 'Локация loc1', '', NULL, 'draft', 1, 1)`,
      )
      .run();
  } finally {
    temporary.cleanup();
  }
});

test('граница проектов: сцена не ссылается на чужой сценарий и локацию', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertEpisode(sqlite, 'p1', 'e1');
    insertEpisode(sqlite, 'p2', 'e2');

    insertScript(sqlite, 'p2', 'e2', 's2');
    insertLocation(sqlite, 'p2', 'loc2');

    assert.throws(
      () => insertScene(sqlite, 'p1', 'e1', 'sc1', { scriptId: 's2' }),
      /FOREIGN KEY constraint failed/iu,
      'сценарий другого проекта отклоняется базой',
    );

    assert.throws(
      () => insertScene(sqlite, 'p1', 'e1', 'sc1', { locationId: 'loc2' }),
      /FOREIGN KEY constraint failed/iu,
      'локация другого проекта отклоняется базой',
    );
  } finally {
    temporary.cleanup();
  }
});

test('граница проектов: реплика не ссылается на чужого персонажа', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 'sc1');
    insertCharacter(sqlite, 'p2', 'c2');

    assert.throws(
      () => insertLine(sqlite, 'p1', 'sc1', 'l1', 0, 'c2'),
      /FOREIGN KEY constraint failed/iu,
      'персонаж другого проекта отклоняется базой',
    );
  } finally {
    temporary.cleanup();
  }
});

test('каскады: удаление сцены уносит строки сценария', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 'sc1');
    insertLine(sqlite, 'p1', 'sc1', 'l1', 0);

    sqlite.prepare('DELETE FROM scenes WHERE id = ?').run('sc1');

    const remaining = sqlite.prepare('SELECT COUNT(*) AS count FROM script_lines').get();
    assert.equal(remaining.count, 0, 'строки сценария удалены вместе со сценой');
  } finally {
    temporary.cleanup();
  }
});

test('каскады: удаление проекта уносит сценарий, локации и сцены', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertLocation(sqlite, 'p1', 'loc1');
    insertScript(sqlite, 'p1', 'e1', 's1');
    insertScene(sqlite, 'p1', 'e1', 'sc1', { scriptId: 's1', locationId: 'loc1' });
    insertLine(sqlite, 'p1', 'sc1', 'l1', 0);

    sqlite.prepare('DELETE FROM projects WHERE id = ?').run('p1');

    assert.equal(
      sqlite.prepare('SELECT COUNT(*) AS count FROM episode_scripts').get().count,
      0,
      'сценарий удалён вместе с проектом',
    );
    assert.equal(
      sqlite.prepare('SELECT COUNT(*) AS count FROM locations').get().count,
      0,
      'локации удалены вместе с проектом',
    );
    assert.equal(
      sqlite.prepare('SELECT COUNT(*) AS count FROM scenes').get().count,
      0,
      'сцены удалены вместе с проектом',
    );
  } finally {
    temporary.cleanup();
  }
});

test('фон локации: ассет другого проекта отклоняется базой', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertAsset(sqlite, 'p2', 'a2');

    assert.throws(
      () => insertLocation(sqlite, 'p1', 'loc1', 'a2'),
      /FOREIGN KEY constraint failed/iu,
      'фон другого проекта отклоняется базой',
    );
  } finally {
    temporary.cleanup();
  }
});
