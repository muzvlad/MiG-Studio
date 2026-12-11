/**
 * Тесты отката удаления: байты не уничтожаются, если файл не удалось вернуть.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.1 (P0).
 * Спецификация: `docs/specs/024-deletion-quarantine-safety.md`.
 *
 * Сценарий внешнего вмешательства моделируется часами теста: файл уже лежит в
 * карантине, после чего «посторонний процесс» занимает исходный путь и убирает
 * второй файл из карантина. Проверяется, что откат не удаляет оставшееся
 * содержимое, а операция остаётся в журнале карантина.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

/** Минимальный корректный PNG. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t, options) {
  const harness = await createHarness(options);
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Создаёт эпизод через API. */
async function createEpisode(harness, projectId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Создаёт сцену через API. */
async function createScene(harness, episodeId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeId}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Первая сцена' },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/**
 * Часы с внешним вмешательством.
 *
 * Вмешательство срабатывает один раз — в момент, когда файл уже лежит в
 * карантине, но проверка содержимого ещё не завершена. Это тот же класс
 * событий, что и посторонний процесс в реальной студии: файл занимает
 * исходный путь, второй файл исчезает из карантина или меняет содержимое.
 *
 * @param {() => { readonly storageRoot: string } | null} contextProvider
 *   доступ к storage root, когда harness уже создан.
 * @param {() => string} sceneRootProvider путь каталога сцены.
 * @param {{ readonly blockOriginalPath: boolean, readonly removeFromQuarantine: boolean, readonly corruptInQuarantine: boolean }} options
 *   что именно делает «посторонний процесс».
 */
function createInterferingClock(contextProvider, sceneRootProvider, options) {
  let fired = false;

  return {
    now() {
      if (!fired) {
        fired = interfere();
      }
      return Date.now();
    },
  };

  function interfere() {
    const context = contextProvider();
    if (context === null) {
      return false;
    }

    const quarantineRoot = join(context.storageRoot, 'quarantine');
    if (!existsSync(quarantineRoot)) {
      return false;
    }

    for (const operationId of readdirSync(quarantineRoot)) {
      const notesInQuarantine = join(quarantineRoot, operationId, 'notes.txt');
      if (!existsSync(notesInQuarantine)) {
        continue;
      }

      if (options.blockOriginalPath) {
        // Посторонний файл занимает исходный путь: откат вернуть файл не сможет.
        writeFileSync(join(sceneRootProvider(), 'notes.txt'), 'занято', 'utf8');
      }
      if (options.removeFromQuarantine) {
        // Второй файл исчезает из карантина: проверка содержимого падает.
        rmSync(join(quarantineRoot, operationId, 'renders', 'frame-1.png'), { force: true });
      }
      if (options.corruptInQuarantine) {
        // Содержимое второго файла меняется после переноса: checksum не совпадает.
        writeFileSync(join(quarantineRoot, operationId, 'renders', 'frame-1.png'), 'подменено', 'utf8');
      }

      return true;
    }

    return false;
  }
}

/** Готовит сцену с двумя файлами в каталоге хранения. */
function prepareSceneFiles(storageRoot, projectId, sceneId) {
  const sceneRoot = join(storageRoot, 'projects', projectId, 'scenes', sceneId);
  mkdirSync(join(sceneRoot, 'renders'), { recursive: true });
  writeFileSync(join(sceneRoot, 'renders', 'frame-1.png'), PNG_BYTES);
  writeFileSync(join(sceneRoot, 'notes.txt'), 'заметки', 'utf8');
  return sceneRoot;
}

/** Читает события журнала действий по действию. */
function auditEntries(harness, action) {
  return selectRows(harness, 'SELECT * FROM audit_logs WHERE action = ? ORDER BY created_at', action).map(
    (row) => ({ ...row, details: JSON.parse(row.details_json) }),
  );
}

/**
 * Создаёт студию со сценой из двух файлов и часами с вмешательством.
 *
 * @param {import('node:test').TestContext} t контекст теста.
 * @param {{ readonly blockOriginalPath: boolean, readonly removeFromQuarantine: boolean, readonly corruptInQuarantine: boolean }} options
 *   поведение «постороннего процесса».
 */
async function sceneWithInterference(t, options) {
  let harness = null;
  let sceneRoot = '';

  const clock = createInterferingClock(
    () => (harness === null ? null : { storageRoot: harness.config.storageRoot }),
    () => sceneRoot,
    options,
  );

  harness = await harnessFor(t, { clock });

  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  sceneRoot = prepareSceneFiles(harness.config.storageRoot, project.id, scene.id);

  return { harness, project, scene, sceneRoot };
}

test('откат удаления не уничтожает файл, который не удалось вернуть', async (t) => {
  const { harness, scene, sceneRoot } = await sceneWithInterference(t, {
    blockOriginalPath: true,
    removeFromQuarantine: true,
    corruptInQuarantine: false,
  });

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'FILE_ALREADY_MISSING');

  assert.ok(
    selectRow(harness, 'SELECT * FROM scenes WHERE id = ?', scene.id),
    'сцена не удалена из БД: откат отменил удаление целиком',
  );

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  assert.ok(operation, 'операция карантина осталась в журнале');
  assert.equal(operation.state, 'aborted');
  assert.equal(operation.error_code, 'FILE_ALREADY_MISSING');

  const quarantineNotes = join(
    harness.config.storageRoot,
    ...`${operation.quarantine_root_path}/notes.txt`.split('/'),
  );
  assert.ok(existsSync(quarantineNotes), 'файл остался в карантине');
  assert.equal(readFileSync(quarantineNotes, 'utf8'), 'заметки', 'содержимое файла не изменено');

  const entry = selectRow(
    harness,
    'SELECT * FROM deletion_manifest_entries WHERE relative_path = ?',
    'notes.txt',
  );
  // Файл перемещён и проверен, но не возвращён: он остаётся в карантине.
  assert.equal(entry.move_state, 'verified', 'запись манифеста сохранила состояние verified');

  assert.ok(
    existsSync(join(sceneRoot, 'notes.txt')),
    'посторонний файл на исходном пути не тронут',
  );

  const aborted = auditEntries(harness, 'deletion.aborted_incomplete');
  assert.equal(aborted.length, 1, 'в журнале действий есть событие о неполном откате');
  assert.deepEqual(aborted[0].details.rollbackBlockedPaths, ['notes.txt']);
  assert.equal(aborted[0].details.outcome, 'aborted');

  const detail = await inject(harness, {
    method: 'GET',
    url: `/api/v1/deletion-operations/${operation.id}`,
  });
  assert.equal(detail.statusCode, 200, detail.body);
  assert.equal(detail.json().state, 'aborted');
  assert.equal(detail.json().errorCode, 'FILE_ALREADY_MISSING');

  const list = await inject(harness, { method: 'GET', url: '/api/v1/deletion-operations' });
  assert.equal(list.statusCode, 200, list.body);
  assert.ok(
    list.json().items.some((item) => item.id === operation.id),
    'операция видна в журнале карантина',
  );
});

test('откат без блокировок удаляет карантин, операцию и манифест', async (t) => {
  const { harness, scene, sceneRoot } = await sceneWithInterference(t, {
    blockOriginalPath: false,
    removeFromQuarantine: true,
    corruptInQuarantine: false,
  });

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'FILE_ALREADY_MISSING');

  assert.equal(
    selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1'),
    undefined,
    'операция удалена из журнала: откат вернул все файлы',
  );
  assert.equal(
    selectRow(harness, 'SELECT * FROM deletion_manifest_entries LIMIT 1'),
    undefined,
    'манифест удалён вместе с операцией',
  );
  assert.ok(
    existsSync(join(sceneRoot, 'notes.txt')),
    'файл возвращён на исходное место',
  );
  assert.equal(
    readFileSync(join(sceneRoot, 'notes.txt'), 'utf8'),
    'заметки',
    'содержимое файла не изменилось',
  );

  const aborted = auditEntries(harness, 'deletion.aborted');
  assert.equal(aborted.length, 1, 'в журнале действий есть событие об откате');
  assert.equal(aborted[0].details.outcome, 'aborted');
  assert.equal(aborted[0].details.errorCode, 'FILE_ALREADY_MISSING');
  assert.equal(typeof aborted[0].details.manifestDigest, 'string');
  assert.equal(aborted[0].details.rollbackBlockedPaths, undefined);
});

test('TC-13-13: несовпадение checksum возвращает файлы на исходные места', async (t) => {
  const { harness, scene, sceneRoot } = await sceneWithInterference(t, {
    blockOriginalPath: false,
    removeFromQuarantine: false,
    corruptInQuarantine: true,
  });

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 500, response.body);
  assert.equal(parseError(response).code, 'DESTINATION_CHECKSUM_MISMATCH');

  // Ни один файл не исчезает: оба вернулись на исходные места.
  assert.ok(existsSync(join(sceneRoot, 'notes.txt')), 'файл с заметками возвращён');
  assert.ok(
    existsSync(join(sceneRoot, 'renders', 'frame-1.png')),
    'файл с кадром возвращён, хотя его содержимое изменилось',
  );
  assert.equal(
    selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1'),
    undefined,
    'операция удалена: откат вернул все файлы',
  );

  const aborted = auditEntries(harness, 'deletion.aborted');
  assert.equal(aborted.length, 1, 'в журнале действий есть событие об откате');
  assert.equal(aborted[0].details.errorCode, 'DESTINATION_CHECKSUM_MISMATCH');
});

test('очистка карантина операции после неполного отката удаляет оставшееся содержимое', async (t) => {
  const { harness, scene } = await sceneWithInterference(t, {
    blockOriginalPath: true,
    removeFromQuarantine: true,
    corruptInQuarantine: false,
  });

  const deletion = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(deletion.statusCode, 409, deletion.body);

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  assert.ok(operation, 'операция осталась в журнале');

  const purge = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${operation.id}/purge`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(purge.statusCode, 200, purge.body);
  assert.equal(purge.json().outcome, 'completed');

  const quarantineNotes = join(
    harness.config.storageRoot,
    ...`${operation.quarantine_root_path}/notes.txt`.split('/'),
  );
  assert.ok(!existsSync(quarantineNotes), 'содержимое карантина удалено явной командой');
  assert.equal(
    selectRow(harness, 'SELECT * FROM deletion_operations WHERE id = ?', operation.id),
    undefined,
    'операция удалена из журнала после явной очистки',
  );
});
