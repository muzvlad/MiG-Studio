/**
 * Генерация видео на локальном сервере ComfyUI (SPEC-012, Wan 2.2 TI2V-5B).
 *
 * Worker выполняет тяжёлую работу: собирает версионированный workflow Wan,
 * загружает ключевой кадр в локальный сервер, ставит workflow в очередь,
 * дожидается результата, скачивает MP4 и проверяет его содержимое.
 *
 * Пять правил, которые проверяются здесь, а не в договорённости:
 *
 * 1. адрес сервера обязан быть loopback — worker не доверяет даже backend'у;
 * 2. ключевой кадр загружается в каталог `input` локального сервера, а имя
 *    файла берётся из ответа сервера: при конфликте ComfyUI дописывает
 *    суффикс, и выдуманное имя привело бы к отказу workflow;
 * 3. результат обязан быть MP4 заказанного разрешения и длительности;
 * 4. отмена прерывает конкретную попытку через `POST /interrupt`;
 * 5. worker пишет только в temp-каталог своей попытки — финальный путь
 *    результата вычисляет backend (ADR-043, ADR-047).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { VideoGenerationSnapshot, WorkerMessage } from '@mig-studio/contracts';
import {
  InvalidVideoError,
  NonLoopbackEndpointError,
  assertMp4Container,
  assertVideoStreamMatches,
  buildWanVideoWorkflow,
  findFfprobe,
  parseFfprobeReport,
  resolveComfyUiEndpoint,
} from '@mig-studio/media-core';

/** Ошибка генерации видео с машинным кодом. */
export class VideoGenerationFailure extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'VideoGenerationFailure';
    this.code = code;
  }
}

/** Параметры генерации видео. */
export interface GenerateVideoOptions {
  readonly snapshot: VideoGenerationSnapshot;
  /** Абсолютный путь temp-каталога попытки. */
  readonly attemptTempPath: string;
  /** Корень storage: ключевой кадр читается только из него. */
  readonly storageRoot: string;
  /** Отправка сообщения backend'у. */
  readonly send: (message: WorkerMessage) => void;
  /** Сообщение о ходе работы: процент и стадия. */
  readonly onProgress?: (progress: number, stage: string) => void;
  /** Признак того, что задача отменена. */
  readonly isCancelled: () => boolean;
  /** Подменяемый HTTP-клиент: используется в тестах. */
  readonly fetchImpl?: typeof fetch;
  /** Интервал опроса истории, миллисекунды. */
  readonly pollIntervalMs?: number;
}

/** Результат генерации видео. */
export interface GeneratedVideo {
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

/** Ответ загрузки изображения. */
interface UploadResponse {
  readonly name?: string;
  readonly subfolder?: string;
  readonly type?: string;
}

/** Описание файла в истории задач ComfyUI. */
interface HistoryFile {
  readonly filename?: string;
  readonly subfolder?: string;
  readonly type?: string;
}

/** Запись журнала выполнения ComfyUI: `[имя события, данные]`. */
type HistoryMessage = readonly unknown[];

/** Статус выполнения промпта, который ComfyUI пишет в историю. */
interface HistoryStatus {
  readonly status_str?: string;
  readonly completed?: boolean;
  readonly messages?: readonly HistoryMessage[];
}

/** Событие истории задач ComfyUI. */
interface HistoryEntry {
  readonly outputs?: Record<string, { readonly images?: readonly HistoryFile[] }>;
  readonly status?: HistoryStatus;
}

/**
 * Генерирует видео локальным сервером ComfyUI.
 *
 * Порядок работы: проверка адреса → загрузка ключевого кадра → сборка
 * workflow → постановка → ожидание → скачивание → проверка MP4 → освобождение
 * VRAM.
 */
export async function generateVideo(options: GenerateVideoOptions): Promise<GeneratedVideo> {
  const { snapshot } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const pollIntervalMs = options.pollIntervalMs ?? 2_000;

  let endpoint: string;
  try {
    endpoint = resolveComfyUiEndpoint(snapshot.endpoint);
  } catch (error: unknown) {
    if (error instanceof NonLoopbackEndpointError) {
      throw new VideoGenerationFailure('VIDEO_ENDPOINT_NOT_LOCAL', error.message);
    }
    throw new VideoGenerationFailure('VIDEO_FAILED', 'Адрес локального видеодвижка не разобран');
  }

  try {
    if (options.isCancelled()) {
      throw new VideoGenerationFailure('CANCELLED', 'Задача отменена до постановки промпта');
    }

    const keyframeFileName =
      snapshot.keyframe === null
        ? null
        : await uploadKeyframe(fetchImpl, endpoint, options);

    options.onProgress?.(30, 'queue');

    const workflow = buildWanVideoWorkflow({
      diffusionModelFileName: snapshot.diffusionModelFileName,
      textEncoderFileName: snapshot.textEncoderFileName,
      vaeFileName: snapshot.vaeFileName,
      prompt: snapshot.prompt,
      negativePrompt: snapshot.negativePrompt,
      width: snapshot.width,
      height: snapshot.height,
      length: snapshot.length,
      fps: snapshot.fps,
      steps: snapshot.steps,
      cfg: snapshot.cfg,
      seed: snapshot.seed,
      keyframeFileName,
      filenamePrefix: snapshot.filePrefix,
    });

    const promptId = await submitPrompt(fetchImpl, endpoint, workflow);

    if (options.isCancelled()) {
      await interruptPrompt(fetchImpl, endpoint, promptId);
      throw new VideoGenerationFailure('CANCELLED', 'Задача отменена во время генерации');
    }

    options.onProgress?.(45, 'sample');

    const video = await awaitResult(fetchImpl, endpoint, promptId, options, pollIntervalMs);

    options.onProgress?.(80, 'download');

    const bytes = await downloadVideo(fetchImpl, endpoint, video);

    const fileName = `${snapshot.filePrefix}.mp4`;
    const absolutePath = join(options.attemptTempPath, fileName);
    mkdirSync(options.attemptTempPath, { recursive: true });
    writeFileSync(absolutePath, bytes);

    assertVideoIsValid(absolutePath, bytes, snapshot);

    options.onProgress?.(90, 'verify');

    const memoryReleased = await freeMemory(fetchImpl, endpoint);

    return { fileName, absolutePath, bytes: bytes.byteLength, memoryReleased };
  } catch (error: unknown) {
    // Отказ не должен оставлять VRAM занятой: повторная попытка и следующая
    // тяжёлая задача начнутся с чистой памяти.
    await freeMemory(fetchImpl, endpoint);
    throw error;
  }
}

/**
 * Загружает ключевой кадр в каталог `input` локального сервера.
 *
 * Возвращает имя файла, которым сервер его сохранил: при конфликте имён
 * ComfyUI дописывает суффикс, и подставленное имя привело бы к отказу
 * workflow.
 */
async function uploadKeyframe(
  fetchImpl: typeof fetch,
  endpoint: string,
  options: GenerateVideoOptions,
): Promise<string> {
  const keyframe = options.snapshot.keyframe;
  if (keyframe === null) {
    throw new VideoGenerationFailure('VIDEO_FAILED', 'Ключевой кадр не задан в снимке задачи');
  }
  const absolutePath = join(options.storageRoot, ...keyframe.storedPath.split('/'));
  let content: Buffer;
  try {
    content = readFileSync(absolutePath);
  } catch {
    throw new VideoGenerationFailure(
      'VIDEO_KEYFRAME_MISSING',
      'Файл ключевого кадра не найден в каталоге студии.',
    );
  }

  options.onProgress?.(20, 'upload');

  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(content)]), keyframe.fileName);
  form.append('type', 'input');
  form.append('overwrite', 'true');

  let response: Response;
  try {
    response = await fetchImpl(`${endpoint}/upload/image`, { method: 'POST', body: form });
  } catch {
    throw new VideoGenerationFailure(
      'VIDEO_ENDPOINT_UNAVAILABLE',
      'Локальный видеодвижок не отвечает.',
    );
  }

  if (!response.ok) {
    throw new VideoGenerationFailure(
      'VIDEO_FAILED',
      `Локальный видеодвижок не принял ключевой кадр: HTTP ${response.status}`,
    );
  }

  const payload = (await readJson(response)) as UploadResponse;
  const name = payload.name;
  if (typeof name !== 'string' || name === '') {
    throw new VideoGenerationFailure(
      'VIDEO_FAILED',
      'Локальный видеодвижок не вернул имя сохранённого ключевого кадра.',
    );
  }
  const subfolder = payload.subfolder;
  return typeof subfolder === 'string' && subfolder !== '' ? `${subfolder}/${name}` : name;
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
    throw new VideoGenerationFailure(
      'VIDEO_ENDPOINT_UNAVAILABLE',
      'Локальный видеодвижок не отвечает.',
    );
  }

  const payload = await readJson(response);
  if (!response.ok) {
    throw new VideoGenerationFailure(
      'VIDEO_FAILED',
      `Локальный видеодвижок отклонил запрос: ${describeNodeErrors(payload)}`,
    );
  }

  const parsed = payload as PromptResponse;
  const promptId = parsed.prompt_id;
  if (typeof promptId !== 'string' || promptId === '') {
    throw new VideoGenerationFailure(
      'VIDEO_FAILED',
      `Локальный видеодвижок не вернул идентификатор задачи: ${describeNodeErrors(payload)}`,
    );
  }
  if (parsed.node_errors !== undefined && Object.keys(parsed.node_errors).length > 0) {
    throw new VideoGenerationFailure(
      'VIDEO_FAILED',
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
  options: GenerateVideoOptions,
  pollIntervalMs: number,
): Promise<HistoryFile> {
  const deadline = Date.now() + options.snapshot.timeoutMs;

  while (Date.now() < deadline) {
    if (options.isCancelled()) {
      await interruptPrompt(fetchImpl, endpoint, promptId);
      throw new VideoGenerationFailure('CANCELLED', 'Задача отменена во время генерации');
    }

    let response: Response;
    try {
      response = await fetchImpl(`${endpoint}/history/${encodeURIComponent(promptId)}`);
    } catch {
      throw new VideoGenerationFailure(
        'VIDEO_ENDPOINT_UNAVAILABLE',
        'Локальный видеодвижок перестал отвечать.',
      );
    }

    if (response.ok) {
      const history = (await readJson(response)) as Record<string, HistoryEntry>;
      const entry = history[promptId];
      const file = findFirstVideo(entry);
      if (file !== null) {
        return file;
      }

      // Промпт уже завершён с ошибкой или без видеофайла: ждать результата
      // больше нечего, иначе отказ станет виден только через час.
      const failure = describeHistoryFailure(entry);
      if (failure !== null) {
        throw new VideoGenerationFailure('VIDEO_FAILED', failure);
      }
    }

    await delay(pollIntervalMs);
  }

  await interruptPrompt(fetchImpl, endpoint, promptId);
  throw new VideoGenerationFailure(
    'VIDEO_FAILED',
    'Локальный видеодвижок не вернул результат за отведённое время.',
  );
}

/** Скачивает видео через `/view`. */
async function downloadVideo(
  fetchImpl: typeof fetch,
  endpoint: string,
  video: HistoryFile,
): Promise<Uint8Array> {
  const params = new URLSearchParams({
    filename: video.filename ?? '',
    subfolder: video.subfolder ?? '',
    type: video.type ?? 'output',
  });

  let response: Response;
  try {
    response = await fetchImpl(`${endpoint}/view?${params.toString()}`);
  } catch {
    throw new VideoGenerationFailure(
      'VIDEO_ENDPOINT_UNAVAILABLE',
      'Локальный видеодвижок не отдал результат.',
    );
  }

  if (!response.ok) {
    throw new VideoGenerationFailure(
      'VIDEO_FAILED',
      `Локальный видеодвижок не отдал результат: HTTP ${response.status}`,
    );
  }

  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Проверяет готовый файл: это MP4 заказанного разрешения и длительности.
 *
 * Проверка содержимого обязательна: файл с верным расширением, но не являющийся
 * MP4, — это отказ, а не «видео неизвестного формата».
 */
function assertVideoIsValid(
  absolutePath: string,
  bytes: Uint8Array,
  snapshot: VideoGenerationSnapshot,
): void {
  try {
    assertMp4Container(bytes);
  } catch (error: unknown) {
    if (error instanceof InvalidVideoError) {
      throw new VideoGenerationFailure(
        'VIDEO_FAILED',
        `Результат генерации отклонён: ${error.message}`,
      );
    }
    throw error;
  }

  if (statSync(absolutePath).size === 0) {
    throw new VideoGenerationFailure('VIDEO_FAILED', 'Результат генерации пуст.');
  }

  const ffprobe = findFfprobe();
  if (ffprobe === null) {
    throw new VideoGenerationFailure(
      'VIDEO_FAILED',
      'ffprobe недоступен: содержимое результата нельзя подтвердить.',
    );
  }

  const report = runFfprobe(ffprobe.path, absolutePath);
  const probe = parseFfprobeReport(report);
  if (probe === null) {
    throw new VideoGenerationFailure(
      'VIDEO_FAILED',
      'ffprobe не нашёл в результате видеопоток.',
    );
  }

  try {
    assertVideoStreamMatches(probe, {
      width: snapshot.width,
      height: snapshot.height,
      durationSeconds: snapshot.length / snapshot.fps,
    });
  } catch (error: unknown) {
    if (error instanceof InvalidVideoError) {
      throw new VideoGenerationFailure(
        'VIDEO_FAILED',
        `Результат генерации отклонён: ${error.message}`,
      );
    }
    throw error;
  }
}

/** Запускает ffprobe и разбирает его JSON-отчёт. */
function runFfprobe(command: string, path: string): unknown {
  const result = spawnSync(
    command,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
    {
      encoding: 'utf8',
      windowsHide: true,
      shell: false,
      timeout: 60_000,
    },
  );

  if (result.status !== 0) {
    throw new VideoGenerationFailure(
      'VIDEO_FAILED',
      'ffprobe не смог проверить собранный файл.',
    );
  }

  try {
    return JSON.parse(result.stdout) as unknown;
  } catch {
    throw new VideoGenerationFailure('VIDEO_FAILED', 'ffprobe вернул нечитаемый отчёт.');
  }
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

/** Находит первый видеофайл в записи истории. */
function findFirstVideo(entry: HistoryEntry | undefined): HistoryFile | null {
  if (entry === undefined || entry.outputs === undefined) {
    return null;
  }
  for (const output of Object.values(entry.outputs)) {
    const images = output.images;
    if (images === undefined) {
      continue;
    }
    for (const image of images) {
      if (
        typeof image.filename === 'string' &&
        image.filename !== '' &&
        image.filename.toLowerCase().endsWith('.mp4')
      ) {
        return image;
      }
    }
  }
  return null;
}

/**
 * Описывает причину, по которой промпт не дал результата.
 *
 * ComfyUI пишет в историю статус выполнения: `error` с сообщением об ошибке
 * узла или `success` без видеофайла. Оба случая — отказ, а не повод ждать
 * дальше.
 *
 * @returns причина отказа или `null`, если промпт ещё выполняется.
 */
function describeHistoryFailure(entry: HistoryEntry | undefined): string | null {
  const status = entry?.status;
  if (status === undefined) {
    return null;
  }

  const messages = status.messages ?? [];
  for (const message of messages) {
    const parsed = readHistoryMessage(message);
    if (parsed === null) {
      continue;
    }
    if (parsed.event === 'execution_error') {
      return describeExecutionError(parsed.data);
    }
    if (parsed.event === 'execution_interrupted') {
      return 'Локальный видеодвижок прервал выполнение промпта.';
    }
  }

  if (status.status_str === 'error') {
    return 'Локальный видеодвижок сообщил об ошибке выполнения промпта.';
  }
  if (status.status_str === 'success' && status.completed === true) {
    return 'Локальный видеодвижок завершил промпт, но видеофайл не создан.';
  }
  return null;
}

/** Разбирает запись журнала выполнения ComfyUI. */
function readHistoryMessage(
  message: HistoryMessage,
): { readonly event: string; readonly data: Record<string, unknown> } | null {
  if (!Array.isArray(message) || typeof message[0] !== 'string') {
    return null;
  }
  const data = message[1];
  return {
    event: message[0],
    data:
      typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {},
  };
}

/** Собирает понятное описание ошибки узла ComfyUI. */
function describeExecutionError(data: Record<string, unknown>): string {
  const nodeType = typeof data['node_type'] === 'string' ? data['node_type'] : null;
  const nodeId = typeof data['node_id'] === 'string' ? data['node_id'] : null;
  const exceptionType =
    typeof data['exception_type'] === 'string' ? data['exception_type'] : null;
  const exceptionMessage =
    typeof data['exception_message'] === 'string' ? data['exception_message'] : null;

  const node = nodeType === null ? 'узел' : `узел ${nodeType}`;
  const place = nodeId === null ? '' : ` (${nodeId})`;
  const reason = shorten(exceptionMessage ?? exceptionType ?? 'причина неизвестна');
  return `Локальный видеодвижок: ошибка ${node}${place}: ${reason}`;
}

/** Оставляет первую строку сообщения и ограничивает его длину. */
function shorten(message: string): string {
  const firstLine = message.split('\n', 1)[0]?.trim() ?? '';
  const limit = 240;
  return firstLine.length <= limit ? firstLine : `${firstLine.slice(0, limit)}…`;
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
