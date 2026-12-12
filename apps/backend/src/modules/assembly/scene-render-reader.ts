/**
 * Чтение готовых рендеров сцен для монтажа.
 *
 * Рендер сцены — производный артефакт задачи `render_scene`: файл лежит в
 * `storage/renders/<job-id>/`, а состав снимка зафиксирован в `jobs.input_json`.
 * Поэтому монтаж читает результат задачи, а не Asset Manager: регистрировать
 * производный файл вторым каталогом означало бы два места хранения одного и
 * того же файла.
 *
 * Профиль выдачи в снимке рендера не хранится, поэтому роль определяется по
 * растру: у проекта две роли, `master` (16:9) и `adapted` (9:16), и кадр,
 * снятый в другой роли, в монтаж не годится.
 */
import { resolveStoragePath } from '@mig-studio/media-core';
import type { TransactionClient } from '@mig-studio/database';

import type { JobRepository } from '../jobs/job-repository.js';
import type { SceneRenderReader, SceneRenderResult } from './assembly-service.js';

/** Тип задачи рендера сцены. */
const RENDER_SCENE_JOB_TYPE = 'render_scene';

/** Создаёт читателя готовых рендеров сцен. */
export function createSceneRenderReader(
  jobs: JobRepository,
  storageRoot: string,
): SceneRenderReader {
  return {
    listRenders(executor: TransactionClient, sceneId: string): SceneRenderResult[] {
      const renders: SceneRenderResult[] = [];
      for (const job of jobs.listCompletedByScene(
        executor,
        sceneId,
        RENDER_SCENE_JOB_TYPE,
      )) {
        const render = readRender(job.inputJson, job.outputJson, job.id, storageRoot);
        if (render !== null) {
          renders.push(render);
        }
      }
      return renders;
    },
  };
}

/** Читает параметры рендера из снимка задачи и результата. */
function readRender(
  inputJson: string,
  outputJson: string | null,
  jobId: string,
  storageRoot: string,
): SceneRenderResult | null {
  const input = parseJsonObject(inputJson);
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

  const relativePath = findRenderedVideoPath(outputJson);
  if (relativePath === null) {
    return null;
  }

  return {
    jobId,
    sourcePath: resolveStoragePath(storageRoot, relativePath),
    durationMs: Math.round(durationMs),
    width: Math.round(width),
    height: Math.round(height),
  };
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
