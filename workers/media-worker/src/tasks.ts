/**
 * Задачи встроенного worker'а.
 *
 * `render_scene` (Stage 12) выполняет настоящую сборку кадра: worker создаёт
 * MP4 1920×1080 через FFmpeg из изображений композиции и аудиодорожек реплик.
 * На этапе 5 Foundation тот же тип был manifest-only адаптером — теперь он
 * заменён реальным рендером, а диагностическая задача осталась прежней.
 *
 * Worker пишет только в temp-каталог своей попытки: финальный путь результата
 * вычисляет backend (ADR-043, ADR-047).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { WorkerMessage, WorkerRun } from '@mig-studio/contracts';
import {
  episodeAssemblySnapshotSchema,
  imageGenerationSnapshotSchema,
  sceneRenderSnapshotSchema,
  videoGenerationSnapshotSchema,
} from '@mig-studio/contracts';
import { hashFile } from '@mig-studio/media-core';

import { AssemblyFailure, assembleEpisode } from './assemble-episode.js';
import { GenerationFailure, generateImage } from './generate-image.js';
import { RenderFailure, renderScene } from './render-scene.js';
import { VideoGenerationFailure, generateVideo } from './generate-video.js';

/** Контекст выполнения задачи. */
export interface TaskContext {
  readonly run: WorkerRun;
  /** Абсолютный путь temp-каталога попытки. */
  readonly attemptTempPath: string;
  /** Корень storage: материалы сцены читаются только из него. */
  readonly storageRoot: string;
  /** Отправка сообщения backend'у. */
  readonly send: (message: WorkerMessage) => void;
  /** Признак того, что задача отменена. */
  readonly isCancelled: () => boolean;
}

/** Ошибка задачи с машинным кодом из реестра. */
export class TaskFailure extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'TaskFailure';
    this.code = code;
  }
}

/**
 * Выполняет задачу по её типу.
 *
 * Тип без собственного исполнителя — ошибка с кодом
 * `RENDER_ADAPTER_UNAVAILABLE`: worker не делает вид, что умеет то, чего
 * не умеет.
 */
export async function executeTask(context: TaskContext): Promise<void> {
  switch (context.run.jobType) {
    case 'diagnostic.demo':
      await runDiagnosticDemo(context);
      return;
    case 'diagnostic.publish':
      await runDiagnosticPublish(context);
      return;
    case 'render_scene':
      await runRenderScene(context);
      return;
    case 'assemble_episode':
      await runAssembleEpisode(context);
      return;
    case 'generate_image':
      await runGenerateImage(context);
      return;
    case 'generate_video':
      await runGenerateVideo(context);
      return;
    default:
      throw new TaskFailure(
        'RENDER_ADAPTER_UNAVAILABLE',
        `Тип задачи не поддерживается встроенным исполнителем: ${context.run.jobType}`,
      );
  }
}

/**
 * Инфраструктурная задача среза.
 *
 * Задача не генерирует медиа: она проверяет инфраструктуру публикации. Worker
 * записывает в temp-каталог попытки детерминированный отчёт: перечень созданных
 * файлов, их размеры, SHA-256 каждого файла и контрольную сумму payload
 * (`docs/IMPLEMENTATION_PLAN.md` §8.3). Финальный путь результата вычисляет
 * backend (ADR-043, ADR-047).
 */
async function runDiagnosticPublish(context: TaskContext): Promise<void> {
  const { run, send } = context;

  send({
    type: 'started',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    startedAt: new Date().toISOString(),
  });

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 20,
    stage: 'prepare',
  });

  if (context.isCancelled()) {
    sendCancelled(context, 'Задача отменена до подготовки отчёта');
    return;
  }

  const label = readPayloadString(run.payload, 'label') ?? 'Проверка инфраструктуры публикации';
  const subjectId = readPayloadString(run.payload, 'subjectId');
  const payloadChecksum = createHash('sha256').update(canonicalJson(run.payload), 'utf8').digest('hex');

  const artifactName = 'publish-payload.json';
  const artifactContent = `${JSON.stringify(
    {
      jobId: run.jobId,
      attempt: run.attempt,
      attemptId: run.attemptId,
      fencingToken: run.fencingToken,
      label,
      subjectId: subjectId ?? null,
      payload: run.payload,
    },
    null,
    2,
  )}\n`;

  const artifactPath = join(context.attemptTempPath, artifactName);
  writeFileSync(artifactPath, artifactContent, 'utf8');
  const artifactSha256 = await hashFile(artifactPath);
  const artifactSize = Buffer.byteLength(artifactContent, 'utf8');

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 70,
    stage: 'report',
  });

  const reportName = 'infrastructure-report.json';
  const reportContent = `${JSON.stringify(
    {
      version: 1,
      jobId: run.jobId,
      attempt: run.attempt,
      attemptId: run.attemptId,
      fencingToken: run.fencingToken,
      label,
      subjectId: subjectId ?? null,
      payloadChecksum,
      files: [
        {
          path: artifactName,
          size: artifactSize,
          sha256: artifactSha256,
        },
      ],
    },
    null,
    2,
  )}\n`;

  const reportPath = join(context.attemptTempPath, reportName);
  writeFileSync(reportPath, reportContent, 'utf8');
  const reportSha256 = await hashFile(reportPath);
  const reportSize = Buffer.byteLength(reportContent, 'utf8');

  send({
    type: 'log',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    level: 'info',
    message: 'Отчёт о проверке инфраструктуры подготовлен',
  });

  send({
    type: 'completed',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    output: [
      { path: artifactName, sha256: artifactSha256, size: artifactSize },
      { path: reportName, sha256: reportSha256, size: reportSize },
    ],
  });
}

/** Сериализует значение в каноническом виде: ключи объектов отсортированы. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/** Возвращает копию значения с отсортированными ключами объектов. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortKeys(item));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }

  const source = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) {
    sorted[key] = sortKeys(source[key]);
  }
  return sorted;
}

/**
 * Демонстрационная задача.
 *
 * Задача не генерирует медиа: она пишет несколько сообщений в журнал задачи и
 * завершается (§10.3). Небольшой служебный файл нужен для единообразия
 * протокола: `completed` всегда содержит ссылку на результат.
 */
async function runDiagnosticDemo(context: TaskContext): Promise<void> {
  const { run, send } = context;

  send({
    type: 'started',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    startedAt: new Date().toISOString(),
  });

  send({
    type: 'log',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    level: 'info',
    message: 'Демонстрационная задача начата',
  });

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 50,
    stage: 'demo',
  });

  if (context.isCancelled()) {
    sendCancelled(context, 'Задача отменена до завершения');
    return;
  }

  const message = readPayloadString(run.payload, 'message');
  const fileName = 'diagnostic-demo.json';
  const absolutePath = join(context.attemptTempPath, fileName);
  const content = `${JSON.stringify(
    {
      jobId: run.jobId,
      attempt: run.attempt,
      attemptId: run.attemptId,
      fencingToken: run.fencingToken,
      message: message ?? 'Демонстрационная задача выполнена',
      generatedAt: new Date().toISOString(),
    },
    null,
    2,
  )}\n`;

  writeFileSync(absolutePath, content, 'utf8');
  const sha256 = await hashFile(absolutePath);
  const size = Buffer.byteLength(content, 'utf8');

  send({
    type: 'log',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    level: 'info',
    message: 'Демонстрационная задача завершена',
  });

  send({
    type: 'completed',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    output: [{ path: fileName, sha256, size }],
  });
}

/**
 * Сборка кадра сцены.
 *
 * Worker получает снимок композиции, собирает кадр через FFmpeg и отдаёт
 * готовый MP4. Проверку композиции адаптированного профиля выполняет backend
 * до публикации (ADR-044): worker не имеет права объявлять адаптацию успешной.
 */
async function runRenderScene(context: TaskContext): Promise<void> {
  const { run, send } = context;

  send({
    type: 'started',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    startedAt: new Date().toISOString(),
  });

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 15,
    stage: 'prepare',
  });

  if (context.isCancelled()) {
    sendCancelled(context, 'Задача отменена до сборки кадра');
    return;
  }

  const parsed = sceneRenderSnapshotSchema.safeParse(run.payload);
  if (!parsed.success) {
    throw new TaskFailure(
      'RENDER_SCENE_FAILED',
      'Снимок композиции сцены неполон: задача должна быть поставлена через сцену.',
    );
  }

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 35,
    stage: 'compose',
  });

  let rendered: { readonly fileName: string; readonly absolutePath: string };
  try {
    rendered = await renderScene({
      snapshot: parsed.data,
      attemptTempPath: context.attemptTempPath,
      storageRoot: context.storageRoot,
      isCancelled: context.isCancelled,
    });
  } catch (error: unknown) {
    if (error instanceof RenderFailure) {
      throw new TaskFailure(error.code, error.message);
    }
    throw error;
  }

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 90,
    stage: 'encode',
  });

  const sha256 = await hashFile(rendered.absolutePath);
  const size = statSync(rendered.absolutePath).size;

  send({
    type: 'log',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    level: 'info',
    message: `Кадр сцены собран: ${rendered.fileName}`,
  });

  send({
    type: 'completed',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    output: [{ path: rendered.fileName, sha256, size }],
  });
}

/**
 * Сборка эпизода из готовых кадров.
 *
 * Worker получает снимок сборки, соединяет отрендеренные сцены по таймлайну
 * и отдаёт готовые файлы: master, вертикальный выход и превью. Проверку
 * композиции адаптированного профиля выполняет backend до постановки
 * (ADR-044): worker не имеет права объявлять адаптацию успешной.
 */
async function runAssembleEpisode(context: TaskContext): Promise<void> {
  const { run, send } = context;

  send({
    type: 'started',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    startedAt: new Date().toISOString(),
  });

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 15,
    stage: 'prepare',
  });

  if (context.isCancelled()) {
    sendCancelled(context, 'Задача отменена до сборки эпизода');
    return;
  }

  const parsed = episodeAssemblySnapshotSchema.safeParse(run.payload);
  if (!parsed.success) {
    throw new TaskFailure(
      'ASSEMBLY_FAILED',
      'Снимок сборки эпизода неполон: задача должна быть поставлена через эпизод.',
    );
  }

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 35,
    stage: 'assemble',
  });

  let assembled: Awaited<ReturnType<typeof assembleEpisode>>;
  try {
    assembled = await assembleEpisode({
      snapshot: parsed.data,
      attemptTempPath: context.attemptTempPath,
      storageRoot: context.storageRoot,
      isCancelled: context.isCancelled,
    });
  } catch (error: unknown) {
    if (error instanceof AssemblyFailure) {
      throw new TaskFailure(error.code, error.message);
    }
    throw error;
  }

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 90,
    stage: 'encode',
  });

  const output: { path: string; sha256: string; size: number }[] = [];
  for (const file of assembled.files) {
    output.push({
      path: file.fileName,
      sha256: await hashFile(file.absolutePath),
      size: statSync(file.absolutePath).size,
    });
  }

  send({
    type: 'log',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    level: 'info',
    message: `Эпизод собран: ${output.length} файла`,
  });

  send({
    type: 'completed',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    output,
  });
}

/**
 * Генерация изображения на локальном сервере ComfyUI.
 *
 * Worker получает снимок генерации, ставит встроенный workflow `txt2img` на
 * локальный сервер, дожидается результата, скачивает PNG и проверяет его
 * сигнатуру и размеры. Финальный путь результата вычисляет backend
 * (ADR-043, ADR-047), а регистрацию материала в каталоге выполняет backend
 * после публикации (ADR-065).
 */
async function runGenerateImage(context: TaskContext): Promise<void> {
  const { run, send } = context;

  send({
    type: 'started',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    startedAt: new Date().toISOString(),
  });

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 15,
    stage: 'prepare',
  });

  if (context.isCancelled()) {
    sendCancelled(context, 'Задача отменена до постановки промпта');
    return;
  }

  const parsed = imageGenerationSnapshotSchema.safeParse(run.payload);
  if (!parsed.success) {
    throw new TaskFailure(
      'GENERATION_FAILED',
      'Снимок генерации неполон: задача должна быть поставлена через раздел генерации.',
    );
  }

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 35,
    stage: 'generate',
  });

  let generated: Awaited<ReturnType<typeof generateImage>>;
  try {
    generated = await generateImage({
      snapshot: parsed.data,
      attemptTempPath: context.attemptTempPath,
      send,
      isCancelled: context.isCancelled,
    });
  } catch (error: unknown) {
    if (error instanceof GenerationFailure) {
      if (error.code === 'CANCELLED') {
        sendCancelled(context, error.message);
        return;
      }
      throw new TaskFailure(error.code, error.message);
    }
    throw error;
  }

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 90,
    stage: 'download',
  });

  if (!generated.memoryReleased) {
    send({
      type: 'log',
      protocolVersion: run.protocolVersion,
      jobId: run.jobId,
      attempt: run.attempt,
      attemptId: run.attemptId,
      fencingToken: run.fencingToken,
      level: 'warn',
      message: 'Не удалось освободить память локального сервера генерации',
    });
  }

  send({
    type: 'log',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    level: 'info',
    message: `Изображение сгенерировано: ${generated.fileName}`,
  });

  send({
    type: 'completed',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    output: [
      {
        path: generated.fileName,
        sha256: await hashFile(generated.absolutePath),
        size: statSync(generated.absolutePath).size,
      },
    ],
  });
}

/**
 * Генерация видео на локальном сервере ComfyUI.
 *
 * Worker получает снимок генерации видео, загружает ключевой кадр в локальный
 * сервер, ставит workflow Wan 2.2 TI2V-5B, дожидается результата, скачивает
 * MP4 и проверяет его содержимое. Финальный путь результата вычисляет backend
 * (ADR-043, ADR-047), а регистрацию материала в каталоге выполняет backend
 * после публикации (SPEC-012).
 */
async function runGenerateVideo(context: TaskContext): Promise<void> {
  const { run, send } = context;

  send({
    type: 'started',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    startedAt: new Date().toISOString(),
  });

  send({
    type: 'progress',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    progress: 10,
    stage: 'prepare',
  });

  if (context.isCancelled()) {
    sendCancelled(context, 'Задача отменена до постановки промпта');
    return;
  }

  const parsed = videoGenerationSnapshotSchema.safeParse(run.payload);
  if (!parsed.success) {
    throw new TaskFailure(
      'VIDEO_FAILED',
      'Снимок генерации видео неполон: задача должна быть поставлена через раздел видео.',
    );
  }

  let generated: Awaited<ReturnType<typeof generateVideo>>;
  try {
    generated = await generateVideo({
      snapshot: parsed.data,
      attemptTempPath: context.attemptTempPath,
      storageRoot: context.storageRoot,
      send,
      onProgress: (progress, stage) => {
        send({
          type: 'progress',
          protocolVersion: run.protocolVersion,
          jobId: run.jobId,
          attempt: run.attempt,
          attemptId: run.attemptId,
          fencingToken: run.fencingToken,
          progress,
          stage,
        });
      },
      isCancelled: context.isCancelled,
    });
  } catch (error: unknown) {
    if (error instanceof VideoGenerationFailure) {
      if (error.code === 'CANCELLED') {
        sendCancelled(context, error.message);
        return;
      }
      throw new TaskFailure(error.code, error.message);
    }
    throw error;
  }

  if (!generated.memoryReleased) {
    send({
      type: 'log',
      protocolVersion: run.protocolVersion,
      jobId: run.jobId,
      attempt: run.attempt,
      attemptId: run.attemptId,
      fencingToken: run.fencingToken,
      level: 'warn',
      message: 'Не удалось освободить память локального видеодвижка',
    });
  }

  send({
    type: 'log',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    level: 'info',
    message: `Видео сгенерировано: ${generated.fileName}`,
  });

  send({
    type: 'completed',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    output: [
      {
        path: generated.fileName,
        sha256: await hashFile(generated.absolutePath),
        size: statSync(generated.absolutePath).size,
      },
    ],
  });
}

/** Отправляет подтверждение отмены. */
function sendCancelled(context: TaskContext, reason: string): void {
  const { run, send } = context;
  send({
    type: 'cancelled',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    reason,
  });
}

/** Создаёт каталог попытки, если он ещё не создан. */
export function ensureAttemptDirectory(path: string): void {
  mkdirSync(path, { recursive: true });
}

/** Читает строковое поле полезной нагрузки. */
function readPayloadString(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' && value !== '' ? value : null;
}
