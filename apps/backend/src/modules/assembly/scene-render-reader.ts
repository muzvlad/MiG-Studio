/**
 * Чтение готовых рендеров сцен для монтажа.
 *
 * Рендер сцены — производный артефакт задачи `render_scene`: файл лежит в
 * `storage/renders/<job-id>/`, а состав снимка зафиксирован в `jobs.input_json`.
 * Поэтому монтаж читает результат задачи, а не Asset Manager: регистрировать
 * производный файл вторым каталогом означало бы два места хранения одного и
 * того же файла.
 *
 * Кандидат рендера несёт **отпечаток снимка** — SHA-256 от канонического JSON
 * снимка. Отпечаток — признак актуальности: монтаж берёт только тот кадр,
 * отпечаток которого совпадает с текущим состоянием сцены (ADR-064).
 *
 * Профиль выдачи в снимке рендера не хранится, поэтому роль определяется по
 * растру: у проекта две роли, `master` (16:9) и `adapted` (9:16), и кадр,
 * снятый в другой роли, в монтаж не годится.
 */
import { existsSync } from 'node:fs';

import { sceneRenderSnapshotSchema } from '@mig-studio/contracts';
import type { TransactionClient } from '@mig-studio/database';
import { resolveStoragePath } from '@mig-studio/media-core';

import type { JobRepository } from '../jobs/job-repository.js';
import { computeSceneRenderFingerprint } from '../production/render-fingerprint.js';
import type { SceneRenderCandidate, SceneRenderReader } from './assembly-service.js';

/** Тип задачи рендера сцены. */
const RENDER_SCENE_JOB_TYPE = 'render_scene';

/** Создаёт читателя готовых рендеров сцен. */
export function createSceneRenderReader(
  jobs: JobRepository,
  storageRoot: string,
): SceneRenderReader {
  const read = (job: {
    readonly id: string;
    readonly inputJson: string;
    readonly outputJson: string | null;
  }): SceneRenderCandidate | null => readRender(job, storageRoot);

  return {
    listRenders(executor: TransactionClient, sceneId: string): SceneRenderCandidate[] {
      const renders: SceneRenderCandidate[] = [];
      for (const job of jobs.listCompletedByScene(
        executor,
        sceneId,
        RENDER_SCENE_JOB_TYPE,
      )) {
        const render = read(job);
        if (render !== null) {
          renders.push(render);
        }
      }
      return renders;
    },

    listRendersByScene(
      executor: TransactionClient,
      sceneIds: readonly string[],
    ): Map<string, SceneRenderCandidate[]> {
      const byScene = new Map<string, SceneRenderCandidate[]>();
      for (const sceneId of sceneIds) {
        byScene.set(sceneId, []);
      }
      for (const job of jobs.listCompletedBySceneIds(
        executor,
        sceneIds,
        RENDER_SCENE_JOB_TYPE,
      )) {
        const sceneId = job.sceneId;
        if (sceneId === null) {
          continue;
        }
        const render = read(job);
        if (render === null) {
          continue;
        }
        const bucket = byScene.get(sceneId);
        if (bucket === undefined) {
          byScene.set(sceneId, [render]);
          continue;
        }
        bucket.push(render);
      }
      return byScene;
    },
  };
}

/** Читает параметры рендера из снимка задачи и результата. */
function readRender(
  job: { readonly id: string; readonly inputJson: string; readonly outputJson: string | null },
  storageRoot: string,
): SceneRenderCandidate | null {
  const input = parseJsonObject(job.inputJson);
  const width = input['width'];
  const height = input['height'];
  const durationMs = input['durationMs'];
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    typeof durationMs !== 'number' ||
    durationMs <= 0
  ) {
    return null;
  }

  const relativePath = findRenderedVideoPath(job.outputJson);
  if (relativePath === null) {
    return null;
  }

  const sourcePath = resolveStoragePath(storageRoot, relativePath);

  return {
    jobId: job.id,
    sourcePath,
    durationMs: Math.round(durationMs),
    width: Math.round(width),
    height: Math.round(height),
    fingerprint: readFingerprint(job.inputJson),
    fileExists: existsSync(sourcePath),
  };
}

/**
 * Вычисляет отпечаток снимка задачи.
 *
 * Снимок разбирается той же схемой, что и при постановке рендера: разбор
 * приводит документ к канонической форме, поэтому отпечаток совпадает с
 * отпечатком текущего состояния сцены. Неразобранный снимок отпечатка не
 * имеет: неизвестно, какому состоянию сцены он соответствует.
 */
function readFingerprint(inputJson: string): string | null {
  const parsed = sceneRenderSnapshotSchema.safeParse(parseJsonObject(inputJson));
  if (!parsed.success) {
    return null;
  }
  return computeSceneRenderFingerprint(parsed.data);
}

/** Ищет путь опубликованного видеофайла в результате задачи. */
function findRenderedVideoPath(outputJson: string | null): string | null {
  if (outputJson === null) {
    return null;
  }
  const output = parseJsonObject(outputJson);
  const files = output['files'];
  if (!Array.isArray(files)) {
    return null;
  }
  for (const file of files) {
    if (!isRecord(file)) {
      continue;
    }
    const path = file['path'];
    if (typeof path === 'string' && path.toLowerCase().endsWith('.mp4')) {
      return path;
    }
  }
  return null;
}

/** Разбирает JSON-объект из строки колонки. */
function parseJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Проверяет, что значение — объект. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
