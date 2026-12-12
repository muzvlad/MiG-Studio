/**
 * Контроль качества производства (Stage 18).
 *
 * Preflight — производная проверка: она ничего не сохраняет, а всегда
 * отражает текущее состояние эпизода. Отдельная сущность «результат QC»
 * создала бы второй источник правды, который сам устаревает.
 *
 * Коды находок не являются кодами отказов API: находка описывает состояние и
 * не прерывает запрос. Поэтому они живут здесь, а не в реестре доменных
 * отказов (`errors.ts`).
 */
import { z } from 'zod';

import { PREFLIGHT_FINDING_CODES, PREFLIGHT_SEVERITIES } from '@mig-studio/shared';

/**
 * Находка контроля качества.
 *
 * `sceneId` — сцена, к которой относится находка; `null` — находка
 * эпизода. `subject` — объект внутри сцены (слой, реплика, дорожка).
 */
export const preflightFindingSchema = z.object({
  code: z.enum(PREFLIGHT_FINDING_CODES),
  severity: z.enum(PREFLIGHT_SEVERITIES),
  sceneId: z.string().min(1).nullable(),
  subject: z.string().min(1).nullable(),
  message: z.string().min(1),
});
export type PreflightFinding = z.infer<typeof preflightFindingSchema>;

/**
 * Состояние сцены по контролю качества.
 *
 * `current` — есть завершённый рендер, отпечаток которого совпадает с
 * текущим состоянием сцены. `staleJobId` — задача устаревшего рендера: она
 * показывает, что кадр когда-то рисовали, но состав кадра с тех пор изменился.
 */
export const preflightSceneSchema = z.object({
  sceneId: z.string().min(1),
  number: z.number().int().positive(),
  title: z.string(),
  /** Актуальный рендер существует. */
  current: z.boolean(),
  /** Задача устаревшего рендера; `null` — устаревшего рендера нет. */
  staleJobId: z.string().min(1).nullable(),
});
export type PreflightScene = z.infer<typeof preflightSceneSchema>;

/**
 * Ответ на `GET /episodes/:episodeId/preflight`.
 *
 * `passed` — блокирующих ошибок нет. `readyToAssemble` — ошибок нет и у всех
 * сцен есть актуальные рендеры: только такой эпизод можно собрать.
 */
export const episodePreflightResponseSchema = z.object({
  episodeId: z.string().min(1),
  projectId: z.string().min(1),
  checkedAt: z.string().min(1),
  /** Блокирующих ошибок нет. */
  passed: z.boolean(),
  /** Эпизод готов к сборке: нет ошибок и все сцены отрисованы. */
  readyToAssemble: z.boolean(),
  errorCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  findings: z.array(preflightFindingSchema).max(500),
  scenes: z.array(preflightSceneSchema).max(500),
});
export type EpisodePreflightResponse = z.infer<typeof episodePreflightResponseSchema>;

/**
 * Состояние кадра сцены.
 *
 * `fingerprint` — отпечаток текущего состояния кадра; `null` — кадр собрать
 * нельзя, и находки объясняют почему.
 */
export const sceneRenderStateSchema = z.object({
  sceneId: z.string().min(1),
  fingerprint: z.string().min(64).max(64).nullable(),
  findings: z.array(preflightFindingSchema).max(200),
});
export type SceneRenderState = z.infer<typeof sceneRenderStateSchema>;
