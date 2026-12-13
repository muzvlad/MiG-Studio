/**
 * Генерация изображения на локальном сервере ComfyUI (Stage 19, ADR-065).
 *
 * Worker выполняет тяжёлую работу: собирает встроенный workflow `txt2img`,
 * ставит его в очередь локального сервера, дожидается результата, скачивает
 * PNG и проверяет его сигнатуру и размеры.
 *
 * Три правила, которые проверяются здесь, а не в договорённости:
 *
 * 1. адрес сервера обязан быть loopback — worker не доверяет даже backend'у;
 * 2. результат обязан быть PNG заказанного размера — «картинка другого
 *    разрешения» результатом не считается;
 * 3. worker пишет только в temp-каталог своей попытки — финальный путь
 *    результата вычисляет backend (ADR-043, ADR-047).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ImageGenerationSnapshot, WorkerMessage } from '@mig-studio/contracts';
import {
  InvalidPngError,
  NonLoopbackEndpointError,
  assertPngDimensions,
  buildTextToImageWorkflow,
  resolveComfyUiEndpoint,
} from '@mig-studio/media-core';

/** Ошибка генерации с машинным кодом. */
export class GenerationFailure extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'GenerationFailure';
    this.code = code;
  }
}

/** Параметры генерации изображения. */
export interface GenerateImageOptions {
  readonly snapshot: ImageGenerationSnapshot;
  /** Абсолютный путь temp-каталога попытки. */
  readonly attemptTempPath: string;
  /** Отправка сообщения backend'у. */
  readonly send: (message: WorkerMessage) => void;
  /** Признак того, что задача отменена. */
  readonly isCancelled: () => boolean;
  /** Подменяемый HTTP-клиент: используется в тестах. */
  readonly fetchImpl?: typeof fetch;
  /** Интервал опроса истории, миллисекунды. */
  readonly pollIntervalMs?: number;
}

/** Результат генерации. */
export interface GeneratedImage {
  readonly fileName: string;
  readonly absolutePath: string;
  readonly bytes: number;
  /** `false` — память локального сервера не удалось освободить. */
  readonly memoryReleased: boolean;
}

/** Ответ постановки промпта. */
interface PromptResponse {
  readonly prompt_id?: string;
  readonly node_errors?: Record<string, unknown>;
  readonly error?: Record<string, unknown>;
}

/** Описание изображения в истории задач ComfyUI. */
interface HistoryImage {
  readonly filename?: string;
  readonly subfolder?: string;
  readonly type?: string;
}

/** Событие истории задач ComfyUI. */
interface HistoryEntry {
  readonly outputs?: Record<string, { readonly images?: readonly HistoryImage[] }>;
}

/**
 * Генерирует изображение локальным сервером ComfyUI.
 *
 * Порядок работы: проверка адреса → сборка workflow → постановка → ожидание →
 * скачивание → проверка PNG → освобождение VRAM.
 */
export async function generateImage(options: GenerateImageOptions): Promise<GeneratedImage> {
  const { snapshot } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const pollIntervalMs = options.pollIntervalMs ?? 500;

  let endpoint: string;
  try {
    endpoint = resolveComfyUiEndpoint(snapshot.endpoint);
  } catch (error: unknown) {
    if (error instanceof NonLoopbackEndpointError) {
      throw new GenerationFailure('GENERATION_ENDPOINT_NOT_LOCAL', error.message);
    }
    throw new GenerationFailure('GENERATION_FAILED', 'Адрес локального сервера не разобран');
  }

  if (options.isCancelled()) {
    throw new GenerationFailure('CANCELLED', 'Задача отменена до постановки промпта');
  }

  const workflow = buildTextToImageWorkflow({
    checkpointFileName: snapshot.modelFileName,
    prompt: snapshot.prompt,
    negativePrompt: snapshot.negativePrompt,
    width: snapshot.width,
    height: snapshot.height,
    steps: snapshot.steps,
    cfg: snapshot.cfg,
    seed: snapshot.seed,
    samplerName: snapshot.samplerName,
    scheduler: snapshot.scheduler,
  });

  const promptId = await submitPrompt(fetchImpl, endpoint, workflow);

  if (options.isCancelled()) {
    await interruptPrompt(fetchImpl, endpoint, promptId);
    throw new GenerationFailure('CANCELLED', 'Задача отменена во время генерации');
  }

  const image = await awaitResult(fetchImpl, endpoint, promptId, options, pollIntervalMs);

  const bytes = await downloadImage(fetchImpl, endpoint, image);

  try {
    assertPngDimensions(bytes, { width: snapshot.width, height: snapshot.height });
  } catch (error: unknown) {
    if (error instanceof InvalidPngError) {
      throw new GenerationFailure('GENERATION_FAILED', `Результат генерации отклонён: ${error.message}`);
    }
    throw error;
  }

  const fileName = `${snapshot.filePrefix}.png`;
  const absolutePath = join(options.attemptTempPath, fileName);
  mkdirSync(options.attemptTempPath, { recursive: true });
  writeFileSync(absolutePath, bytes);

  const memoryReleased = await freeMemory(fetchImpl, endpoint);

  return { fileName, absolutePath, bytes: bytes.byteLength, memoryReleased };
}

/** Ставит workflow в очередь локального сервера. */
async function submitPrompt(
  fetchImpl: typeof fetch,
  endpoint: string,
  workflow: Record<string, unknown>,
): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(`${endpoint}/prompt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: workflow }),
    });
  } catch {
    throw new GenerationFailure(
      'GENERATION_ENDPOINT_UNAVAILABLE',
      'Локальный сервер генерации не отвечает.',
    );
  }

  const payload = await readJson(response);
  if (!response.ok) {
    throw new GenerationFailure(
      'GENERATION_FAILED',
      `Локальный сервер генерации отклонил запрос: ${describeNodeErrors(payload)}`,
    );
  }

  const parsed = payload as PromptResponse;
  const promptId = parsed.prompt_id;
  if (typeof promptId !== 'string' || promptId === '') {
    throw new GenerationFailure(
      'GENERATION_FAILED',
      `Локальный сервер генерации не вернул идентификатор задачи: ${describeNodeErrors(payload)}`,
    );
  }
  if (parsed.node_errors !== undefined && Object.keys(parsed.node_errors).length > 0) {
    throw new GenerationFailure(
      'GENERATION_FAILED',
      `Workflow отклонён сервером: ${describeNodeErrors(payload)}`,
    );
  }
  return promptId;
}

/** Дожидается появления результата в истории задач. */
async function awaitResult(
  fetchImpl: typeof fetch,
  endpoint: string,
  promptId: string,
  options: GenerateImageOptions,
  pollIntervalMs: number,
): Promise<HistoryImage> {
  const deadline = Date.now() + options.snapshot.timeoutMs;

  while (Date.now() < deadline) {
    if (options.isCancelled()) {
      await interruptPrompt(fetchImpl, endpoint, promptId);
      throw new GenerationFailure('CANCELLED', 'Задача отменена во время генерации');
    }

    let response: Response;
    try {
      response = await fetchImpl(`${endpoint}/history/${encodeURIComponent(promptId)}`);
    } catch {
      throw new GenerationFailure(
        'GENERATION_ENDPOINT_UNAVAILABLE',
        'Локальный сервер генерации перестал отвечать.',
      );
    }

    if (response.ok) {
      const history = (await readJson(response)) as Record<string, HistoryEntry>;
      const entry = history[promptId];
      const image = findFirstImage(entry);
      if (image !== null) {
        return image;
      }
    }

    await delay(pollIntervalMs);
  }

  await interruptPrompt(fetchImpl, endpoint, promptId);
  throw new GenerationFailure(
    'GENERATION_FAILED',
    'Локальный сервер генерации не вернул результат за отведённое время.',
  );
}

/** Скачивает изображение через `/view`. */
async function downloadImage(
  fetchImpl: typeof fetch,
  endpoint: string,
  image: HistoryImage,
): Promise<Uint8Array> {
  const params = new URLSearchParams({
    filename: image.filename ?? '',
    subfolder: image.subfolder ?? '',
    type: image.type ?? 'output',
  });

  let response: Response;
  try {
    response = await fetchImpl(`${endpoint}/view?${params.toString()}`);
  } catch {
    throw new GenerationFailure(
      'GENERATION_ENDPOINT_UNAVAILABLE',
      'Локальный сервер генерации не отдал результат.',
    );
  }

  if (!response.ok) {
    throw new GenerationFailure(
      'GENERATION_FAILED',
      `Локальный сервер генерации не отдал результат: HTTP ${response.status}`,
    );
  }

  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

/** Освобождает VRAM: сбой не отменяет готовый результат. */
async function freeMemory(fetchImpl: typeof fetch, endpoint: string): Promise<boolean> {
  try {
    const response = await fetchImpl(`${endpoint}/free`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Прерывает выполнение промпта на локальном сервере. */
async function interruptPrompt(
  fetchImpl: typeof fetch,
  endpoint: string,
  promptId: string,
): Promise<void> {
  try {
    await fetchImpl(`${endpoint}/interrupt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt_id: promptId }),
    });
  } catch {
    // Прерывание — дополнительное действие: его сбой не меняет исход задачи.
  }
}

/** Находит первое изображение в записи истории. */
function findFirstImage(entry: HistoryEntry | undefined): HistoryImage | null {
  if (entry === undefined || entry.outputs === undefined) {
    return null;
  }
  for (const output of Object.values(entry.outputs)) {
    const images = output.images;
    if (images === undefined) {
      continue;
    }
    for (const image of images) {
      if (typeof image.filename === 'string' && image.filename !== '') {
        return image;
      }
    }
  }
  return null;
}

/** Читает JSON-ответ сервера. */
async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return {};
  }
}

/** Описывает ошибки узлов workflow одной строкой. */
function describeNodeErrors(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) {
    return 'причина неизвестна';
  }
  const values = payload as Record<string, unknown>;
  const nodeErrors = values['node_errors'];
  if (typeof nodeErrors === 'object' && nodeErrors !== null && !Array.isArray(nodeErrors)) {
    const names = Object.keys(nodeErrors);
    if (names.length > 0) {
      return `узлы: ${names.join(', ')}`;
    }
  }
  const error = values['error'];
  if (typeof error === 'object' && error !== null && !Array.isArray(error)) {
    const message = (error as Record<string, unknown>)['message'];
    if (typeof message === 'string' && message !== '') {
      return message;
    }
  }
  return 'причина неизвестна';
}

/** Пауза. */
function delay(ms: number): Promise<void> {
  return new Promise((resolvePromise) => {
    const timer = setTimeout(resolvePromise, ms);
    timer.unref?.();
  });
}
