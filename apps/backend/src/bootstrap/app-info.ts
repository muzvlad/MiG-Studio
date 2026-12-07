/**
 * Чтение версии backend.
 *
 * Версия берётся из `apps/backend/package.json` при старте. Путь выводится из
 * расположения модуля, поэтому одинаков в `src` и в собранном `dist`.
 * Абсолютный путь наружу не выдаётся: в version-ответе остаётся только
 * значение версии.
 */
import { readFileSync } from 'node:fs';

interface PackageManifest {
  readonly version?: unknown;
}

export function readApplicationVersion(): string {
  const manifestUrl = new URL('../../package.json', import.meta.url);
  const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8')) as PackageManifest;

  if (typeof manifest.version !== 'string' || manifest.version.trim() === '') {
    throw new Error('package.json backend не содержит версии приложения');
  }

  return manifest.version;
}
