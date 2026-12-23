/**
 * Локальный сервер генерации изображений ComfyUI (ADR-065).
 *
 * Модуль описывает, как студия находит и проверяет ComfyUI на той же машине:
 * адрес сервера, каталог установки, версию и список локальных чекпойнтов.
 *
 * Правило одно и оно проверяется в коде, а не в договорённости: адрес сервера
 * обязан быть loopback. Облачный endpoint студия не принимает даже с явным
 * разрешением пользователя — это техническая гарантия «ни одного облачного
 * запроса».
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { NonLoopbackEndpointError, normalizeLoopbackEndpoint } from './image-generation.js';

/** Переменная окружения с адресом локального сервера ComfyUI. */
export const COMFYUI_ENDPOINT_ENV = 'MIG_COMFYUI_ENDPOINT';

/** Переменная окружения с каталогом установки ComfyUI. */
export const COMFYUI_ROOT_ENV = 'MIG_COMFYUI_ROOT';

/** Адрес локального сервера по умолчанию. */
export const DEFAULT_COMFYUI_ENDPOINT = 'http://127.0.0.1:8188';

/** Ключ настройки `tool_paths` с адресом локального сервера ComfyUI. */
export const COMFYUI_ENDPOINT_SETTING_KEY = 'comfyui_endpoint';

/** Ключ настройки `tool_paths` с каталогом установки ComfyUI. */
export const COMFYUI_ROOT_SETTING_KEY = 'comfyui_root';

/** Каталог чекпойнтов внутри установки ComfyUI. */
export const COMFYUI_CHECKPOINTS_DIRECTORY = ['models', 'checkpoints'];

/** Таймаут проверки локального сервера, миллисекунды. */
export const COMFYUI_PROBE_TIMEOUT_MS = 1_500;

/**
 * Приводит адрес сервера к канонической форме loopback.
 *
 * Отказ выбрасывается наружу: неверный адрес — это ошибка настройки, а не
 * повод молча подставить адрес по умолчанию.
 */
export function resolveComfyUiEndpoint(raw: string): string {
  return normalizeLoopbackEndpoint(raw);
}

/**
 * Приводит каталог установки ComfyUI к абсолютному пути.
 *
 * `null` — каталог не задан: студия работает, но не может проверить наличие
 * чекпойнта на диске.
 */
export function resolveComfyUiRoot(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const value = raw.trim();
  if (value === '') {
    return null;
  }
  return resolve(value);
}

/**
 * Возвращает путь к файлу чекпойнта внутри установки ComfyUI.
 *
 * Имя файла проверяется на отсутствие пути: чекпойнт не может указать за
 * пределы каталога модели.
 */
export function resolveCheckpointPath(
  root: string | null,
  modelFileName: string,
): string | null {
  if (root === null) {
    return null;
  }
  if (
    modelFileName === '' ||
    modelFileName.includes('/') ||
    modelFileName.includes('\\') ||
    modelFileName.includes('..')
  ) {
    return null;
  }
  return join(root, ...COMFYUI_CHECKPOINTS_DIRECTORY, modelFileName);
}

/**
 * Перечисляет локальные чекпойнты ComfyUI.
 *
 * Пустой список означает «каталог не задан или чекпойнтов нет»: студия не
 * различает эти случаи, но статус сервера показывает, задан ли каталог.
 */
export function listComfyUiCheckpoints(root: string | null): string[] {
  if (root === null) {
    return [];
  }
  const directory = join(root, ...COMFYUI_CHECKPOINTS_DIRECTORY);
  if (!existsSync(directory)) {
    return [];
  }
  try {
    return readdirSync(directory)
      .filter((entry) => /\.(safetensors|ckpt|pt|pth|bin)$/iu.test(entry))
      .sort((left, right) => left.localeCompare(right));
  } catch {
    return [];
  }
}

/**
 * Читает версию ComfyUI из файла `comfyui_version.py`.
 *
 * `null` — файл не найден или не содержит версию: студия показывает «версия
 * неизвестна», а не выдумывает номер.
 */
export function readComfyUiVersion(root: string | null): string | null {
  if (root === null) {
    return null;
  }
  const versionFile = join(root, 'comfyui_version.py');
  if (!existsSync(versionFile)) {
    return null;
  }
  try {
    const text = readFileSync(versionFile, 'utf8');
    const match = text.match(/__version__\s*=\s*["']([^"']+)["']/u);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Результат проверки локального сервера генерации. */
export interface ComfyUiProbeResult {
  /** Отвечает ли сервер. */
  readonly available: boolean;
  /** Причина недоступности: `not_reachable`, `timeout`, `http_error`. */
  readonly reason: string | null;
  /** HTTP-статус ответа сервера, если он был. */
  readonly httpStatus: number | null;
}

/**
 * Проверяет, отвечает ли локальный сервер генерации.
 *
 * Запрос идёт на `GET /system_stats`: это единственный маршрут ComfyUI,
 * который не запускает генерацию и не меняет состояние сервера.
 */
export async function probeComfyUi(
  endpoint: string,
  timeoutMs: number = COMFYUI_PROBE_TIMEOUT_MS,
): Promise<ComfyUiProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${endpoint}/system_stats`, { signal: controller.signal });
    if (!response.ok) {
      return { available: false, reason: 'http_error', httpStatus: response.status };
    }
    return { available: true, reason: null, httpStatus: response.status };
  } catch (error: unknown) {
    const name = error instanceof Error ? error.name : 'Error';
    if (name === 'AbortError') {
      return { available: false, reason: 'timeout', httpStatus: null };
    }
    return { available: false, reason: 'not_reachable', httpStatus: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Читает описание узлов локального сервера (`GET /object_info`).
 *
 * Ответ — словарь «класс узла → описание входов». Он нужен, чтобы проверить
 * совместимость workflow до постановки задачи: отсутствующий узел означает,
 * что установленная версия ComfyUI не умеет этот workflow, и пользователь
 * должен узнать об этом до ожидания результата.
 *
 * `null` — сервер не ответил или ответил нечитаемым объектом: совместимость
 * при этом неизвестна, а не «поддерживается».
 */
export async function readComfyUiObjectInfo(
  endpoint: string,
  timeoutMs: number = COMFYUI_PROBE_TIMEOUT_MS,
): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${endpoint}/object_info`, { signal: controller.signal });
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as unknown;
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      return null;
    }
    return payload as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Проверяет адрес и возвращает его либо отказ.
 *
 * Отдельная функция нужна вызывающему коду, который хочет отличить «адрес
 * неверный» от «сервер не отвечает»: это разные причины для пользователя.
 */
export function assertLoopbackEndpoint(raw: string): string {
  try {
    return resolveComfyUiEndpoint(raw);
  } catch (error: unknown) {
    if (error instanceof NonLoopbackEndpointError) {
      throw error;
    }
    throw new NonLoopbackEndpointError('адрес локального сервера не разобран');
  }
}
