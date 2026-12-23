/**
 * Сервис локальной генерации видео (SPEC-012, Wan 2.2 TI2V-5B).
 *
 * Сервис владеет четырьмя вещами:
 *
 * 1. **Реестром видеомоделей** — наборами из трёх файлов (модель диффузии,
 *    текстовый энкодер, VAE) с зафиксированными размером и SHA-256. Готовность
 *    модели считает сама студия: ComfyUI видит недокачанный файл в очереди и
 *    падает уже на середине генерации.
 * 2. **Состоянием видеодвижка** — сервер отвечает, версия известна, workflow
 *    поддерживается установленной версией ComfyUI. Отсутствие любого из трёх
 *    условий — честная причина, а не «генерация недоступна».
 * 3. **Постановкой генерации** — сборкой иммутабельного снимка и постановкой
 *    задачи `generate_video`.
 * 4. **Решением по вариантам** — пользователь принимает или отклоняет клип.
 *
 * Сервис не выполняет генерацию сам: её занимает worker (ADR-034, §10).
 * Снимок собирается backend'ом, поэтому клиент не может подменить workflow,
 * файлы модели, промпт, seed, разрешение или адрес сервера.
 */
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';

import {
  VIDEO_GENERATION_PROFILE_PARAMETERS,
  type JobCreateRequest,
  type VideoEngineStatusResponse,
  type VideoGenerationProfileParameters,
  type VideoGenerationRequest,
  type VideoGenerationResponse,
  type VideoGenerationSnapshot,
  type VideoModelActionResponse,
  type VideoModelAvailability,
  type VideoModelComponentStatus,
  type VideoModelCreateRequest,
  type VideoModelListQuery,
  type VideoModelListResponse,
  type VideoModelResponse,
  type VideoModelUpdateRequest,
  type VideoVariantDecisionRequest,
  type VideoVariantListResponse,
  type VideoVariantResponse,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import {
  COMFYUI_ENDPOINT_ENV,
  COMFYUI_ENDPOINT_SETTING_KEY,
  COMFYUI_ROOT_ENV,
  COMFYUI_ROOT_SETTING_KEY,
  DEFAULT_COMFYUI_ENDPOINT,
  WAN_MODEL_SAMPLING_SHIFT,
  WAN_SAMPLER_NAME,
  WAN_SCHEDULER,
  WAN_WORKFLOW_VERSION,
  alignDimensionToMultipleOfThirtyTwo,
  alignLengthToWanFrames,
  checkWanWorkflowCompatibility,
  probeComfyUi,
  readComfyUiObjectInfo,
  readComfyUiVersion,
  resolveComfyUiEndpoint,
  resolveComfyUiRoot,
  resolveVideoModelPaths,
  verifyVideoModelFile,
  type ComfyUiProbeResult,
} from '@mig-studio/media-core';
import type { VideoGenerationProfile } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { AssetRepository } from '../assets/asset-repository.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { JobEnqueueResult } from '../jobs/job-service.js';
import type { CompositionRepository } from '../production/composition-repository.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { AppSettingsRepository } from '../settings/app-settings-repository.js';
import type { SceneRepository } from '../episodes/scene-repository.js';
import type {
  VideoModelRecord,
  VideoModelRepository,
} from './video-model-repository.js';
import type {
  VideoVariantRecord,
  VideoVariantRepository,
} from './video-variant-repository.js';

/** Дедлайн ожидания результата генерации видео, миллисекунды. */
export const DEFAULT_VIDEO_GENERATION_TIMEOUT_MS = 60 * 60 * 1000;

/** Префикс имени файла результата внутри temp-каталога попытки. */
export const VIDEO_RESULT_FILE_PREFIX = 'wan-video';

/**
 * Параметры профилей генерации видео.
 *
 * Значения живут в контрактах (`@mig-studio/contracts`): backend вычисляет по
 * ним снимок задачи, а интерфейс показывает пользователю, что он получит.
 * Дублировать эти числа в двух местах нельзя — они разъедутся при первой же
 * калибровке профилей.
 */
export type VideoProfileParameters = VideoGenerationProfileParameters;

/** Параметры профиля `draft`: быстрый предпросмотр. */
export const VIDEO_PROFILE_DRAFT: VideoProfileParameters =
  VIDEO_GENERATION_PROFILE_PARAMETERS.draft;

/** Параметры профиля `production`: официальный workflow Wan 2.2 TI2V-5B. */
export const VIDEO_PROFILE_PRODUCTION: VideoProfileParameters =
  VIDEO_GENERATION_PROFILE_PARAMETERS.production;

/** Постановка задачи генерации видео. */
export interface VideoGenerationJobEnqueuer {
  /**
   * Ставит генерацию видео в очередь.
   *
   * Отдельный метод, а не общий `enqueue`: снимок генерации собирает backend,
   * и клиент не может поставить такую задачу напрямую.
   */
  enqueueVideoGeneration(input: JobCreateRequest): JobEnqueueResult;
  /**
   * Отменяет поставленную генерацию видео.
   *
   * Нужна, если вариант не удалось создать: задача без варианта опубликовала бы
   * клип мимо реестра, и пользователь не увидел бы его в списке.
   */
  cancelVideoGeneration(jobId: string): void;
}

/** Чтение состояния задачи для списка вариантов. */
export interface VideoGenerationJobReader {
  findById(
    executor: TransactionClient,
    jobId: string,
  ): {
    readonly status: string;
    readonly errorCode: string | null;
    readonly errorMessage: string | null;
  } | null;
}

/** Конфигурация локального видеодвижка, вычисленная backend'ом. */
export interface VideoEngineConfiguration {
  /** Сырое значение адреса из настроек или окружения. */
  readonly endpointRaw: string;
  /** Каталог установки ComfyUI; `null` — не задан. */
  readonly root: string | null;
}

/** Зависимости сервиса генерации видео. */
export interface VideoGenerationServiceOptions {
  readonly client: DatabaseClient;
  readonly models: VideoModelRepository;
  readonly variants: VideoVariantRepository;
  readonly scenes: SceneRepository;
  readonly assets: AssetRepository;
  readonly compositions: CompositionRepository;
  readonly projects: ProjectStatusReader;
  readonly settings: AppSettingsRepository;
  readonly jobs: VideoGenerationJobEnqueuer;
  /** Чтение состояния задач для списка вариантов. */
  readonly jobReader: VideoGenerationJobReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора. */
  readonly generateId?: () => string;
  /** Подменяемое окружение: используется в тестах. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Подменяемая проверка локального сервера: используется в тестах. */
  readonly serverProbe?: (endpoint: string) => Promise<ComfyUiProbeResult>;
  /** Подменяемое чтение `/object_info`: используется в тестах. */
  readonly objectInfoReader?: (endpoint: string) => Promise<Record<string, unknown> | null>;
}

/** Сервис локальной генерации видео. */
export interface VideoGenerationService {
  listModels(query: VideoModelListQuery): VideoModelListResponse;
  createModel(input: VideoModelCreateRequest): VideoModelResponse;
  updateModel(modelId: string, input: VideoModelUpdateRequest): VideoModelResponse;
  approveModel(modelId: string): Promise<VideoModelActionResponse>;
  archiveModel(modelId: string): VideoModelActionResponse;
  readStatus(): Promise<VideoEngineStatusResponse>;
  generateVideo(projectId: string, input: VideoGenerationRequest): Promise<VideoGenerationResponse>;
  listVariants(projectId: string, sceneId?: string): VideoVariantListResponse;
  decideVariant(
    projectId: string,
    variantId: string,
    input: VideoVariantDecisionRequest,
  ): VideoVariantResponse;
}

/**
 * Создаёт сервис локальной генерации видео.
 *
 * @param options зависимости сервиса.
 * @param options.client подключение к базе данных.
 * @param options.models порт реестра видеомоделей.
 * @param options.variants порт реестра вариантов видео.
 * @param options.scenes порт таблицы сцен.
 * @param options.assets порт каталога материалов.
 * @param options.compositions порт хранения композиции сцены.
 * @param options.projects порт проектов.
 * @param options.settings порт настроек приложения.
 * @param options.jobs постановка задач генерации.
 * @param options.jobReader чтение состояния задач.
 * @param options.audit журнал действий.
 * @param options.clock источник времени.
 * @param options.generateId подменяемый генератор идентификатора.
 * @param options.env подменяемое окружение.
 * @param options.serverProbe подменяемая проверка сервера.
 * @param options.objectInfoReader подменяемое чтение описания узлов.
 */
export function createVideoGenerationService(
  options: VideoGenerationServiceOptions,
): VideoGenerationService {
  const generateId = options.generateId ?? randomUUID;
  const env = options.env ?? process.env;

  // Результаты проверки целостности запоминаются по пути, размеру и времени
  // изменения файла: полный SHA-256 трёх файлов весом 16,9 ГиБ считается минуты,
  // и повторять его перед каждой генерацией нельзя. Изменившийся файл меняет
  // размер или время изменения, поэтому устаревшая проверка не используется.
  const verifiedFiles = new Map<string, { readonly sizeBytes: number; readonly mtimeMs: number }>();

  /** Читает настройки локальных инструментов. */
  function readToolPaths(): Record<string, string> {
    return (
      withTransaction(options.client, (tx) =>
        options.settings.getJson<Record<string, string>>(tx, 'tool_paths'),
      ) ?? {}
    );
  }

  /** Вычисляет конфигурацию локального видеодвижка. */
  function readConfiguration(): VideoEngineConfiguration {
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
  function resolveEndpoint(configuration: VideoEngineConfiguration): string {
    try {
      return resolveComfyUiEndpoint(configuration.endpointRaw);
    } catch (error: unknown) {
      throw new DomainError('VIDEO_ENDPOINT_NOT_LOCAL', {
        message:
          'Адрес локального видеодвижка должен указывать на эту машину: ' +
          'студия не обращается к облачным сервисам.',
        details: {
          reason: error instanceof Error ? error.message : 'invalid_endpoint',
        },
      });
    }
  }

  /** Возвращает абсолютные пути к файлам набора или `null`. */
  function resolvePaths(record: VideoModelRecord, root: string | null): {
    readonly diffusionModel: string;
    readonly textEncoder: string;
    readonly vae: string;
  } | null {
    return resolveVideoModelPaths(root, {
      diffusionModelFileName: record.diffusionModelFileName,
      textEncoderFileName: record.textEncoderFileName,
      vaeFileName: record.vaeFileName,
    });
  }

  /**
   * Проверяет один файл набора: наличие, размер и целостность.
   *
   * Полный хеш считается только если файл изменился с прошлой проверки.
   */
  async function verifyComponent(
    absolutePath: string,
    expected: { readonly sizeBytes: number; readonly sha256: string },
  ): Promise<VideoModelComponentStatus> {
    let sizeBytes: number;
    let mtimeMs: number;
    try {
      const stats = statSync(absolutePath);
      sizeBytes = stats.size;
      mtimeMs = stats.mtimeMs;
    } catch {
      return 'missing';
    }
    if (sizeBytes !== expected.sizeBytes) {
      return 'corrupt';
    }
    const cached = verifiedFiles.get(absolutePath);
    if (cached !== undefined && cached.sizeBytes === sizeBytes && cached.mtimeMs === mtimeMs) {
      return 'verified';
    }
    const state = await verifyVideoModelFile(absolutePath, expected);
    if (state === 'verified') {
      verifiedFiles.set(absolutePath, { sizeBytes, mtimeMs });
    }
    return state;
  }

  /** Проверяет весь набор файлов модели. */
  async function verifyComponents(
    record: VideoModelRecord,
    root: string | null,
  ): Promise<readonly { readonly kind: string; readonly status: VideoModelComponentStatus }[]> {
    const paths = resolvePaths(record, root);
    if (paths === null || root === null) {
      return [{ kind: 'model', status: 'missing' }];
    }
    const [diffusionModel, textEncoder, vae] = await Promise.all([
      verifyComponent(paths.diffusionModel, {
        sizeBytes: record.diffusionModelSizeBytes,
        sha256: record.diffusionModelSha256,
      }),
      verifyComponent(paths.textEncoder, {
        sizeBytes: record.textEncoderSizeBytes,
        sha256: record.textEncoderSha256,
      }),
      verifyComponent(paths.vae, { sizeBytes: record.vaeSizeBytes, sha256: record.vaeSha256 }),
    ]);
    return [
      { kind: 'diffusion_model', status: diffusionModel },
      { kind: 'text_encoder', status: textEncoder },
      { kind: 'vae', status: vae },
    ];
  }

  /**
   * Вычисляет доступность набора по размеру файлов.
   *
   * Полная проверка хеша выполняется при утверждении модели и перед
   * постановкой генерации: список моделей не должен читать 16,9 ГиБ.
   */
  function readAvailability(record: VideoModelRecord): VideoModelAvailability {
    const configuration = readConfiguration();
    if (configuration.root === null) {
      return 'unknown';
    }
    const paths = resolvePaths(record, configuration.root);
    if (paths === null) {
      return 'missing';
    }
    const checks: readonly { readonly path: string; readonly sizeBytes: number }[] = [
      { path: paths.diffusionModel, sizeBytes: record.diffusionModelSizeBytes },
      { path: paths.textEncoder, sizeBytes: record.textEncoderSizeBytes },
      { path: paths.vae, sizeBytes: record.vaeSizeBytes },
    ];
    let missing = false;
    for (const check of checks) {
      let sizeBytes: number;
      try {
        sizeBytes = statSync(check.path).size;
      } catch {
        missing = true;
        continue;
      }
      if (sizeBytes !== check.sizeBytes) {
        return 'corrupt';
      }
    }
    return missing ? 'missing' : 'available';
  }

  /** Формирует ответ модели. */
  function toResponse(record: VideoModelRecord): VideoModelResponse {
    return {
      id: record.id,
      projectId: record.projectId ?? null,
      name: record.name,
      provider: record.provider,
      version: record.version,
      diffusionModel: {
        fileName: record.diffusionModelFileName,
        sizeBytes: record.diffusionModelSizeBytes,
        sha256: record.diffusionModelSha256,
        status: 'verified',
      },
      textEncoder: {
        fileName: record.textEncoderFileName,
        sizeBytes: record.textEncoderSizeBytes,
        sha256: record.textEncoderSha256,
        status: 'verified',
      },
      vae: {
        fileName: record.vaeFileName,
        sizeBytes: record.vaeSizeBytes,
        sha256: record.vaeSha256,
        status: 'verified',
      },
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
  function assertModelIsUsable(record: VideoModelRecord): void {
    if (record.status !== 'approved') {
      throw new DomainError('VIDEO_MODEL_NOT_APPROVED', {
        message: 'Видеомодель не утверждена: подтвердите карточку модели.',
        details: { modelId: record.id, status: record.status },
      });
    }
    if (record.commercialUseStatus !== 'approved') {
      throw new DomainError('VIDEO_MODEL_LICENSE_RESTRICTED', {
        message: 'Лицензия видеомодели не разрешает использование результата.',
        details: {
          modelId: record.id,
          licenseId: record.licenseId,
          commercialUseStatus: record.commercialUseStatus,
        },
      });
    }
  }

  /** Проверяет, что локальный сервер отвечает. */
  async function assertServerIsReachable(endpoint: string): Promise<void> {
    const probe = options.serverProbe ?? probeComfyUi;
    const result = await probe(endpoint);
    if (!result.available) {
      throw new DomainError('VIDEO_ENDPOINT_UNAVAILABLE', {
        message: 'Локальный видеодвижок не отвечает.',
        details: { reason: result.reason ?? 'not_reachable' },
      });
    }
  }

  /** Проверяет, что установленный ComfyUI умеет нужный workflow. */
  async function assertWorkflowIsSupported(endpoint: string): Promise<void> {
    const reader = options.objectInfoReader ?? readComfyUiObjectInfo;
    const objectInfo = await reader(endpoint);
    if (objectInfo === null) {
      throw new DomainError('VIDEO_WORKFLOW_UNAVAILABLE', {
        message: 'Не удалось прочитать список узлов локального видеодвижка.',
        details: { reason: 'object_info_unreadable' },
      });
    }
    const compatibility = checkWanWorkflowCompatibility(objectInfo);
    if (!compatibility.supported) {
      throw new DomainError('VIDEO_WORKFLOW_UNAVAILABLE', {
        message: 'Установленная версия ComfyUI не поддерживает нужный workflow.',
        details: { missingNodes: [...compatibility.missingNodes] },
      });
    }
  }

  /** Вычисляет параметры генерации по профилю и запросу. */
  function resolveParameters(
    profile: VideoGenerationProfile,
    input: VideoGenerationRequest,
  ): VideoProfileParameters {
    if (profile === 'draft') {
      return VIDEO_PROFILE_DRAFT;
    }
    if (profile === 'production') {
      return VIDEO_PROFILE_PRODUCTION;
    }
    const width = alignDimensionToMultipleOfThirtyTwo(input.width ?? VIDEO_PROFILE_PRODUCTION.width);
    const height = alignDimensionToMultipleOfThirtyTwo(
      input.height ?? VIDEO_PROFILE_PRODUCTION.height,
    );
    const fps = input.fps ?? VIDEO_PROFILE_PRODUCTION.fps;
    const durationSeconds = input.durationSeconds ?? 5;
    const length = alignLengthToWanFrames(Math.round(fps * durationSeconds) + 1);
    return {
      width,
      height,
      length,
      fps,
      steps: input.steps ?? VIDEO_PROFILE_PRODUCTION.steps,
      cfg: input.cfg ?? VIDEO_PROFILE_PRODUCTION.cfg,
    };
  }

  /**
   * Находит ключевой кадр режима `i2v`.
   *
   * Ключевой кадр — фон композиции сцены: клип продолжает то, что уже собрано
   * в кадре, а не случайную картинку. Клиент может подтвердить выбор, но не
   * подменить его.
   */
  function resolveKeyframe(
    projectId: string,
    sceneId: string,
    requestedAssetId: string | null,
  ): { readonly assetId: string; readonly fileName: string; readonly storedPath: string } {
    const composition = withTransaction(options.client, (tx) =>
      options.compositions.read(tx, sceneId),
    );
    const background = composition?.layers.find((layer) => layer.kind === 'background') ?? null;
    const backgroundAssetId = background?.assetId ?? null;
    if (backgroundAssetId === null) {
      throw new DomainError('VIDEO_KEYFRAME_MISSING', {
        message: 'В композиции сцены нет фонового слоя: ключевой кадр не определён.',
        details: { sceneId },
      });
    }
    if (requestedAssetId !== null && requestedAssetId !== backgroundAssetId) {
      throw new DomainError('VIDEO_KEYFRAME_MISMATCH', {
        message: 'Ключевой кадр должен совпадать с фоном композиции сцены.',
        details: { sceneId, expectedAssetId: backgroundAssetId },
      });
    }
    const asset = withTransaction(options.client, (tx) =>
      options.assets.findById(tx, backgroundAssetId),
    );
    if (asset === null) {
      throw new DomainError('VIDEO_KEYFRAME_MISSING', {
        message: 'Фон композиции сцены не найден в каталоге материалов.',
        details: { sceneId, assetId: backgroundAssetId },
      });
    }
    if (asset.projectId !== projectId) {
      throw new DomainError('CROSS_PROJECT_REFERENCE', {
        details: { assetId: asset.id },
      });
    }
    if (asset.status === 'archived') {
      throw new DomainError('VIDEO_KEYFRAME_ARCHIVED', {
        message: 'Фон композиции сцены архивирован: генерация по нему невозможна.',
        details: { assetId: asset.id },
      });
    }
    if (!asset.mimeType.startsWith('image/')) {
      throw new DomainError('VIDEO_KEYFRAME_NOT_IMAGE', {
        message: 'Ключевым кадром может быть только изображение.',
        details: { assetId: asset.id, mimeType: asset.mimeType },
      });
    }
    return {
      assetId: asset.id,
      fileName: asset.storedPath.split('/').at(-1) ?? `${asset.id}.png`,
      storedPath: asset.storedPath,
    };
  }

  /** Формирует ответ варианта видео. */
  function toVariantResponse(
    record: VideoVariantRecord,
    job: { readonly status: string; readonly errorCode: string | null; readonly errorMessage: string | null } | null,
    modelName: string,
  ): VideoVariantResponse {
    return {
      id: record.id,
      projectId: record.projectId,
      sceneId: record.sceneId,
      jobId: record.jobId,
      modelId: record.modelId,
      modelName,
      mode: record.mode,
      profile: record.profile,
      prompt: record.prompt,
      negativePrompt: record.negativePrompt,
      width: record.width,
      height: record.height,
      length: record.length,
      fps: record.fps,
      durationSeconds: record.durationMs / 1000,
      seed: record.seed,
      steps: record.steps,
      cfg: record.cfg,
      decision: record.decision,
      assetId: record.assetId,
      jobStatus: job?.status ?? 'unknown',
      errorCode: job?.errorCode ?? null,
      errorMessage: job?.errorMessage ?? null,
      createdAt: toIsoTimestamp(record.createdAt),
      updatedAt: toIsoTimestamp(record.updatedAt),
    };
  }

  return {
    listModels(query: VideoModelListQuery): VideoModelListResponse {
      const projectId = query.projectId;
      if (projectId !== undefined) {
        withTransaction(options.client, (tx) => {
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

    createModel(input: VideoModelCreateRequest): VideoModelResponse {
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
            diffusionModelFileName: input.diffusionModel.fileName,
            diffusionModelSizeBytes: input.diffusionModel.sizeBytes,
            diffusionModelSha256: input.diffusionModel.sha256,
            textEncoderFileName: input.textEncoder.fileName,
            textEncoderSizeBytes: input.textEncoder.sizeBytes,
            textEncoderSha256: input.textEncoder.sha256,
            vaeFileName: input.vae.fileName,
            vaeSizeBytes: input.vae.sizeBytes,
            vaeSha256: input.vae.sha256,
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
              action: 'video_model.created',
              entityType: 'video_model',
              entityId: id,
              summary: 'Видеомодель зарегистрирована',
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
            throw new DomainError('VIDEO_MODEL_NOT_FOUND');
          }
          return toResponse(record);
        });
      } catch (error: unknown) {
        if (isUniqueViolation(error)) {
          throw new DomainError('DOMAIN_VALIDATION_FAILED', {
            message: 'Видеомодель с таким именем и версией уже зарегистрирована.',
            details: { issues: [{ path: 'name', message: 'Имя и версия уже заняты.' }] },
          });
        }
        throw error;
      }
    },

    updateModel(modelId: string, input: VideoModelUpdateRequest): VideoModelResponse {
      const now = options.clock.now();
      try {
        return withTransaction(options.client, (tx) => {
          const existing = options.models.findById(tx, modelId);
          if (existing === null) {
            throw new DomainError('VIDEO_MODEL_NOT_FOUND');
          }
          if (existing.projectId !== null) {
            requireActiveProject(options.projects, tx, existing.projectId);
          }
          options.models.update(tx, modelId, {
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.version === undefined ? {} : { version: input.version }),
            ...(input.diffusionModel === undefined
              ? {}
              : {
                  diffusionModelFileName: input.diffusionModel.fileName,
                  diffusionModelSizeBytes: input.diffusionModel.sizeBytes,
                  diffusionModelSha256: input.diffusionModel.sha256,
                }),
            ...(input.textEncoder === undefined
              ? {}
              : {
                  textEncoderFileName: input.textEncoder.fileName,
                  textEncoderSizeBytes: input.textEncoder.sizeBytes,
                  textEncoderSha256: input.textEncoder.sha256,
                }),
            ...(input.vae === undefined
              ? {}
              : {
                  vaeFileName: input.vae.fileName,
                  vaeSizeBytes: input.vae.sizeBytes,
                  vaeSha256: input.vae.sha256,
                }),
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
              action: 'video_model.updated',
              entityType: 'video_model',
              entityId: modelId,
              summary: 'Видеомодель обновлена',
              details: { fields: Object.keys(input) },
            },
            tx,
          );
          const updated = options.models.findById(tx, modelId);
          if (updated === null) {
            throw new DomainError('VIDEO_MODEL_NOT_FOUND');
          }
          return toResponse(updated);
        });
      } catch (error: unknown) {
        if (isUniqueViolation(error)) {
          throw new DomainError('DOMAIN_VALIDATION_FAILED', {
            message: 'Видеомодель с таким именем и версией уже зарегистрирована.',
            details: { issues: [{ path: 'name', message: 'Имя и версия уже заняты.' }] },
          });
        }
        throw error;
      }
    },

    async approveModel(modelId: string): Promise<VideoModelActionResponse> {
      const configuration = readConfiguration();
      const record = withTransaction(options.client, (tx) => {
        const existing = options.models.findById(tx, modelId);
        if (existing === null) {
          throw new DomainError('VIDEO_MODEL_NOT_FOUND');
        }
        if (existing.projectId !== null) {
          requireActiveProject(options.projects, tx, existing.projectId);
        }
        return existing;
      });

      if (configuration.root === null) {
        throw new DomainError('VIDEO_MODEL_ROOT_NOT_CONFIGURED', {
          message: 'Каталог установки ComfyUI не задан: проверять файлы модели негде.',
          details: { modelId },
        });
      }

      const components = await verifyComponents(record, configuration.root);
      const broken = components.filter((component) => component.status !== 'verified');
      if (broken.length > 0) {
        throw new DomainError('VIDEO_MODEL_FILES_INVALID', {
          message: 'Файлы видеомодели не прошли проверку: модель нельзя утвердить.',
          details: { modelId, components: broken },
        });
      }

      return withTransaction(options.client, (tx) => {
        options.models.update(tx, modelId, { status: 'approved', updatedAt: options.clock.now() });
        options.audit.record(
          {
            ...(record.projectId === null ? {} : { projectId: record.projectId }),
            actor: 'local_user',
            action: 'video_model.approved',
            entityType: 'video_model',
            entityId: modelId,
            summary: 'Видеомодель утверждена',
            details: { licenseId: record.licenseId },
          },
          tx,
        );
        return { id: modelId, status: 'approved' };
      });
    },

    archiveModel(modelId: string): VideoModelActionResponse {
      return withTransaction(options.client, (tx) => {
        const existing = options.models.findById(tx, modelId);
        if (existing === null) {
          throw new DomainError('VIDEO_MODEL_NOT_FOUND');
        }
        if (existing.projectId !== null) {
          requireActiveProject(options.projects, tx, existing.projectId);
        }
        options.models.update(tx, modelId, { status: 'archived', updatedAt: options.clock.now() });
        options.audit.record(
          {
            ...(existing.projectId === null ? {} : { projectId: existing.projectId }),
            actor: 'local_user',
            action: 'video_model.archived',
            entityType: 'video_model',
            entityId: modelId,
            summary: 'Видеомодель архивирована',
            details: {},
          },
          tx,
        );
        return { id: modelId, status: 'archived' };
      });
    },

    async readStatus(): Promise<VideoEngineStatusResponse> {
      const configuration = readConfiguration();
      const endpoint = resolveEndpoint(configuration);
      const probe = options.serverProbe ?? probeComfyUi;
      const result = await probe(endpoint);
      const reader = options.objectInfoReader ?? readComfyUiObjectInfo;
      const objectInfo = result.available ? await reader(endpoint) : null;
      const compatibility =
        objectInfo === null
          ? { supported: false, missingNodes: [] as readonly string[] }
          : checkWanWorkflowCompatibility(objectInfo);
      return {
        available: result.available,
        endpoint,
        version: readComfyUiVersion(configuration.root),
        reason: result.available
          ? objectInfo === null
            ? 'object_info_unreadable'
            : null
          : (result.reason ?? 'not_reachable'),
        rootConfigured: configuration.root !== null,
        workflowSupported: compatibility.supported,
        missingNodes: [...compatibility.missingNodes],
        workflowVersion: WAN_WORKFLOW_VERSION,
        checkedAt: toIsoTimestamp(options.clock.now()),
      };
    },

    async generateVideo(
      projectId: string,
      input: VideoGenerationRequest,
    ): Promise<VideoGenerationResponse> {
      const configuration = readConfiguration();
      const endpoint = resolveEndpoint(configuration);

      const model = withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const record = options.models.findById(tx, input.modelId);
        if (record === null) {
          throw new DomainError('VIDEO_MODEL_NOT_FOUND', { details: { modelId: input.modelId } });
        }
        if (record.projectId !== null && record.projectId !== projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE', { details: { modelId: record.id } });
        }
        assertModelIsUsable(record);
        const scene = options.scenes.findById(tx, input.sceneId);
        if (scene === null) {
          throw new DomainError('SCENE_NOT_FOUND', { details: { sceneId: input.sceneId } });
        }
        if (scene.projectId !== projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE', { details: { sceneId: scene.id } });
        }
        return record;
      });

      // Готовность модели считает сама студия: недокачанный файл ComfyUI
      // принимает в очередь и падает уже на середине генерации.
      if (configuration.root === null) {
        throw new DomainError('VIDEO_MODEL_ROOT_NOT_CONFIGURED', {
          message: 'Каталог установки ComfyUI не задан: проверить модель негде.',
          details: { modelId: model.id },
        });
      }
      const components = await verifyComponents(model, configuration.root);
      const broken = components.filter((component) => component.status !== 'verified');
      if (broken.length > 0) {
        throw new DomainError('VIDEO_MODEL_FILES_INVALID', {
          message: 'Файлы видеомодели не прошли проверку: генерация не поставлена.',
          details: { modelId: model.id, components: broken },
        });
      }

      await assertServerIsReachable(endpoint);
      await assertWorkflowIsSupported(endpoint);

      const keyframe =
        input.mode === 'i2v'
          ? resolveKeyframe(projectId, input.sceneId, input.keyframeAssetId)
          : null;
      if (input.mode === 't2v' && input.keyframeAssetId !== null) {
        throw new DomainError('DOMAIN_VALIDATION_FAILED', {
          message: 'В режиме генерации по тексту ключевой кадр не используется.',
          details: {
            issues: [{ path: 'keyframeAssetId', message: 'Поле недопустимо для режима t2v.' }],
          },
        });
      }

      const parameters = resolveParameters(input.profile, input);
      const seed = input.seed ?? Math.floor(Math.random() * 4_294_967_296);
      const durationMs = Math.round((parameters.length / parameters.fps) * 1000);

      const snapshot: VideoGenerationSnapshot = {
        version: 1,
        workflowVersion: WAN_WORKFLOW_VERSION,
        projectId,
        sceneId: input.sceneId,
        endpoint,
        modelId: model.id,
        modelName: model.name,
        modelVersion: model.version,
        diffusionModelFileName: model.diffusionModelFileName,
        textEncoderFileName: model.textEncoderFileName,
        vaeFileName: model.vaeFileName,
        licenseId: model.licenseId,
        licenseSummary: model.licenseSummary,
        commercialUseStatus: model.commercialUseStatus,
        mode: input.mode,
        prompt: input.prompt,
        negativePrompt: input.negativePrompt,
        width: parameters.width,
        height: parameters.height,
        length: parameters.length,
        fps: parameters.fps,
        steps: parameters.steps,
        cfg: parameters.cfg,
        seed,
        samplerName: WAN_SAMPLER_NAME,
        scheduler: WAN_SCHEDULER,
        shift: WAN_MODEL_SAMPLING_SHIFT,
        keyframe:
          keyframe === null
            ? null
            : {
                assetId: keyframe.assetId,
                fileName: keyframe.fileName,
                storedPath: keyframe.storedPath,
              },
        filePrefix: VIDEO_RESULT_FILE_PREFIX,
        timeoutMs: DEFAULT_VIDEO_GENERATION_TIMEOUT_MS,
      };

      const enqueued = options.jobs.enqueueVideoGeneration({
        type: 'generate_video',
        projectId,
        sceneId: input.sceneId,
        // Одна автоматическая повторная попытка: падение worker'а или перезапуск
        // локального движка посреди тяжёлой генерации не должны оставлять
        // пользователя без результата. Детерминированные отказы (нехватка VRAM,
        // отклонённый workflow) видны сразу, и повтор их не скрывает.
        maxAttempts: 2,
        payload: { ...snapshot },
      });

      const variantId = generateId();
      try {
        withTransaction(options.client, (tx) => {
          options.variants.insert(tx, {
            id: variantId,
            projectId,
            sceneId: input.sceneId,
            jobId: enqueued.job.id,
            modelId: model.id,
            mode: input.mode,
            profile: input.profile,
            prompt: input.prompt,
            negativePrompt: input.negativePrompt,
            width: parameters.width,
            height: parameters.height,
            length: parameters.length,
            fps: parameters.fps,
            durationMs,
            seed,
            steps: parameters.steps,
            cfg: parameters.cfg,
            decision: 'pending',
            assetId: null,
            createdAt: options.clock.now(),
            updatedAt: options.clock.now(),
          });
          options.audit.record(
            {
              projectId,
              actor: 'local_user',
              action: 'video.generation_requested',
              entityType: 'video_variant',
              entityId: variantId,
              summary: 'Генерация видео поставлена в очередь',
              details: {
                jobId: enqueued.job.id,
                modelId: model.id,
                mode: input.mode,
                profile: input.profile,
                width: parameters.width,
                height: parameters.height,
                seed,
              },
            },
            tx,
          );
        });
      } catch (error: unknown) {
        // Вариант не создан — задача осталась бы без следа в реестре. Отменяем
        // её, чтобы результат не опубликовался мимо варианта.
        options.jobs.cancelVideoGeneration(enqueued.job.id);
        throw error;
      }

      return {
        jobId: enqueued.job.id,
        status: enqueued.job.status,
        variantId,
        width: parameters.width,
        height: parameters.height,
        length: parameters.length,
        fps: parameters.fps,
        durationSeconds: durationMs / 1000,
        seed,
        profile: input.profile,
        mode: input.mode,
      };
    },

    listVariants(projectId: string, sceneId?: string): VideoVariantListResponse {
      withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
      });
      const items = withTransaction(options.client, (tx) => {
        const records = options.variants.list(tx, {
          projectId,
          ...(sceneId === undefined ? {} : { sceneId }),
        });
        const result: VideoVariantResponse[] = [];
        for (const record of records) {
          const model = options.models.findById(tx, record.modelId);
          const job = options.jobReader.findById(tx, record.jobId);
          result.push(toVariantResponse(record, job, model?.name ?? record.modelId));
        }
        return result;
      });
      return { items };
    },

    decideVariant(
      projectId: string,
      variantId: string,
      input: VideoVariantDecisionRequest,
    ): VideoVariantResponse {
      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const record = options.variants.findById(tx, variantId);
        if (record === null) {
          throw new DomainError('VIDEO_VARIANT_NOT_FOUND', { details: { variantId } });
        }
        if (record.projectId !== projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE', { details: { variantId } });
        }
        options.variants.update(tx, variantId, {
          decision: input.decision,
          updatedAt: options.clock.now(),
        });
        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: `video.variant_${input.decision}`,
            entityType: 'video_variant',
            entityId: variantId,
            summary:
              input.decision === 'accepted'
                ? 'Вариант видео принят'
                : 'Вариант видео отклонён',
            details: { jobId: record.jobId },
          },
          tx,
        );
        const updated = options.variants.findById(tx, variantId);
        if (updated === null) {
          throw new DomainError('VIDEO_VARIANT_NOT_FOUND');
        }
        const model = options.models.findById(tx, updated.modelId);
        const job = options.jobReader.findById(tx, updated.jobId);
        return toVariantResponse(updated, job, model?.name ?? updated.modelId);
      });
    },
  };
}

/** Читает первое непустое значение. */
function readNonEmpty(value: string | undefined | null): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Проверяет, что ошибка — нарушение уникальности SQLite. */
function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return /UNIQUE constraint failed/iu.test(error.message);
}

/** Путь к файлу результата относительно корня storage. */
export function videoResultStoredPath(jobId: string): string {
  return join('renders', jobId, `${VIDEO_RESULT_FILE_PREFIX}.mp4`);
}
