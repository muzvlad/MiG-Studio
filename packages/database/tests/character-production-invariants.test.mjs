/**
 * Инварианты базы данных для производственного профиля персонажа.
 *
 * Проверяют то, что не может обеспечить сервис: единственность утверждённой
 * версии, границы проектов в привязках сцены и каскадное удаление связей.
 * Сценарии TC-23-11…TC-23-15 (`docs/TEST_SPECIFICATION.md`, ISSUE-23).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

const CHECKSUM = 'a'.repeat(64);

/** Создаёт временную базу с применёнными миграциями. */
function createMigratedDatabase() {
  return database.createTemporaryDatabase({ prefix: 'mig-studio-profile-' });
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
        (id, project_id, episode_number, title, description, status, target_duration_seconds,
         primary_profile_role, secondary_profile_role, created_at, updated_at)
       VALUES (?, ?, 1, 'Эпизод', '', 'idea', 180, 'master', 'adapted', 1, 1)`,
    )
    .run(id, projectId);
}

/** Вставляет сцену. */
function insertScene(sqlite, projectId, episodeId, id) {
  sqlite
    .prepare(
      `INSERT INTO scenes
        (id, project_id, episode_id, sort_order, title, description, duration_seconds,
         script_text, readiness_status, notes, metadata_json, created_at, updated_at)
       VALUES (?, ?, ?, 1, 'Сцена', '', 30, '', 'draft', '', '{}', 1, 1)`,
    )
    .run(id, projectId, episodeId);
}

/** Вставляет связь сцены с персонажем. */
function insertSceneCharacter(sqlite, projectId, sceneId, characterId) {
  sqlite
    .prepare(
      'INSERT INTO scene_characters (project_id, scene_id, character_id, created_at) VALUES (?, ?, ?, 1)',
    )
    .run(projectId, sceneId, characterId);
}

/** Вставляет производственный профиль. */
function insertProfile(sqlite, projectId, characterId, id) {
  sqlite
    .prepare(
      `INSERT INTO character_production_profiles
        (id, project_id, character_id, created_at, updated_at)
       VALUES (?, ?, ?, 1, 1)`,
    )
    .run(id, projectId, characterId);
}

/** Вставляет версию профиля. */
function insertProfileVersion(sqlite, profileId, id, status, versionNumber = 1) {
  sqlite
    .prepare(
      `INSERT INTO character_production_profile_versions
        (id, profile_id, version_number, document_json, status, created_by, created_at,
         submitted_at, approved_at, archived_at)
       VALUES (?, ?, ?, '{"version":1}', ?, 'local_user', 1, ?, ?, ?)`,
    )
    .run(
      id,
      profileId,
      versionNumber,
      status,
      status === 'pending_approval' ? 2 : null,
      status === 'approved' ? 2 : null,
      status === 'archived' ? 2 : null,
    );
}

test('TC-23-11: у персонажа не может быть двух профилей', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertProfile(sqlite, 'p1', 'c1', 'pr1');

    assert.throws(
      () => insertProfile(sqlite, 'p1', 'c1', 'pr2'),
      /UNIQUE constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('TC-23-12: утверждённая версия профиля не более одна', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertProfile(sqlite, 'p1', 'c1', 'pr1');
    insertProfileVersion(sqlite, 'pr1', 'v1', 'approved');
    insertProfileVersion(sqlite, 'pr1', 'v2', 'pending_approval', 2);

    assert.throws(
      () =>
        sqlite
          .prepare("UPDATE character_production_profile_versions SET status = 'approved' WHERE id = 'v2'")
          .run(),
      /UNIQUE constraint failed/u,
      'partial unique index отклоняет две утверждённые версии',
    );

    // Порядок archive-old → approve-new обязателен: сначала освобождается
    // место единственной утверждённой версии.
    sqlite
      .prepare("UPDATE character_production_profile_versions SET status = 'archived' WHERE id = 'v1'")
      .run();
    sqlite
      .prepare("UPDATE character_production_profile_versions SET status = 'approved' WHERE id = 'v2'")
      .run();

    const approved = sqlite
      .prepare("SELECT COUNT(*) AS n FROM character_production_profile_versions WHERE status = 'approved'")
      .get();
    assert.equal(approved.n, 1);
  } finally {
    temporary.cleanup();
  }
});

test('TC-23-13: привязка сцены требует персонажа сцены и того же проекта', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertCharacter(sqlite, 'p1', 'c1');
    insertCharacter(sqlite, 'p2', 'c2');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 'sc1');
    insertSceneCharacter(sqlite, 'p1', 'sc1', 'c1');
    insertProfile(sqlite, 'p1', 'c1', 'pr1');
    insertProfileVersion(sqlite, 'pr1', 'v1', 'approved');

    // Персонаж, которого нет в сцене, привязать нельзя.
    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO scene_character_profile_references
              (project_id, scene_id, character_id, profile_id, version_id, created_at)
             VALUES ('p1', 'sc1', 'c2', 'pr1', 'v1', 1)`,
          )
          .run(),
      /FOREIGN KEY constraint failed/u,
    );

    // Профиль чужого проекта привязать нельзя.
    insertProfile(sqlite, 'p2', 'c2', 'pr2');
    insertProfileVersion(sqlite, 'pr2', 'v2', 'approved');
    assert.throws(
      () =>
        sqlite
          .prepare(
            `INSERT INTO scene_character_profile_references
              (project_id, scene_id, character_id, profile_id, version_id, created_at)
             VALUES ('p1', 'sc1', 'c1', 'pr2', 'v2', 1)`,
          )
          .run(),
      /FOREIGN KEY constraint failed/u,
    );
  } finally {
    temporary.cleanup();
  }
});

test('TC-23-14: удаление персонажа уносит его профиль, а удаление сцены — привязки', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 'sc1');
    insertSceneCharacter(sqlite, 'p1', 'sc1', 'c1');
    insertProfile(sqlite, 'p1', 'c1', 'pr1');
    insertProfileVersion(sqlite, 'pr1', 'v1', 'approved');
    sqlite
      .prepare(
        `INSERT INTO scene_character_profile_references
          (project_id, scene_id, character_id, profile_id, version_id, created_at)
         VALUES ('p1', 'sc1', 'c1', 'pr1', 'v1', 1)`,
      )
      .run();

    sqlite.prepare("DELETE FROM scenes WHERE id = 'sc1'").run();
    const references = sqlite
      .prepare('SELECT COUNT(*) AS n FROM scene_character_profile_references')
      .get();
    assert.equal(references.n, 0, 'привязки сцены удалены каскадом');

    sqlite.prepare("DELETE FROM characters WHERE id = 'c1'").run();
    const profiles = sqlite
      .prepare('SELECT COUNT(*) AS n FROM character_production_profiles')
      .get();
    const versions = sqlite
      .prepare('SELECT COUNT(*) AS n FROM character_production_profile_versions')
      .get();
    assert.equal(profiles.n, 0, 'профиль персонажа удалён каскадом');
    assert.equal(versions.n, 0, 'версии профиля удалены каскадом');
  } finally {
    temporary.cleanup();
  }
});

test('TC-23-15: версия, привязанная к сцене, не удаляется вместе с профилем', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertCharacter(sqlite, 'p1', 'c1');
    insertEpisode(sqlite, 'p1', 'e1');
    insertScene(sqlite, 'p1', 'e1', 'sc1');
    insertSceneCharacter(sqlite, 'p1', 'sc1', 'c1');
    insertProfile(sqlite, 'p1', 'c1', 'pr1');
    insertProfileVersion(sqlite, 'pr1', 'v1', 'approved');
    sqlite
      .prepare(
        `INSERT INTO scene_character_profile_references
          (project_id, scene_id, character_id, profile_id, version_id, created_at)
         VALUES ('p1', 'sc1', 'c1', 'pr1', 'v1', 1)`,
      )
      .run();

    assert.throws(
      () => sqlite.prepare("DELETE FROM character_production_profile_versions WHERE id = 'v1'").run(),
      /FOREIGN KEY constraint failed/u,
      'версия в работе не удаляется',
    );
  } finally {
    temporary.cleanup();
  }
});
