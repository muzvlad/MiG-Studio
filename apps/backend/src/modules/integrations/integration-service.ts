/**
 * Сервис Integration Registry (Stage 9).
 *
 * Проверки выполняются только по явному запросу (refresh) / вызову API,
 * не при старте приложения. Абсолютные пути не возвращаются в API.
 *
 * Проверка инструмента не блокирует event loop: она выполняется асинхронно,
 * инструменты проверяются параллельно, а общий дедлайн ограничивает худший
 * случай. Чтение реестра (`list`) не пишет в БД: строки реестра создаются
 * один раз при сборке composition root, а не при каждом чтении.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { IntegrationListResponse, IntegrationStatusResponse } from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';
import { findFfmpeg, findPiper } from '@mig-studio/media-core';
import {
  COMFYUI_ENDPOINT_ENV,
  COMFYUI_ENDPOINT_SETTING_KEY,
  COMFYUI_ROOT_ENV,
  COMFYUI_ROOT_SETTING_KEY,
  DEFAULT_COMFYUI_ENDPOINT,
  readComfyUiVersion,
  resolveComfyUiEndpoint,
  resolveComfyUiRoot,
} from '@mig-studio/media-core';
import type { IntegrationKind, IntegrationStatus } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { createProcessRunner, type ProcessRunner } from '../../infrastructure/process-runner.js';
import { DomainError } from '../domain-error.js';
import type { AppSettingsRepository } from '../settings/app-settings-repository.js';
import type { IntegrationRecord, IntegrationRepository } from './integration-repository.js';

interface IntegrationDefinition {
  readonly key: string;
  readonly displayName: string;
  readonly kind: IntegrationKind;
}

const DEFAULT_INTEGRATIONS: readonly IntegrationDefinition[] = [
  { key: 'ffmpeg', displayName: 'FFmpeg', kind: 'media' },
  { key: 'comfyui', displayName: 'ComfyUI', kind: 'ai' },
  { key: 'opentoonz', displayName: 'OpenToonz', kind: 'animation' },
  { key: 'piper', displayName: 'Piper TTS', kind: 'tts' },
  { key: 'remotion', displayName: 'Remotion', kind: 'render' },
];

/** Таймаут проверки одного инструмента, миллисекунды. */
const PROBE_TIMEOUT_MS = 5_000;

/** Общий дедлайн проверки набора инструментов, миллисекунды. */
export const REFRESH_DEADLINE_MS = 15_000;

/** Результат проверки одного инструмента. */
export interface ProbeResult {
  readonly status: IntegrationStatus;
  readonly version: string | null;
  readonly message: string | null;
  readonly details: Record<string, unknown>;
}

/**
 * Проверка одного инструмента.
 *
 * Вынесена в порт: тесты подменяют проверку, не запуская реальные процессы.
 */
export type IntegrationProbe = (
  key: string,
  toolPaths: Readonly<Record<string, string>>,
) => Promise<ProbeResult>;

export interface IntegrationServiceOptions {
  readonly client: DatabaseClient;
  readonly integrations: IntegrationRepository;
  readonly settings: AppSettingsRepository;
  readonly clock: Clock;
  readonly repoRoot: string;
  readonly generateId?: () => string;
  /** Подменяемая проверка инструмента: используется в тестах. */
  readonly probe?: IntegrationProbe;
  /**
   * Сброс кэша движков озвучки.
   *
   * Вызывается, когда обновляется статус Piper: кэш проверки не должен
   * показывать «инструмент не найден» после его установки.
   */
  readonly refreshVoiceEngines?: () => Promise<void>;
  /** Дедлайн проверки набора инструментов; по умолчанию — 15 секунд. */
  readonly refreshDeadlineMs?: number;
}

export interface IntegrationService {
  list(): IntegrationListResponse;
  refresh(keys?: readonly string[]): Promise<IntegrationListResponse>;
  /**
   * Создаёт недостающие строки реестра.
   *
   * Вызывается один раз при сборке composition root: чтение реестра не должно
   * менять состояние БД.
   */
  ensureRegistered(): void;
}

export function createIntegrationService(options: IntegrationServiceOptions): IntegrationService {
  const generateId = options.generateId ?? randomUUID;
  const runner = createProcessRunner();

  function ensureRegistered(): void {
    const now = options.clock.now();
    withTransaction(options.client, (tx) => {
      for (const def of DEFAULT_INTEGRATIONS) {
        const existing = options.integrations.findByKey(tx, def.key);
        if (existing) continue;
        options.integrations.insert(tx, {
          id: generateId(),
          key: def.key,
          displayName: def.displayName,
          kind: def.kind,
          status: 'not_checked',
          version: null,
          lastCheckedAt: null,
          detailsJson: JSON.stringify({}),
          createdAt: now,
          updatedAt: now,
        });
      }
    });
  }

  function toResponse(record: IntegrationRecord): IntegrationStatusResponse {
    const details = safeJsonObject(record.detailsJson);
    const message = typeof details.message === 'string' ? details.message : null;
    const safeDetails = { ...details };
    delete safeDetails.message;
    return {
      id: record.id,
      key: record.key,
      displayName: record.displayName,
      kind: record.kind,
      status: record.status,
      version: record.version,
      lastCheckedAt: record.lastCheckedAt === null ? null : toIsoTimestamp(record.lastCheckedAt),
      details: safeDetails,
      message,
    };
  }

  /** Читает пути инструментов один раз на весь вызов проверки. */
  function readToolPaths(): Record<string, string> {
    return (
      withTransaction(options.client, (tx) =>
        options.settings.getJson<Record<string, string>>(tx, 'tool_paths'),
      ) ?? {}
    );
  }

  async function probeOne(key: string, toolPaths: Record<string, string>): Promise<ProbeResult> {
    if (options.probe !== undefined) {
      return options.probe(key, toolPaths);
    }

    switch (key) {
      case 'ffmpeg':
        return probeExecutable(
          runner,
          toolPaths.ffmpeg ?? findFfmpeg()?.path ?? 'ffmpeg',
          ['-version'],
          {
            label: 'FFmpeg',
            parseVersion: (text) => firstLineMatch(text, /ffmpeg version\s+([^\s]+)/i),
          },
        );
      case 'piper':
        return probeExecutable(
          runner,
          toolPaths.piper ?? findPiper()?.path ?? 'piper',
          ['--version'],
          {
            label: 'Piper',
            parseVersion: (text) => firstLineMatch(text, /piper(?:\s+version)?\s*([0-9][^\s]*)/i) ?? firstLineMatch(text, /([0-9]+\.[0-9]+[^\s]*)/),
            fallbackArgs: ['--help'],
          },
        );
      case 'opentoonz':
        return probeExecutable(runner, toolPaths.opentoonz ?? 'opentoonz', ['--version'], {
          label: 'OpenToonz',
          parseVersion: (text) => firstLineMatch(text, /([0-9]+\.[0-9]+[^\s]*)/),
          fallbackArgs: ['-h'],
        });
      case 'comfyui':
        return probeComfyUi(toolPaths);
      case 'remotion':
        return probeRemotion(options.repoRoot);
      default:
        return {
          status: 'unavailable',
          version: null,
          message: 'Интеграция не поддерживается в этой сборке.',
          details: { reason: 'unsupported' },
        };
    }
  }

  /** Сохраняет результат проверки инструмента. */
  function persist(record: IntegrationRecord, result: ProbeResult, checkedAt: number | null): void {
    withTransaction(options.client, (tx) => {
      options.integrations.update(tx, record.key, {
        status: result.status,
        version: result.version,
        lastCheckedAt: checkedAt,
        detailsJson: JSON.stringify({ ...result.details, message: result.message }),
        updatedAt: options.clock.now(),
      });
    });
  }

  return {
    list(): IntegrationListResponse {
      const items = withTransaction(options.client, (tx) => options.integrations.list(tx)).map(toResponse);
      return { items };
    },

    async refresh(keys?: readonly string[]): Promise<IntegrationListResponse> {
      const all = withTransaction(options.client, (tx) => options.integrations.list(tx));
      const selected = keys && keys.length > 0 ? new Set(keys) : null;
      if (selected) {
        for (const key of selected) {
          if (!all.some((item) => item.key === key)) {
            throw new DomainError('INTEGRATION_NOT_FOUND', { details: { key } });
          }
        }
      }

      const targets = all.filter((record) => selected === null || selected.has(record.key));
      if (targets.length === 0) {
        return { items: all.map(toResponse) };
      }

      const toolPaths = readToolPaths();
      const deadline = createDeadline(options.refreshDeadlineMs ?? REFRESH_DEADLINE_MS);

      try {
        // Инструменты проверяются параллельно: последовательный обход держал
        // event loop на десятки секунд. Результат каждой проверки пишется в БД
        // сразу после завершения, а не после всего набора.
        await Promise.allSettled(
          targets.map(async (record) => {
            const outcome = await Promise.race([
              probeOne(record.key, toolPaths).catch(() => null),
              deadline.promise,
            ]);

            if (outcome === DEADLINE_EXPIRED) {
              // Инструмент не ответил вовремя: считать его доступным нельзя,
              // причина видна в деталях. Отметка времени заполняется: проверка
              // была предпринята, просто не завершилась.
              const previous = safeJsonObject(record.detailsJson);
              persist(
                record,
                {
                  status: 'unavailable',
                  version: null,
                  message: 'Проверка инструмента не завершилась вовремя.',
                  details: { ...previous, reason: 'timeout' },
                },
                options.clock.now(),
              );
              return;
            }

            if (outcome === null) {
              // Проверка упала: инструмент считается недоступным, а запрос
              // обновления не прерывается из-за одного сбойного инструмента.
              persist(
                record,
                {
                  status: 'error',
                  version: null,
                  message: 'Проверка инструмента завершилась ошибкой.',
                  details: { reason: 'probe_failed' },
                },
                options.clock.now(),
              );
              return;
            }

            persist(record, outcome, options.clock.now());
          }),
        );
      } finally {
        deadline.cancel();
      }

      if (
        options.refreshVoiceEngines !== undefined &&
        (selected === null || selected.has('piper'))
      ) {
        await options.refreshVoiceEngines();
      }

      const items = withTransaction(options.client, (tx) => options.integrations.list(tx)).map(toResponse);
      return { items };
    },

    ensureRegistered,
  };
}

/** Метка истёкшего дедлайна проверки. */
const DEADLINE_EXPIRED = Symbol('deadline_expired');

/** Общий дедлайн проверки: один таймер на весь набор инструментов. */
function createDeadline(timeoutMs: number): {
  readonly promise: Promise<typeof DEADLINE_EXPIRED>;
  readonly cancel: () => void;
} {
  let timer: NodeJS.Timeout;
  const promise = new Promise<typeof DEADLINE_EXPIRED>((resolve) => {
    timer = setTimeout(() => resolve(DEADLINE_EXPIRED), timeoutMs);
    timer.unref();
  });
  return {
    promise,
    cancel: () => clearTimeout(timer),
  };
}

function safeJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore
  }
  return {};
}

function firstLineMatch(text: string, re: RegExp): string | null {
  const m = text.match(re);
  return m?.[1]?.trim() ?? null;
}

async function probeExecutable(
  runner: ProcessRunner,
  command: string,
  args: readonly string[],
  opts: { label: string; parseVersion: (text: string) => string | null; fallbackArgs?: readonly string[] },
): Promise<ProbeResult> {
  let result = await runProbe(runner, command, args);
  if (result.kind === 'not_found') {
    return {
      status: 'unavailable',
      version: null,
      message: `${opts.label} не найден в системе.`,
      details: { reason: 'not_found' },
    };
  }
  if (result.kind === 'failed') {
    return {
      status: 'error',
      version: null,
      message: `Не удалось проверить ${opts.label}.`,
      details: { reason: 'spawn_error', code: result.code ?? 'unknown' },
    };
  }
  if (result.result.timedOut) {
    return {
      status: 'unavailable',
      version: null,
      message: `${opts.label} не ответил вовремя.`,
      details: { reason: 'timeout' },
    };
  }

  // Some tools print version to stderr or exit non-zero for --version; try fallback.
  const combined = `${result.result.stdout}\n${result.result.stderr}`.trim();
  let version = opts.parseVersion(combined);
  if (!version && result.result.code !== 0 && opts.fallbackArgs) {
    const fallback = await runProbe(runner, command, opts.fallbackArgs);
    if (fallback.kind === 'completed') {
      const fallbackText = `${fallback.result.stdout}\n${fallback.result.stderr}`.trim();
      version = opts.parseVersion(fallbackText);
      if (fallback.result.code === 0 || version !== null) {
        return {
          status: 'available',
          version,
          message: version ? `${opts.label} доступен.` : `${opts.label} найден.`,
          details: { detected: true },
        };
      }
    }
  }

  if (result.result.code === 0 || version !== null) {
    return {
      status: 'available',
      version,
      message: version ? `${opts.label} доступен.` : `${opts.label} найден.`,
      details: { detected: true },
    };
  }

  return {
    status: 'unavailable',
    version: null,
    message: `${opts.label} не отвечает на проверку версии.`,
    details: { reason: 'unexpected_exit', exitCode: result.result.code },
  };
}

/** Запускает проверку и классифицирует результат запуска. */
async function runProbe(
  runner: ProcessRunner,
  command: string,
  args: readonly string[],
): Promise<
  | { readonly kind: 'completed'; readonly result: { readonly code: number | null; readonly stdout: string; readonly stderr: string; readonly timedOut: boolean } }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'failed'; readonly code: string | null }
> {
  try {
    const result = await runner.run(command, args, { timeoutMs: PROBE_TIMEOUT_MS });
    return {
      kind: 'completed',
      result: {
        code: result.code,
        stdout: result.stdout,
        stderr: result.stderr,
        timedOut: result.timedOut,
      },
    };
  } catch (error: unknown) {
    const code = errorCode(error);
    if (code === 'ENOENT') {
      return { kind: 'not_found' };
    }
    return { kind: 'failed', code };
  }
}

/** Извлекает системный код ошибки запуска процесса. */
function errorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { readonly code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return null;
}

/**
 * Проверяет локальный сервер генерации ComfyUI.
 *
 * Адрес берётся из настроек или окружения и обязан быть loopback: студия не
 * обращается к облачным сервисам, и это проверяется здесь, а не обещается.
 * Версия читается из локального каталога установки, а не выдумывается.
 */
async function probeComfyUi(toolPaths: Record<string, string>): Promise<ProbeResult> {
  const raw =
    readNonEmpty(toolPaths[COMFYUI_ENDPOINT_SETTING_KEY]) ??
    readNonEmpty(process.env[COMFYUI_ENDPOINT_ENV]) ??
    DEFAULT_COMFYUI_ENDPOINT;

  let endpoint: string;
  try {
    endpoint = resolveComfyUiEndpoint(raw);
  } catch {
    return {
      status: 'unavailable',
      version: null,
      message: 'Адрес ComfyUI не является локальным.',
      details: { reason: 'endpoint_not_local' },
    };
  }

  const root = resolveComfyUiRoot(
    readNonEmpty(toolPaths[COMFYUI_ROOT_SETTING_KEY]) ??
      readNonEmpty(process.env[COMFYUI_ROOT_ENV]) ??
      null,
  );
  const version = readComfyUiVersion(root);

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    const response = await fetch(`${endpoint}/system_stats`, { signal: controller.signal });
    clearTimeout(timeout);
    if (!response.ok) {
      return {
        status: 'unavailable',
        version,
        message: 'ComfyUI отвечает ошибкой.',
        details: { reason: 'http_error', httpStatus: response.status },
      };
    }
    return {
      status: 'available',
      version,
      message: version === null ? 'ComfyUI доступен на локальном endpoint.' : `ComfyUI ${version} доступен.`,
      details: { endpointLabel: 'local', rootConfigured: root !== null },
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    if (name === 'AbortError') {
      return {
        status: 'unavailable',
        version,
        message: 'ComfyUI не ответил вовремя.',
        details: { reason: 'timeout' },
      };
    }
    return {
      status: 'unavailable',
      version,
      message: 'ComfyUI не найден на локальном endpoint.',
      details: { reason: 'not_reachable' },
    };
  }
}

/** Читает первое непустое значение. */
function readNonEmpty(value: string | undefined | null): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function probeRemotion(repoRoot: string): ProbeResult {
  // Optional integration. Do not install/require; only detect local presence markers.
  const pkgPath = join(repoRoot, 'apps', 'renderer-remotion', 'package.json');
  const srcPath = join(repoRoot, 'apps', 'renderer-remotion', 'src', 'index.ts');
  const hasPkg = existsSync(pkgPath);
  const hasSrc = existsSync(srcPath);
  if (hasPkg && hasSrc) {
    return {
      status: 'available',
      version: null,
      message: 'Remotion renderer обнаружен в workspace (optional).',
      details: { mode: 'optional', present: true },
    };
  }
  return {
    status: 'unavailable',
    version: null,
    message: 'Remotion renderer не установлен (optional).',
    details: { mode: 'optional', present: false },
  };
}
