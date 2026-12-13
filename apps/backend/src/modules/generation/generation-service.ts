/**
 * Сервис локальной генерации изображений (Stage 19, ADR-065).
 *
 * Сервис владеет тремя вещами:
 *
 * 1. **Реестром моделей** — записи о моделях, которыми студия рисует. У модели
 *    есть лицензионная цепочка: без неё сгенерированный материал нельзя было
 *    бы проверить по вопросу «можно ли это использовать».
 * 2. **Состоянием локального сервера** — ComfyUI необязателен, поэтому его
 *    отсутствие не ломает студию, а показывается честной причиной.
 * 3. **Постановкой генерации** — сборкой иммутабельного снимка и постановкой
 *    задачи `generate_image`.
 *
 * Сервис не выполняет генерацию сам: её занимает worker (ADR-034, §10).
 * Снимок строится backend'ом, поэтому клиент не может подменить workflow,
 * модель, промпт, seed или адрес сервера.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';

import type {
  GenerationImageListResponse,
  GenerationImageResponse,
  GenerationModelActionResponse,
  GenerationModelAvailability,
  GenerationModelCreateRequest,
  GenerationModelListQuery,
  GenerationModelListResponse,
  GenerationModelResponse,
  GenerationModelUpdateRequest,
  GenerationStatusResponse,
  ImageGenerationRequest,
  ImageGenerationResponse,
  ImageGenerationSnapshot,
  JobCreateRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import {
  COMFYUI_ENDPOINT_ENV,
  COMFYUI_ENDPOINT_SETTING_KEY,
  COMFYUI_ROOT_ENV,
  COMFYUI_ROOT_SETTING_KEY,
  DEFAULT_COMFYUI_ENDPOINT,
  alignDimensionToMultipleOfEight,
  listComfyUiCheckpoints,
  probeComfyUi,
  readComfyUiVersion,
  resolveCheckpointPath,
  resolveComfyUiEndpoint,
  resolveComfyUiRoot,
  type ComfyUiProbeResult,
} from '@mig-studio/media-core';
import type { AssetCategory } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { JobEnqueueResult } from '../jobs/job-service.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { AppSettingsRepository } from '../settings/app-settings-repository.js';
import type {
  GenerationModelRecord,
  GenerationModelRepository,
} from './generation-model-repository.js';

/** Ключ настройки с адресом локального сервера ComfyUI. */
export { COMFYUI_ENDPOINT_SETTING_KEY } from '@mig-studio/media-core';

/** Ключ настройки с каталогом установки ComfyUI. */
export { COMFYUI_ROOT_SETTING_KEY } from '@mig-studio/media-core';

/** Настройка локального сервера генерации. */
export interface GenerationSettings {
  /** Адрес сервера; `null` — вернуть значение по умолчанию. */
  readonly endpoint: string | null;
  /** Каталог установки ComfyUI; `null` — каталог не задан. */
  readonly root: string | null;
}

/** Конфигурация локального сервера генерации, вычисленная backend'ом. */
export interface ComfyUiConfiguration {
  /** Сырое значение адреса из настроек или окружения. */
  readonly endpointRaw: string;
  /** Каталог установки ComfyUI; `null` — не задан. */
  readonly root: string | null;
}

/** Постановка задачи генерации изображения. */
export interface GenerationJobEnqueuer {
  /**
   * Ставит генерацию изображения в очередь.
   *
   * Отдельный метод, а не общий `enqueue`: снимок генерации собирает backend,
   * и клиент не может поставить такую задачу напрямую.
   */
  enqueueImageGeneration(input: JobCreateRequest): JobEnqueueResult;
}

/** Чтение задач для списка генераций. */
export interface GenerationJobReader {
  list(
    executor: TransactionClient,
    filter: { readonly type: string; readonly projectId?: string },
  ): readonly {
    readonly id: string;
    readonly status: string;
    readonly inputJson: string;
    readonly outputJson: string | null;
    readonly errorCode: string | null;
    readonly errorMessage: string | null;
    readonly createdAt: number;
    readonly finishedAt: number | null;
  }[];
}

/** Зависимости сервиса генерации. */
export interface GenerationServiceOptions {
  readonly client: DatabaseClient;
  readonly models: GenerationModelRepository;
  readonly projects: ProjectStatusReader;
  readonly settings: AppSettingsRepository;
  readonly jobs: GenerationJobEnqueuer;
  /** Чтение задач для списка генераций. */
  readonly jobReader: GenerationJobReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора. */
  readonly generateId?: () => string;
  /** Подменяемое окружение: используется в тестах. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Подменяемая проверка локального сервера: используется в тестах. */
  readonly serverProbe?: (endpoint: string) => Promise<ComfyUiProbeResult>;
}

/** Сервис локальной генерации изображений. */
export interface GenerationService {
  listModels(query: GenerationModelListQuery): GenerationModelListResponse;
  createModel(input: GenerationModelCreateRequest): GenerationModelResponse;
  updateModel(modelId: string, input: GenerationModelUpdateRequest): GenerationModelResponse;
  approveModel(modelId: string): GenerationModelActionResponse;
  archiveModel(modelId: string): GenerationModelActionResponse;
  readStatus(): Promise<GenerationStatusResponse>;
  readSettings(): GenerationSettings;
  writeSettings(settings: GenerationSettings): GenerationSettings;
  generateImage(projectId: string, input: ImageGenerationRequest): Promise<ImageGenerationResponse>;
  listImages(projectId: string): GenerationImageListResponse;
}

/** Создаёт сервис локальной генерации изображений. */
export function createGenerationService(options: GenerationServiceOptions): GenerationService {
  const generateId = options.generateId ?? randomUUID;
  const env = options.env ?? process.env;

  /** Читает настройки локальных инструментов. */
  function readToolPaths(): Record<string, string> {
    return (
      withTransaction(options.client, (tx) =>
        options.settings.getJson<Record<string, string>>(tx, 'tool_paths'),
      ) ?? {}
    );
  }

  /** Вычисляет конфигурацию локального сервера генерации. */
  function readConfiguration(): ComfyUiConfiguration {
    const toolPaths = readToolPaths();
    const endpointRaw =
      readNonEmpty(toolPaths[COMFYUI_ENDPOINT_SETTING_KEY]) ??
      readNonEmpty(env[COMFYUI_ENDPOINT_ENV]) ??
      DEFAULT_COMFYUI_ENDPOINT;
    const root =
      resolveComfyUiRoot(
        readNonEmpty(toolPaths[COMFYUI_ROOT_SETTING_KEY]) ?? readNonEmpty(env[COMFYUI_ROOT_ENV]),
      ) ?? null;
    return { endpointRaw, root };
  }

  /** Приводит адрес сервера к канонической форме или отказывает. */
  function resolveEndpoint(configuration: ComfyUiConfiguration): string {
    try {
      return resolveComfyUiEndpoint(configuration.endpointRaw);
    } catch (error: unknown) {
      throw new DomainError('GENERATION_ENDPOINT_NOT_LOCAL', {
        message:
          'Адрес локального сервера генерации должен указывать на эту машину: ' +
          'студия не обращается к облачным сервисам.',
        details: {
          reason: error instanceof Error ? error.message : 'invalid_endpoint',
        },
      });
    }
  }

  /** Вычисляет доступность файла чекпойнта модели. */
  function readAvailability(record: GenerationModelRecord): GenerationModelAvailability {
    const configuration = readConfiguration();
    if (configuration.root === null) {
      return 'unknown';
    }
    const checkpointPath = resolveCheckpointPath(configuration.root, record.modelFileName);
    if (checkpointPath === null) {
      return 'missing';
    }
    return existsFile(checkpointPath) ? 'available' : 'missing';
  }

  /** Формирует ответ модели. */
  function toResponse(record: GenerationModelRecord): GenerationModelResponse {
    return {
      id: record.id,
      projectId: record.projectId ?? null,
      name: record.name,
      provider: record.provider,
      version: record.version,
      modelFileName: record.modelFileName,
      licenseId: record.licenseId,
      licenseSummary: record.licenseSummary,
      sourceUrl: record.sourceUrl,
      commercialUseStatus: record.commercialUseStatus,
      status: record.status,
      availability: readAvailability(record),
      createdAt: toIsoTimestamp(record.createdAt),
      updatedAt: toIsoTimestamp(record.updatedAt),
    };
  }

  /** Проверяет проект, если он указан. */
  function assertProjectIfNeeded(projectId: string | null | undefined): string | null {
    if (projectId === undefined || projectId === null) {
      return null;
    }
    return withTransaction(options.client, (tx) => {
      requireActiveProject(options.projects, tx, projectId);
      return projectId;
    });
  }

  /** Проверяет лицензионный gate модели. */
  function assertModelIsUsable(record: GenerationModelRecord): void {
    if (record.status !== 'approved') {
      throw new DomainError('GENERATION_MODEL_NOT_APPROVED', {
        message: 'Модель генерации не утверждена: подтвердите карточку модели.',
        details: { modelId: record.id, status: record.status },
      });
    }
    if (record.commercialUseStatus !== 'approved') {
      throw new DomainError('GENERATION_MODEL_LICENSE_RESTRICTED', {
        message: 'Лицензия модели не разрешает использование результата.',
        details: {
          modelId: record.id,
          licenseId: record.licenseId,
          commercialUseStatus: record.commercialUseStatus,
        },
      });
    }
  }

  /** Проверяет наличие файла чекпойнта, если каталог установки задан. */
  function assertCheckpointFileExists(record: GenerationModelRecord, root: string | null): void {
    if (root === null) {
      return;
    }
    const checkpointPath = resolveCheckpointPath(root, record.modelFileName);
    if (checkpointPath === null || !existsFile(checkpointPath)) {
      throw new DomainError('GENERATION_MODEL_FILE_MISSING', {
        message: 'Файл модели не найден в каталоге ComfyUI.',
        details: { modelId: record.id, modelFileName: record.modelFileName },
      });
    }
  }

  /** Проверяет, что локальный сервер отвечает. */
  async function assertServerIsReachable(endpoint: string): Promise<void> {
    const probe = options.serverProbe ?? probeComfyUi;
    const result = await probe(endpoint);
    if (!result.available) {
      throw new DomainError('GENERATION_ENDPOINT_UNAVAILABLE', {
        message: 'Локальный сервер генерации не отвечает.',
        details: { reason: result.reason ?? 'not_reachable' },
      });
    }
  }

  /** Читает настройки локального сервера в виде, понятном пользователю. */
  function readSettingsInternal(): GenerationSettings {
    const configuration = readConfiguration();
    return {
      endpoint: configuration.endpointRaw,
      root: configuration.root,
    };
  }

  /** Читает список задач генерации проекта. */
  function listGenerationJobs(projectId: string): GenerationImageListResponse {
    const items: GenerationImageResponse[] = [];

    withTransaction(options.client, (tx) => {
      for (const job of options.jobReader.list(tx, {
        type: 'generate_image',
        projectId,
      })) {
        const snapshot = readSnapshot(job.inputJson);
        if (snapshot === null) {
          continue;
        }
        const output = readOutput(job.outputJson);
        items.push({
          jobId: job.id,
          status: job.status,
          modelName: snapshot.modelName,
          prompt: snapshot.prompt,
          category: snapshot.category,
          assetName: snapshot.assetName,
          width: snapshot.width,
          height: snapshot.height,
          seed: snapshot.seed,
          assetId: output.assetId,
          errorCode: job.errorCode,
          errorMessage: job.errorMessage,
          createdAt: toIsoTimestamp(job.createdAt),
          finishedAt: job.finishedAt === null ? null : toIsoTimestamp(job.finishedAt),
        });
      }
    });

    return { items };
  }

  return {
    listModels(query: GenerationModelListQuery): GenerationModelListResponse {
      const projectId = query.projectId;
      if (projectId !== undefined) {
        withTransaction(options.client, (tx) => {
          // Проект должен существовать; архивный проект читается.
          requireReadableProject(options.projects, tx, projectId);
        });
      }
      const items = withTransaction(options.client, (tx) =>
        options.models.list(tx, {
          ...(projectId === undefined ? {} : { projectId }),
          ...(query.includeGlobal === undefined ? {} : { includeGlobal: query.includeGlobal }),
          ...(query.status === undefined ? {} : { status: query.status }),
        }),
      ).map(toResponse);
      return { items };
    },

    createModel(input: GenerationModelCreateRequest): GenerationModelResponse {
      const now = options.clock.now();
      const projectId = assertProjectIfNeeded(input.projectId ?? null);
      const id = generateId();
      try {
        return withTransaction(options.client, (tx) => {
          options.models.insert(tx, {
            id,
            projectId,
            name: input.name,
            provider: input.provider,
            version: input.version,
            modelFileName: input.modelFileName,
            licenseId: input.licenseId,
            licenseSummary: input.licenseSummary,
            sourceUrl: input.sourceUrl,
            commercialUseStatus: input.commercialUseStatus,
            status: input.status,
            createdAt: now,
            updatedAt: now,
          });
          options.audit.record(
            {
              ...(projectId === null ? {} : { projectId }),
              actor: 'local_user',
              action: 'generation_model.created',
              entityType: 'generation_model',
              entityId: id,
              summary: 'Модель генерации зарегистрирована',
              details: {
                provider: input.provider,
                licenseId: input.licenseId,
                scope: projectId === null ? 'global' : 'project',
              },
            },
            tx,
          );
          const record = options.models.findById(tx, id);
          if (record === null) {
            throw new DomainError('GENERATION_MODEL_NOT_FOUND');
          }
          return toResponse(record);
        });
      } catch (error: unknown) {
        if (isUniqueViolation(error)) {
          throw new DomainError('DOMAIN_VALIDATION_FAILED', {
            message: 'Модель с таким именем и версией уже зарегистрирована.',
            details: { issues: [{ path: 'name', message: 'Имя и версия уже заняты.' }] },
          });
        }
        throw error;
      }
    },

    updateModel(modelId: string, input: GenerationModelUpdateRequest): GenerationModelResponse {
      const now = options.clock.now();
      try {
        return withTransaction(options.client, (tx) => {
          const existing = options.models.findById(tx, modelId);
          if (existing === null) {
            throw new DomainError('GENERATION_MODEL_NOT_FOUND');
          }
          if (existing.projectId !== null) {
            requireActiveProject(options.projects, tx, existing.projectId);
          }

          options.models.update(tx, modelId, {
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.version === undefined ? {} : { version: input.version }),
            ...(input.modelFileName === undefined ? {} : { modelFileName: input.modelFileName }),
            ...(input.licenseId === undefined ? {} : { licenseId: input.licenseId }),
            ...(input.licenseSummary === undefined ? {} : { licenseSummary: input.licenseSummary }),
            ...(input.sourceUrl === undefined ? {} : { sourceUrl: input.sourceUrl }),
            ...(input.commercialUseStatus === undefined
              ? {}
              : { commercialUseStatus: input.commercialUseStatus }),
            ...(input.status === undefined ? {} : { status: input.status }),
            updatedAt: now,
          });

          options.audit.record(
            {
              ...(existing.projectId === null ? {} : { projectId: existing.projectId }),
              actor: 'local_user',
              action: 'generation_model.updated',
              entityType: 'generation_model',
              entityId: modelId,
              summary: 'Модель генерации обновлена',
              details: { fields: Object.keys(input) },
            },
            tx,
          );

          const updated = options.models.findById(tx, modelId);
          if (updated === null) {
            throw new DomainError('GENERATION_MODEL_NOT_FOUND');
          }
          return toResponse(updated);
        });
      } catch (error: unknown) {
        if (isUniqueViolation(error)) {
          throw new DomainError('DOMAIN_VALIDATION_FAILED', {
            message: 'Модель с таким именем и версией уже зарегистрирована.',
            details: { issues: [{ path: 'name', message: 'Имя и версия уже заняты.' }] },
          });
        }
        throw error;
      }
    },

    approveModel(modelId: string): GenerationModelActionResponse {
      return withTransaction(options.client, (tx) => {
        const existing = options.models.findById(tx, modelId);
        if (existing === null) {
          throw new DomainError('GENERATION_MODEL_NOT_FOUND');
        }
        if (existing.projectId !== null) {
          requireActiveProject(options.projects, tx, existing.projectId);
        }
        options.models.update(tx, modelId, { status: 'approved', updatedAt: options.clock.now() });
        options.audit.record(
          {
            ...(existing.projectId === null ? {} : { projectId: existing.projectId }),
            actor: 'local_user',
            action: 'generation_model.approved',
            entityType: 'generation_model',
            entityId: modelId,
            summary: 'Модель генерации утверждена',
            details: { licenseId: existing.licenseId },
          },
          tx,
        );
        return { id: modelId, status: 'approved' };
      });
    },

    archiveModel(modelId: string): GenerationModelActionResponse {
      return withTransaction(options.client, (tx) => {
        const existing = options.models.findById(tx, modelId);
        if (existing === null) {
          throw new DomainError('GENERATION_MODEL_NOT_FOUND');
        }
        if (existing.projectId !== null) {
          requireActiveProject(options.projects, tx, existing.projectId);
        }
        options.models.update(tx, modelId, { status: 'archived', updatedAt: options.clock.now() });
        options.audit.record(
          {
            ...(existing.projectId === null ? {} : { projectId: existing.projectId }),
            actor: 'local_user',
            action: 'generation_model.archived',
            entityType: 'generation_model',
            entityId: modelId,
            summary: 'Модель генерации архивирована',
            details: {},
          },
          tx,
        );
        return { id: modelId, status: 'archived' };
      });
    },

    async readStatus(): Promise<GenerationStatusResponse> {
      const configuration = readConfiguration();
      const endpoint = resolveEndpoint(configuration);
      const probe = options.serverProbe ?? probeComfyUi;
      const result = await probe(endpoint);
      return {
        available: result.available,
        endpoint,
        version: readComfyUiVersion(configuration.root),
        reason: result.available ? null : (result.reason ?? 'not_reachable'),
        rootConfigured: configuration.root !== null,
        checkpoints: listComfyUiCheckpoints(configuration.root),
        checkedAt: toIsoTimestamp(options.clock.now()),
      };
    },

    readSettings(): GenerationSettings {
      return readSettingsInternal();
    },

    writeSettings(settings: GenerationSettings): GenerationSettings {
      const toolPaths = readToolPaths();
      const next: Record<string, string> = { ...toolPaths };

      if (settings.endpoint === null) {
        delete next[COMFYUI_ENDPOINT_SETTING_KEY];
      } else {
        // Адрес вне loopback — доменный отказ с понятным кодом, а не
        // «внутренняя ошибка»: пользователь сам указывает адрес.
        next[COMFYUI_ENDPOINT_SETTING_KEY] = resolveEndpoint({
          endpointRaw: settings.endpoint,
          root: null,
        });
      }

      if (settings.root === null) {
        delete next[COMFYUI_ROOT_SETTING_KEY];
      } else {
        next[COMFYUI_ROOT_SETTING_KEY] = resolveComfyUiRoot(settings.root) ?? '';
      }

      withTransaction(options.client, (tx) => {
        options.settings.setJson(tx, 'tool_paths', next, options.clock.now());
      });

      return readSettingsInternal();
    },

    async generateImage(
      projectId: string,
      input: ImageGenerationRequest,
    ): Promise<ImageGenerationResponse> {
      const configuration = readConfiguration();
      const endpoint = resolveEndpoint(configuration);

      const model = withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const record = options.models.findById(tx, input.modelId);
        if (record === null) {
          throw new DomainError('GENERATION_MODEL_NOT_FOUND', {
            details: { modelId: input.modelId },
          });
        }
        if (record.projectId !== null && record.projectId !== projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE', {
            details: { modelId: record.id },
          });
        }
        assertModelIsUsable(record);
        assertCheckpointFileExists(record, configuration.root);
        return record;
      });

      await assertServerIsReachable(endpoint);

      const width = alignDimensionToMultipleOfEight(input.width);
      const height = alignDimensionToMultipleOfEight(input.height);
      const seed = input.seed ?? Math.floor(Math.random() * 4_294_967_296);

      const snapshot: ImageGenerationSnapshot = {
        version: 1,
        projectId,
        endpoint,
        modelFileName: model.modelFileName,
        modelName: model.name,
        modelVersion: model.version,
        licenseId: model.licenseId,
        licenseSummary: model.licenseSummary,
        commercialUseStatus: model.commercialUseStatus,
        prompt: input.prompt,
        negativePrompt: input.negativePrompt,
        width,
        height,
        steps: input.steps,
        cfg: input.cfg,
        seed,
        samplerName: input.samplerName,
        scheduler: input.scheduler,
        category: input.category,
        assetName: input.name,
        description: input.description,
        filePrefix: 'generated',
        timeoutMs: DEFAULT_GENERATION_TIMEOUT_MS,
      };

      const enqueued = options.jobs.enqueueImageGeneration({
        type: 'generate_image',
        projectId,
        maxAttempts: 1,
        payload: { ...snapshot },
      });

      withTransaction(options.client, (tx) => {
        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'generation.image_requested',
            entityType: 'generation_model',
            entityId: model.id,
            summary: 'Генерация изображения поставлена в очередь',
            details: {
              jobId: enqueued.job.id,
              width,
              height,
              seed,
              category: input.category,
            },
          },
          tx,
        );
      });

      return {
        jobId: enqueued.job.id,
        status: enqueued.job.status,
        width,
        height,
        seed,
      };
    },

    listImages(projectId: string): GenerationImageListResponse {
      withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
      });
      return listGenerationJobs(projectId);
    },
  };
}

/** Дедлайн ожидания результата генерации, миллисекунды. */
export const DEFAULT_GENERATION_TIMEOUT_MS = 10 * 60 * 1000;

/** Читает первое непустое значение. */
function readNonEmpty(value: string | undefined | null): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Проверяет, что файл существует. */
function existsFile(path: string): boolean {
  try {
    return existsSync(path);
  } catch {
    return false;
  }
}

/** Проверяет, что ошибка — нарушение уникальности SQLite. */
function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return /UNIQUE constraint failed/iu.test(error.message);
}

/** Читает снимок генерации из входа задачи. */
function readSnapshot(inputJson: string): ImageGenerationSnapshot | null {
  try {
    const parsed = JSON.parse(inputJson) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const values = parsed as Record<string, unknown>;
    const category = values['category'];
    if (typeof category !== 'string') {
      return null;
    }
    if (category !== 'backgrounds' && category !== 'props') {
      return null;
    }
    return {
      version: 1,
      projectId: String(values['projectId'] ?? ''),
      endpoint: String(values['endpoint'] ?? ''),
      modelFileName: String(values['modelFileName'] ?? ''),
      modelName: String(values['modelName'] ?? ''),
      modelVersion: String(values['modelVersion'] ?? ''),
      licenseId: String(values['licenseId'] ?? ''),
      licenseSummary: String(values['licenseSummary'] ?? ''),
      commercialUseStatus: values['commercialUseStatus'] as ImageGenerationSnapshot['commercialUseStatus'],
      prompt: String(values['prompt'] ?? ''),
      negativePrompt: String(values['negativePrompt'] ?? ''),
      width: Number(values['width'] ?? 0),
      height: Number(values['height'] ?? 0),
      steps: Number(values['steps'] ?? 0),
      cfg: Number(values['cfg'] ?? 0),
      seed: Number(values['seed'] ?? 0),
      samplerName: String(values['samplerName'] ?? ''),
      scheduler: String(values['scheduler'] ?? ''),
      category,
      assetName: String(values['assetName'] ?? ''),
      description: String(values['description'] ?? ''),
      filePrefix: String(values['filePrefix'] ?? ''),
      timeoutMs: Number(values['timeoutMs'] ?? 0),
    };
  } catch {
    return null;
  }
}

/** Читает результат задачи генерации. */
function readOutput(outputJson: string | null): { readonly assetId: string | null } {
  if (outputJson === null) {
    return { assetId: null };
  }
  try {
    const parsed = JSON.parse(outputJson) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { assetId: null };
    }
    const values = parsed as Record<string, unknown>;
    const materialized = values['materialized'];
    if (typeof materialized !== 'object' || materialized === null || Array.isArray(materialized)) {
      return { assetId: null };
    }
    const assetId = (materialized as Record<string, unknown>)['assetId'];
    return { assetId: typeof assetId === 'string' && assetId !== '' ? assetId : null };
  } catch {
    return { assetId: null };
  }
}

/** Категория материала, создаваемого генерацией. */
export type GenerationAssetCategory = AssetCategory;
