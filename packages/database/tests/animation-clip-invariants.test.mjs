/**
 * Инварианты базы данных для библиотеки анимационных клипов.
 *
 * Проверяют то, что не может обеспечить сервис: единственность имени среди
 * клипов в работе, не более одного утверждённого клипа на имя и каскадное
 * удаление клипов вместе с проектом. Сценарии TC-24-01…TC-24-03
 * (`docs/TEST_SPECIFICATION.md`, ISSUE-24).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

const DOCUMENT = JSON.stringify({
  version: 1,
  durationMs: 2000,
  loop: true,
  tracks: [
    {
      target: 'character',
      keyframes: [
        {
          timeMs: 0,
          rotation: 0,
          offsetX: 0,
          offsetY: 0,
          scale: 1,
          interpolation: 'linear',
        },
      ],
    },
  ],
});

/** Создаёт временную базу с применёнными миграциями. */
function createMigratedDatabase() {
  return database.createTemporaryDatabase({ prefix: 'mig-studio-animation-' });
}

/** Вставляет проект. */
function insertProject(sqlite, id) {
  sqlite
    .prepare(
      'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(id, `Проект ${id}`, '', 'active', 1, 1);
}

/** Вставляет клип библиотеки. */
function insertClip(sqlite, projectId, id, name, status, category = 'gesture') {
  sqlite
    .prepare(
      `INSERT INTO animation_clips
        (id, project_id, name, category, status, document_json, duration_ms, loop,
         created_by, created_at, updated_at, submitted_at, approved_at, archived_at)
       VALUES (?, ?, ?, ?, ?, ?, 2000, 1, 'local_user', 1, 1, ?, ?, ?)`,
    )
    .run(
      id,
      projectId,
      name,
      category,
      status,
      DOCUMENT,
      status === 'draft' ? null : 2,
      status === 'approved' ? 2 : null,
      status === 'archived' ? 2 : null,
    );
}

test('TC-24-01: имя клипа уникально среди клипов в работе', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertClip(sqlite, 'p1', 'c1', 'машет рукой', 'draft');

    assert.throws(
      () => insertClip(sqlite, 'p1', 'c2', 'машет рукой', 'pending_approval'),
      /UNIQUE constraint failed/u,
      'второй клип в работе с тем же именем не создаётся',
    );

    // Утверждённый клип занимает имя отдельно: под него можно завести новый
    // черновик — так исправление клипа не ломает уже собранные сцены.
    insertClip(sqlite, 'p1', 'c3', 'машет рукой', 'approved');
    const drafts = sqlite
      .prepare("SELECT COUNT(*) AS n FROM animation_clips WHERE name = 'машет рукой' AND status = 'draft'")
      .get();
    assert.equal(drafts.n, 1, 'черновик с именем утверждённого клипа допустим');
  } finally {
    temporary.cleanup();
  }
});

test('TC-24-02: утверждённый клип на имя не более один', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertClip(sqlite, 'p1', 'c1', 'дыхание', 'approved');
    insertClip(sqlite, 'p1', 'c2', 'дыхание', 'pending_approval');

    assert.throws(
      () =>
        sqlite
          .prepare("UPDATE animation_clips SET status = 'approved' WHERE id = 'c2'")
          .run(),
      /UNIQUE constraint failed/u,
      'partial unique index отклоняет два утверждённых клипа на имя',
    );

    // Порядок archive-old → approve-new обязателен: сначала освобождается
    // место единственного утверждённого клипа.
    sqlite
      .prepare("UPDATE animation_clips SET status = 'archived' WHERE id = 'c1'")
      .run();
    sqlite
      .prepare("UPDATE animation_clips SET status = 'approved' WHERE id = 'c2'")
      .run();

    const approved = sqlite
      .prepare("SELECT COUNT(*) AS n FROM animation_clips WHERE status = 'approved' AND name = 'дыхание'")
      .get();
    assert.equal(approved.n, 1);
  } finally {
    temporary.cleanup();
  }
});

test('TC-24-03: удаление проекта уносит его клипы', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');
    insertProject(sqlite, 'p2');
    insertClip(sqlite, 'p1', 'c1', 'машет рукой', 'approved');
    insertClip(sqlite, 'p2', 'c2', 'машет рукой', 'approved');

    sqlite.prepare("DELETE FROM projects WHERE id = 'p1'").run();

    const remaining = sqlite
      .prepare('SELECT COUNT(*) AS n FROM animation_clips')
      .get();
    assert.equal(remaining.n, 1, 'клипы удалённого проекта унесены каскадом');

    const other = sqlite
      .prepare("SELECT COUNT(*) AS n FROM animation_clips WHERE project_id = 'p2'")
      .get();
    assert.equal(other.n, 1, 'клипы другого проекта сохранены');
  } finally {
    temporary.cleanup();
  }
});

test('TC-24-04: категория и статус клипа ограничены перечнем', () => {
  const temporary = createMigratedDatabase();
  try {
    const { sqlite } = temporary.connection;
    insertProject(sqlite, 'p1');

    assert.throws(
      () => insertClip(sqlite, 'p1', 'c1', 'машет рукой', 'draft', 'unknown'),
      /CHECK constraint failed/u,
      'неизвестная категория отклоняется',
    );

    assert.throws(
      () => insertClip(sqlite, 'p1', 'c2', 'машет рукой', 'published'),
      /CHECK constraint failed/u,
      'неизвестный статус отклоняется',
    );
  } finally {
    temporary.cleanup();
  }
});
