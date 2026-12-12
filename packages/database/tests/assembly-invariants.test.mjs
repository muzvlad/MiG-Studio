/**
 * Инварианты базы данных для монтажа эпизода.
 *
 * Проверяют то, что не может обеспечить сервис: единственность перехода на
 * кадр, границу проектов для перехода и дорожки, каскадное удаление сцены и
 * эпизода, запрет удаления используемого ассета и диапазоны значений дорожки
 * (TC-26-04…TC-26-07, `docs/TEST_SPECIFICATION.md`, ISSUE-26).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

/** Создаёт временную базу с применёнными миграциями. */
function createMigratedDatabase() {
  return database.createTemporaryDatabase({ prefix: 'mig-studio-assembly-' });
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

/** Вставляет сцену. */
function insertScene(sqlite, projectId, episodeId, id, sortOrder = 0) {
  sqlite
    .prepare(
      `INSERT INTO scenes
        (id, project_id, episode_id, sort_order, title, description, duration_seconds,
         script_text, readiness_status, notes, metadata_json, script_id, heading, location_id,
         shot_type, camera_movement, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'Сцена', '', 30, '', 'draft', '', '{}', NULL, NULL, NULL, NULL, NULL, 1, 1)`,
    )
    .run(id, projectId, episodeId, sortOrder);
}

/** Вставляет ассет категории `music`. */
function insertAsset(sqlite, projectId, id, category = 'music') {
  sqlite
    .prepare(
      `INSERT INTO assets
        (id, project_id, episode_id, canonical_version_id, name, category, description,
         stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical,
         metadata_json, created_at, updated_at)
       VALUES (?, ?, NULL, NULL, ?, ?, '', ?, 'audio/mpeg', 1, ?, 'approved', 0, '{}', 1, 1)`,
    )
    .run(
      id,
      projectId,
      `Ассет ${id}`,
      category,
      `assets/${projectId}/${id}/file.mp3`,
      'c'.repeat(64),
    );
}

/** Вставляет переход монтажа. */
function insertTransition(sqlite, projectId, sceneId, id, type = 'dissolve', durationMs = 500) {
  sqlite
    .prepare(
      `INSERT INTO episode_transitions
        (id, project_id, scene_id, type, duration_ms, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 1)`,
    )
    .run(id, projectId, sceneId, type, durationMs);
}

/** Вставляет аудиодорожку эпизода. */
function insertTrack(sqlite, projectId, episodeId, id, assetId, overrides = {}) {
  sqlite
    .prepare(
      `INSERT INTO episode_audio_tracks
        (id, project_id, episode_id, name, kind, asset_id, start_ms, volume, muted,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
    )
    .run(
      id,
      projectId,
      episodeId,
      overrides.name ?? 'Музыка',
      overrides.kind ?? 'music',
      assetId,
      overrides.startMs ?? 0,
      overrides.volume ?? 0.5,
      overrides.muted ?? 0,
    );
}

test('переходы монтажа: на кадр один переход', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 'sc1');
    insertScene(sqlite, 'p1', 'e1', 'sc2', 1);

    insertTransition(sqlite, 'p1', 'sc1', 't1');

    assert.throws(
      () => insertTransition(sqlite, 'p1', 'sc1', 't2', 'wipe_left'),
      /UNIQUE constraint failed/iu,
      'второй переход того же кадра отклоняется базой',
    );

    // Другой кадр перехода имеет: ограничение относится к кадру, а не к эпизоду.
    insertTransition(sqlite, 'p1', 'sc2', 't3', 'wipe_right');
  } finally {
    temporary.cleanup();
  }
});

test('переходы монтажа: тип и длительность ограничены CHECK-constraint', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 'sc1');

    assert.throws(
      () => insertTransition(sqlite, 'p1', 'sc1', 't1', 'cut'),
      /CHECK constraint failed/iu,
      'неизвестный тип перехода отклоняется базой',
    );

    assert.throws(
      () => insertTransition(sqlite, 'p1', 'sc1', 't2', 'dissolve', 0),
      /CHECK constraint failed/iu,
      'нулевая длительность перехода отклоняется базой',
    );
  } finally {
    temporary.cleanup();
  }
});

test('граница проектов: переход не ссылается на сцену чужого проекта', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertEpisode(sqlite, 'p1', 'e1');
    insertEpisode(sqlite, 'p2', 'e2');
    insertScene(sqlite, 'p2', 'e2', 'sc2');

    assert.throws(
      () => insertTransition(sqlite, 'p1', 'sc2', 't1'),
      /FOREIGN KEY constraint failed/iu,
      'переход к сцене чужого проекта отклоняется базой',
    );
  } finally {
    temporary.cleanup();
  }
});

test('граница проектов: дорожка не ссылается на ассет и эпизод чужого проекта', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertEpisode(sqlite, 'p1', 'e1');
    insertEpisode(sqlite, 'p2', 'e2');
    insertAsset(sqlite, 'p2', 'a2');

    assert.throws(
      () => insertTrack(sqlite, 'p1', 'e1', 't1', 'a2'),
      /FOREIGN KEY constraint failed/iu,
      'дорожка к ассету чужого проекта отклоняется базой',
    );

    assert.throws(
      () => insertTrack(sqlite, 'p1', 'e2', 't2', 'a2'),
      /FOREIGN KEY constraint failed/iu,
      'дорожка к эпизоду чужого проекта отклоняется базой',
    );
  } finally {
    temporary.cleanup();
  }
});

test('дорожка монтажа: значения ограничены CHECK-constraint', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertAsset(sqlite, 'p1', 'a1');

    assert.throws(
      () => insertTrack(sqlite, 'p1', 'e1', 't1', 'a1', { kind: 'voice' }),
      /CHECK constraint failed/iu,
      'неизвестный вид дорожки отклоняется базой',
    );

    assert.throws(
      () => insertTrack(sqlite, 'p1', 'e1', 't2', 'a1', { volume: 1.5 }),
      /CHECK constraint failed/iu,
      'громкость больше единицы отклоняется базой',
    );

    assert.throws(
      () => insertTrack(sqlite, 'p1', 'e1', 't3', 'a1', { startMs: -1 }),
      /CHECK constraint failed/iu,
      'отрицательная точка входа отклоняется базой',
    );

    assert.throws(
      () => insertTrack(sqlite, 'p1', 'e1', 't4', 'a1', { muted: 2 }),
      /CHECK constraint failed/iu,
      'небулево значение заглушки отклоняется базой',
    );
  } finally {
    temporary.cleanup();
  }
});

test('каскады: удаление сцены уносит её переход', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 'sc1');
    insertTransition(sqlite, 'p1', 'sc1', 't1');

    sqlite.prepare('DELETE FROM scenes WHERE id = ?').run('sc1');

    assert.equal(
      sqlite.prepare('SELECT COUNT(*) AS count FROM episode_transitions').get().count,
      0,
      'переход удалён вместе со сценой',
    );
  } finally {
    temporary.cleanup();
  }
});

test('каскады: удаление эпизода уносит его аудиодорожки', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertAsset(sqlite, 'p1', 'a1');
    insertTrack(sqlite, 'p1', 'e1', 't1', 'a1');

    sqlite.prepare('DELETE FROM episodes WHERE id = ?').run('e1');

    assert.equal(
      sqlite.prepare('SELECT COUNT(*) AS count FROM episode_audio_tracks').get().count,
      0,
      'дорожки удалены вместе с эпизодом',
    );
  } finally {
    temporary.cleanup();
  }
});

test('используемый ассет нельзя удалить молча', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertAsset(sqlite, 'p1', 'a1');
    insertTrack(sqlite, 'p1', 'e1', 't1', 'a1');

    assert.throws(
      () => sqlite.prepare('DELETE FROM assets WHERE id = ?').run('a1'),
      /FOREIGN KEY constraint failed/iu,
      'ассет, занятый дорожкой, защищён внешним ключом',
    );
  } finally {
    temporary.cleanup();
  }
});
