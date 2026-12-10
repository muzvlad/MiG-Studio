/**
 * Сервис Integration Registry (Stage 9).
 *
 * Проверки выполняются только по явному запросу (refresh) / вызову API,
 * не при старте приложения. Абсолютные пути не возвращаются в API.
 */
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { IntegrationListResponse, IntegrationStatusResponse } from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';
import { findFfmpeg, findPiper } from '@mig-studio/media-core';
import type { IntegrationKind, IntegrationStatus } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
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

interface ProbeResult {
  readonly status: IntegrationStatus;
  readonly version: string | null;
  readonly message: string | null;
  readonly details: Record<string, unknown>;
}

export interface IntegrationServiceOptions {
  readonly client: DatabaseClient;
  readonly integrations: IntegrationRepository;
  readonly settings: AppSettingsRepository;
  readonly clock: Clock;
  readonly repoRoot: string;
  readonly generateId?: () => string;
}

export interface IntegrationService {
  list(): IntegrationListResponse;
  refresh(keys?: readonly string[]): Promise<IntegrationListResponse>;
}

export function createIntegrationService(options: IntegrationServiceOptions): IntegrationService {
  const generateId = options.generateId ?? randomUUID;

  function ensureDefaults(): void {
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

  async function probeOne(key: string): Promise<ProbeResult> {
    const toolPaths = withTransaction(options.client, (tx) =>
      options.settings.getJson<Record<string, string>>(tx, 'tool_paths'),
    ) ?? {};

    switch (key) {
      case 'ffmpeg':
        return probeExecutable(
          toolPaths.ffmpeg ?? findFfmpeg()?.path ?? 'ffmpeg',
          ['-version'],
          {
            label: 'FFmpeg',
            parseVersion: (text) => firstLineMatch(text, /ffmpeg version\s+([^\s]+)/i),
          },
        );
      case 'piper':
        return probeExecutable(
          toolPaths.piper ?? findPiper()?.path ?? 'piper',
          ['--version'],
          {
            label: 'Piper',
            parseVersion: (text) => firstLineMatch(text, /piper(?:\s+version)?\s*([0-9][^\s]*)/i) ?? firstLineMatch(text, /([0-9]+\.[0-9]+[^\s]*)/),
            fallbackArgs: ['--help'],
          },
        );
      case 'opentoonz':
        return probeExecutable(toolPaths.opentoonz ?? 'opentoonz', ['--version'], {
          label: 'OpenToonz',
          parseVersion: (text) => firstLineMatch(text, /([0-9]+\.[0-9]+[^\s]*)/),
          fallbackArgs: ['-h'],
        });
      case 'comfyui':
        return probeComfyUi();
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

  return {
    list(): IntegrationListResponse {
      ensureDefaults();
      const items = withTransaction(options.client, (tx) => options.integrations.list(tx)).map(toResponse);
      return { items };
    },

    async refresh(keys?: readonly string[]): Promise<IntegrationListResponse> {
      ensureDefaults();
      const all = withTransaction(options.client, (tx) => options.integrations.list(tx));
      const selected = keys && keys.length > 0 ? new Set(keys) : null;
      if (selected) {
        for (const key of selected) {
          if (!all.some((item) => item.key === key)) {
            throw new DomainError('INTEGRATION_NOT_FOUND', { details: { key } });
          }
        }
      }

      for (const record of all) {
        if (selected && !selected.has(record.key)) continue;
        const result = await probeOne(record.key);
        const now = options.clock.now();
        withTransaction(options.client, (tx) => {
          options.integrations.update(tx, record.key, {
            status: result.status,
            version: result.version,
            lastCheckedAt: now,
            detailsJson: JSON.stringify({ ...result.details, message: result.message }),
            updatedAt: now,
          });
        });
      }

      const items = withTransaction(options.client, (tx) => options.integrations.list(tx)).map(toResponse);
      return { items };
    },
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

function probeExecutable(
  command: string,
  args: readonly string[],
  opts: { label: string; parseVersion: (text: string) => string | null; fallbackArgs?: readonly string[] },
): ProbeResult {
  const run = (runArgs: readonly string[]) =>
    spawnSync(command, [...runArgs], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      shell: false,
    });

  let result = run(args);
  if (result.error && (result.error as NodeJS.ErrnoException).code === 'ENOENT' && opts.fallbackArgs) {
    // no-op, still missing
  }
  if (result.error && (result.error as NodeJS.ErrnoException).code === 'ENOENT') {
    return {
      status: 'unavailable',
      version: null,
      message: `${opts.label} не найден в системе.`,
      details: { reason: 'not_found' },
    };
  }
  // Some tools print version to stderr or exit non-zero for --version; try fallback.
  const combined = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
  let version = opts.parseVersion(combined);
  if ((!version && result.status !== 0) && opts.fallbackArgs) {
    result = run(opts.fallbackArgs);
  }
  const combined2 = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
  version = version ?? opts.parseVersion(combined2);

  if (result.error) {
    const err = result.error as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') {
      return {
        status: 'unavailable',
        version: null,
        message: `${opts.label} не найден в системе.`,
        details: { reason: 'not_found' },
      };
    }
    return {
      status: 'error',
      version: null,
      message: `Не удалось проверить ${opts.label}.`,
      details: { reason: 'spawn_error', code: err.code ?? 'unknown' },
    };
  }

  if (result.status === 0 || version) {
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
    details: { reason: 'unexpected_exit', exitCode: result.status },
  };
}

async function probeComfyUi(): Promise<ProbeResult> {
  const url = 'http://127.0.0.1:8188/system_stats';
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!response.ok) {
      return {
        status: 'unavailable',
        version: null,
        message: 'ComfyUI отвечает ошибкой.',
        details: { reason: 'http_error', httpStatus: response.status },
      };
    }
    // don't leak full payload; just confirm
    return {
      status: 'available',
      version: null,
      message: 'ComfyUI доступен на локальном endpoint.',
      details: { endpointLabel: 'local-default' },
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    if (name === 'AbortError') {
      return {
        status: 'unavailable',
        version: null,
        message: 'ComfyUI не ответил вовремя.',
        details: { reason: 'timeout' },
      };
    }
    return {
      status: 'unavailable',
      version: null,
      message: 'ComfyUI не найден на локальном endpoint.',
      details: { reason: 'not_reachable' },
    };
  }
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
