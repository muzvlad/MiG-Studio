/**
 * Раздача собранного frontend backend'ом.
 *
 * В production-сборке студия работает как один сервер: backend отдаёт и API, и
 * собранный SPA (`docs/IMPLEMENTATION_PLAN.md` §8.6 п. 2). Раздача файлов не
 * требует новой зависимости и не выходит за пределы каталога сборки.
 *
 * Правила раздачи:
 * - путь разбирается как URL, а не как файловый путь: `..`, абсолютные пути и
 *   обход каталога приводят к отказу, а не к чтению файла вне сборки;
 * - неизвестный путь без расширения отдаёт `index.html` (маршрутизация на
 *   клиенте), неизвестный файл с расширением — `404 NOT_FOUND`;
 * - пути под `/api/` обслуживаются только API: подмена индексом скрыла бы
 *   отсутствующий endpoint.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import type { FastifyReply } from 'fastify';

import type { BackendApp } from '../backend-app.js';
import { ApiError } from './error-mapper.js';
import { assertNoFollow } from '@mig-studio/media-core';
import { sendFileWithRange } from './file-response.js';

/** Типы содержимого собранного frontend. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

/** Типы содержимого опубликованных результатов задач. */
const RENDER_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/**
 * Регистрирует раздачу собранного frontend.
 *
 * Если каталог сборки отсутствует или не содержит `index.html`, маршрут не
 * регистрируется: backend остаётся API-сервером и не отвечает `200` на
 * неизвестные пути.
 */
export function registerStaticAssets(app: BackendApp, distDir: string | undefined): void {
  if (distDir === undefined || distDir === '') {
    return;
  }

  const root = resolve(distDir);
  const indexPath = join(root, 'index.html');
  if (!existsSync(indexPath)) {
    return;
  }

  app.get('/*', async (request, reply) => {
    const pathname = readPathname(request.url);

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      throw new ApiError('NOT_FOUND');
    }

    const candidate = resolveWithinRoot(root, pathname);
    if (candidate !== null && isFile(candidate)) {
      assertNoFollow(candidate);
      return sendFile(reply, candidate, pathname);
    }

    if (extname(pathname) !== '') {
      throw new ApiError('NOT_FOUND');
    }

    assertNoFollow(indexPath);
    return sendFile(reply, indexPath, '/index.html');
  });
}

/**
 * Регистрирует раздачу опубликованных результатов задач.
 *
 * Результат публикуется backend'ом в `renders/<job-id>/<file>`; интерфейс
 * показывает ссылку на него вместо абсолютного пути (§8.4). Файлы отдаются
 * только на чтение и только из каталога результатов: обход каталога и выход за
 * его пределы приводят к отказу.
 *
 * Маршрут регистрируется всегда: каталог `renders/` появляется после первого
 * опубликованного результата, и студия не должна требовать перезапуска.
 */
export function registerRenderAssets(app: BackendApp, storageRoot: string): void {
  const root = resolve(storageRoot, 'renders');

  app.get('/renders/*', async (request, reply) => {
    const pathname = readPathname(request.url);
    const relative = pathname.replace(/^\/renders\/?/, '');
    const target = resolveWithinRoot(root, relative);
    if (target === null || !isFile(target)) {
      throw new ApiError('NOT_FOUND');
    }

    assertNoFollow(target);

    const contentType =
      RENDER_CONTENT_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream';
    return sendFileWithRange(request, reply, target, {
      contentType,
      cacheControl: 'no-cache',
    });
  });
}

/** Отбрасывает query-строку и декодирует путь. */
function readPathname(url: string): string {
  const raw = url.split('?')[0] ?? '/';
  try {
    return decodeURIComponent(raw);
  } catch {
    return '/';
  }
}

/**
 * Разрешает путь внутри каталога сборки.
 *
 * Возвращает `null`, если путь ведёт за пределы каталога: обход через `..` или
 * абсолютный путь не должен читать файлы операционной системы.
 */
function resolveWithinRoot(root: string, pathname: string): string | null {
  if (pathname.includes('\0')) {
    return null;
  }

  const relative = pathname.replace(/^\/+/, '');
  const resolved = resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + sep)) {
    return null;
  }
  return resolved;
}

/** Проверяет, что путь указывает на обычный файл. */
function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Отправляет файл с типом содержимого и правилом кэширования. */
function sendFile(reply: FastifyReply, path: string, pathname: string): FastifyReply {
  const contentType = CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
  reply.type(contentType);
  reply.header(
    'cache-control',
    pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  );
  return reply.send(createReadStream(path));
}
