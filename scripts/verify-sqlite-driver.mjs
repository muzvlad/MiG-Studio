/**
 * Проверка SQLite-драйвера better-sqlite3 под текущим Node.js (ADR-023).
 *
 * Проверяется драйвер, а не приложение: загрузка нативного аддона, работа на
 * реальном файле SQLite, WAL, внешние ключи, CRUD, транзакция (COMMIT и
 * ROLLBACK), целостность, закрытие, повторное открытие и сохранность данных.
 *
 * Модуль разрешается из workspace-пакета `packages/database`, поэтому проверка
 * работает независимо от того, поднят ли драйвер в root `node_modules`.
 *
 * Запуск: `npm run check:sqlite`.
 */
import { existsSync, statSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Корень репозитория выводится из расположения скрипта, чтобы проверка не
// зависела от текущего рабочего каталога запуска.
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const require = createRequire(join(repoRoot, 'packages', 'database', 'package.json'));
const Database = require('better-sqlite3');

const results = [];

function check(name, ok, detail) {
  results.push({ name, ok });
  process.stdout.write(`[${ok ? 'PASS' : 'FAIL'}] ${name} :: ${detail}\n`);
}

// Состояние нативного аддона: пакет поставляет готовый бинарник для платформы,
// node-gyp при этом выполняется npm при установке, но аддон не компилирует.
const packageRoot = join(repoRoot, 'node_modules', 'better-sqlite3');
const prebuiltBinary = join(packageRoot, 'prebuilds', 'win32-x64.node');
const builtBinary = join(packageRoot, 'build', 'Release', 'better_sqlite3.node');

check(
  'нативный аддон доступен в node_modules',
  existsSync(prebuiltBinary),
  existsSync(prebuiltBinary)
    ? `prebuilds/win32-x64.node, ${statSync(prebuiltBinary).size} байт`
    : 'prebuild отсутствует',
);
check(
  'node-gyp отработал на этапе install',
  existsSync(join(packageRoot, 'build', 'Release')),
  existsSync(join(packageRoot, 'build', 'Release'))
    ? 'build/Release создан; аддон не компилируется, пакет содержит prebuild'
    : 'build/Release отсутствует',
);
check(
  'используется packaged prebuild, а не собранный бинарник',
  !existsSync(builtBinary),
  existsSync(builtBinary)
    ? 'build/Release/better_sqlite3.node'
    : 'build/Release/better_sqlite3.node отсутствует (ожидаемо)',
);
check('модуль загружается', typeof Database === 'function', `тип: ${typeof Database}`);

const dbPath = join(tmpdir(), `mig-studio-sqlite-check-${process.pid}.sqlite`);
rmSync(dbPath, { force: true });
rmSync(`${dbPath}-wal`, { force: true });
rmSync(`${dbPath}-shm`, { force: true });

const db = new Database(dbPath);
check('открыт реальный файл базы', existsSync(dbPath), dbPath);

const journalMode = db.pragma('journal_mode = WAL', { simple: true });
check('режим журнала WAL', journalMode === 'wal', `journal_mode = ${journalMode}`);

db.pragma('foreign_keys = ON');
const foreignKeys = db.pragma('foreign_keys', { simple: true });
check('foreign_keys включены', foreignKeys === 1, `foreign_keys = ${foreignKeys}`);

db.exec('CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL, qty INTEGER NOT NULL)');
const insert = db.prepare('INSERT INTO items (name, qty) VALUES (?, ?)');
insert.run('beresh', 3);
insert.run('gera', 5);
const all = db.prepare('SELECT id, name, qty FROM items ORDER BY id').all();
check(
  'CRUD: вставка и чтение',
  all.length === 2 && all[0].name === 'beresh' && all[1].qty === 5,
  `строк: ${all.length}, данные: ${JSON.stringify(all)}`,
);

const updated = db.prepare('UPDATE items SET qty = ? WHERE name = ?').run(7, 'beresh');
check('CRUD: обновление', updated.changes === 1, `changes = ${updated.changes}`);

const deleted = db.prepare('DELETE FROM items WHERE name = ?').run('gera');
check('CRUD: удаление', deleted.changes === 1, `changes = ${deleted.changes}`);

db.exec('BEGIN');
insert.run('rollback-row', 1);
db.exec('ROLLBACK');
const afterRollback = db.prepare('SELECT COUNT(*) AS n FROM items').get();
check(
  'транзакция: ROLLBACK отменяет изменения',
  afterRollback.n === 1,
  `строк после ROLLBACK: ${afterRollback.n}`,
);

const commit = db.transaction(() => {
  insert.run('committed-row', 2);
  return db.prepare('SELECT COUNT(*) AS n FROM items').get().n;
});
const countInside = commit();
check(
  'транзакция: COMMIT фиксирует изменения',
  countInside === 2,
  `строк внутри транзакции: ${countInside}`,
);

const integrity = db.pragma('integrity_check', { simple: true });
check('integrity_check', integrity === 'ok', `integrity_check = ${integrity}`);

db.exec('CREATE TABLE child (id INTEGER PRIMARY KEY, item_id INTEGER REFERENCES items(id))');
let foreignKeyRejected = false;
try {
  db.prepare('INSERT INTO child (item_id) VALUES (?)').run(999);
} catch {
  foreignKeyRejected = true;
}
check('внешний ключ отклоняет сироту', foreignKeyRejected, 'FK enforcement работает');

db.close();
check('база закрыта', true, 'db.close() выполнен');

const reopened = new Database(dbPath);
const persisted = reopened.prepare('SELECT name, qty FROM items ORDER BY id').all();
check(
  'данные сохранены после повторного открытия',
  persisted.length === 2 && persisted[0].qty === 7 && persisted[1].name === 'committed-row',
  `после повторного открытия: ${JSON.stringify(persisted)}`,
);

const sqliteVersion = reopened.prepare('SELECT sqlite_version() AS v').get().v;
check('версия SQLite', typeof sqliteVersion === 'string', `sqlite_version = ${sqliteVersion}`);

reopened.close();
rmSync(dbPath, { force: true });
rmSync(`${dbPath}-wal`, { force: true });
rmSync(`${dbPath}-shm`, { force: true });

const failed = results.filter((item) => !item.ok);
process.stdout.write(`\nпроверок: ${results.length}, провалено: ${failed.length}\n`);
process.exitCode = failed.length === 0 ? 0 : 1;
