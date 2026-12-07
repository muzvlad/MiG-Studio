/**
 * Разрешение storage root для корневых рабочих скриптов.
 *
 * Пакет `@mig-studio/database` намеренно не читает `process.env`: он получает
 * путь явной конфигурацией. Скрипты репозитория — единственное место, где
 * переменная окружения `MIG_STORAGE_ROOT` (`ARCHITECTURE.md` §6.4) превращается
 * в конфигурацию пакета.
 *
 * Модуль не зависит от внешних пакетов: используется только Node.js API.
 */
import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Корень репозитория. */
export const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** Каталог storage по умолчанию — внутри репозитория, в режиме разработки. */
export const DEFAULT_STORAGE_ROOT = join(repoRoot, 'storage');

/**
 * Разрешает storage root.
 *
 * Значение `MIG_STORAGE_ROOT` задаётся пользователем и может быть относительным:
 * относительный путь разрешается от текущего рабочего каталога, как это делает
 * shell для пользовательских путей.
 */
export function resolveStorageRoot(env = process.env) {
  const configured = env['MIG_STORAGE_ROOT'];
  if (configured === undefined || configured.trim() === '') {
    return resolve(DEFAULT_STORAGE_ROOT);
  }
  const trimmed = configured.trim();
  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(process.cwd(), trimmed);
}

/**
 * Проверяет, что собранный пакет `@mig-studio/database` доступен для импорта.
 *
 * Рабочие скрипты работают с собранным пакетом: исходники TypeScript не
 * исполняются Node.js напрямую, поэтому отсутствие `dist` — понятная ошибка
 * с указанием команды сборки.
 */
export function assertDatabasePackageBuilt() {
  const entryPoint = join(repoRoot, 'packages', 'database', 'dist', 'index.js');
  if (!existsSync(entryPoint)) {
    throw new Error(
      `пакет @mig-studio/database не собран: отсутствует ${entryPoint}. ` +
        'Выполните `npm run build --workspace @mig-studio/database`.',
    );
  }
}
