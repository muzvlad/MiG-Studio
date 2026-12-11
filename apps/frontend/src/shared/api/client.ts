/**
 * Типизированный клиент API студии.
 *
 * Клиент построен на контрактах из `@mig-studio/contracts`: ответы разбираются
 * той же Zod-схемой, которую использует backend, поэтому интерфейс не может
 * молча разойтись с сервером по форме данных. Отказы приводятся к `ApiError`
 * (§6.3): код, безопасное сообщение и детали.
 *
 * Изменяющие методы всегда отправляют заголовок `X-Mig-Request: 1` — без него
 * perimeter отклоняет запрос (`docs/ARCHITECTURE.md` §14.1.1). Навигационные
 * form POST не используются: интерфейс работает через `fetch`.
 */
import {
  assetImportLimitsSchema,
  assetImportResponseSchema,
  assetListResponseSchema,
  assetResponseSchema,
  bibleResponseSchema,
  canonicalAssetListResponseSchema,
  canonicalAssetResponseSchema,
  canonicalVersionActionResponseSchema,
  characterListResponseSchema,
  characterResponseSchema,
  deletionActionResponseSchema,
  deletionCleanupResponseSchema,
  deletionOperationDetailResponseSchema,
  deletionOperationListResponseSchema,
  dashboardResponseSchema,
  episodeListResponseSchema,
  episodeResponseSchema,
  healthResponseSchema,
  jobAttemptListResponseSchema,
  jobLogListResponseSchema,
  jobListResponseSchema,
  jobResponseSchema,
  outputProfileListResponseSchema,
  outputProfileResponseSchema,
  projectListResponseSchema,
  projectResponseSchema,
  productionEnginesResponseSchema,
  productionSettingsResponseSchema,
  sceneCanonicalReferenceListResponseSchema,
  sceneCanonicalReferenceResponseSchema,
  sceneCharacterListResponseSchema,
  sceneCompositionResponseSchema,
  sceneDialogueVoiceResponseSchema,
  sceneListResponseSchema,
  sceneRenderResponseSchema,
  sceneResponseSchema,
  storageDiagnosticsResponseSchema,
  versionResponseSchema,
  integrationListResponseSchema,
  voiceModelListResponseSchema,
  voiceModelResponseSchema,
  type AssetImportLimits,
  type AssetImportResponse,
  type AssetResponse,
  type AssetSceneLinkRequest,
  type AssetUpdateRequest,
  type BibleResponse,
  type CanonicalAssetResponse,
  type CanonicalVersionActionResponse,
  type CanonicalVersionCreateRequest,
  type CanonicalVersionDecisionRequest,
  type CharacterCreateRequest,
  type CharacterResponse,
  type CharacterUpdateRequest,
  type DashboardResponse,
  type DeletionActionResponse,
  type DeletionCleanupResponse,
  type DeletionOperationDetailResponse,
  type DeletionOperationResponse,
  type EpisodeCreateRequest,
  type EpisodeResponse,
  type EpisodeUpdateRequest,
  type HealthResponse,
  type JobAttemptResponse,
  type JobCreateRequest,
  type JobLogResponse,
  type JobResponse,
  type OutputProfileCreateRequest,
  type OutputProfileResponse,
  type OutputProfileUpdateRequest,
  type ProjectCreateRequest,
  type ProjectResponse,
  type ProjectUpdateRequest,
  type ProductionEnginesResponse,
  type ProductionSettingsResponse,
  type ProductionSettingsUpdateRequest,
  type SceneCanonicalReferenceCreateRequest,
  type SceneCanonicalReferenceResponse,
  type SceneCharacterResponse,
  type SceneCompositionResponse,
  type SceneCompositionUpdateRequest,
  type SceneCreateRequest,
  type SceneDialogueVoiceResponse,
  type SceneRenderResponse,
  type SceneResponse,
  type SceneUpdateRequest,
  type StorageDiagnosticsResponse,
  type VersionResponse,
  type IntegrationStatusResponse,
  type VoiceModelResponse,
  type VoiceModelCreateRequest,
  type VoiceModelUpdateRequest,
} from '@mig-studio/contracts';
import { z } from 'zod';

import { ApiError, CONTRACT_MISMATCH_CODE, parseErrorResponse, toApiError } from './errors';

export interface ApiClientOptions {
  /** Базовый URL API. Пустая строка — same-origin. */
  readonly baseUrl: string;
  /** Подменяемая реализация `fetch` для тестов. */
  readonly fetchImpl?: typeof fetch;
}

/** Фильтр списка задач. */
export interface JobListFilter {
  readonly projectId?: string;
  readonly status?: string;
  readonly type?: string;
  readonly limit?: number;
}

/** Фильтр каталога ассетов. */
export interface AssetListFilter {
  readonly category?: string;
  readonly status?: string;
  readonly episodeId?: string;
  readonly search?: string;
  /** Максимальное число ассетов в одном ответе. */
  readonly limit?: number;
  /** Число пропускаемых ассетов. */
  readonly offset?: number;
}

/** Параметры импорта ассетов. */
export interface AssetImportOptions {
  readonly files: readonly File[];
  readonly category?: string;
  readonly episodeId?: string;
  readonly description?: string;
}

/** Клиент API студии. */
export interface ApiClient {
  getHealth(signal?: AbortSignal): Promise<HealthResponse>;
  getVersion(signal?: AbortSignal): Promise<VersionResponse>;

  listProjects(signal?: AbortSignal): Promise<ProjectResponse[]>;
  createProject(input: ProjectCreateRequest): Promise<ProjectResponse>;
  getProject(projectId: string, signal?: AbortSignal): Promise<ProjectResponse>;
  updateProject(projectId: string, input: ProjectUpdateRequest): Promise<ProjectResponse>;
  archiveProject(projectId: string): Promise<ProjectResponse>;
  unarchiveProject(projectId: string): Promise<ProjectResponse>;

  /** Обзор производства: проект, эпизоды, изменения, задачи, инструменты. */
  getDashboard(projectId: string | null, signal?: AbortSignal): Promise<DashboardResponse>;

  getBible(projectId: string, signal?: AbortSignal): Promise<BibleResponse>;
  updateBible(
    projectId: string,
    input: {
      readonly visualStyle?: Readonly<Record<string, unknown>>;
      readonly scriptRules?: Readonly<Record<string, unknown>>;
      readonly metadata?: Readonly<Record<string, unknown>>;
    },
  ): Promise<BibleResponse>;
  getProductionSettings(projectId: string, signal?: AbortSignal): Promise<ProductionSettingsResponse>;
  updateProductionSettings(
    projectId: string,
    input: ProductionSettingsUpdateRequest,
  ): Promise<ProductionSettingsResponse>;
  listOutputProfiles(projectId: string, signal?: AbortSignal): Promise<OutputProfileResponse[]>;
  createOutputProfile(
    projectId: string,
    input: OutputProfileCreateRequest,
  ): Promise<OutputProfileResponse>;
  updateOutputProfile(
    projectId: string,
    profileId: string,
    input: OutputProfileUpdateRequest,
  ): Promise<OutputProfileResponse>;
  archiveOutputProfile(projectId: string, profileId: string): Promise<OutputProfileResponse>;

  listEpisodes(projectId: string, signal?: AbortSignal): Promise<EpisodeResponse[]>;
  createEpisode(projectId: string, input: EpisodeCreateRequest): Promise<EpisodeResponse>;
  getEpisode(episodeId: string, signal?: AbortSignal): Promise<EpisodeResponse>;
  updateEpisode(episodeId: string, input: EpisodeUpdateRequest): Promise<EpisodeResponse>;
  archiveEpisode(episodeId: string): Promise<EpisodeResponse>;
  deleteEpisode(episodeId: string): Promise<void>;

  listScenes(episodeId: string, signal?: AbortSignal): Promise<SceneResponse[]>;
  createScene(episodeId: string, input: SceneCreateRequest): Promise<SceneResponse>;
  getScene(sceneId: string, signal?: AbortSignal): Promise<SceneResponse>;
  updateScene(sceneId: string, input: SceneUpdateRequest): Promise<SceneResponse>;
  deleteScene(sceneId: string): Promise<void>;

  /** Персонажи, участвующие в сцене. */
  listSceneCharacters(sceneId: string, signal?: AbortSignal): Promise<SceneCharacterResponse[]>;

  /** Привязки сцены к точной канонической версии. */
  listSceneCanonicalReferences(
    sceneId: string,
    signal?: AbortSignal,
  ): Promise<SceneCanonicalReferenceResponse[]>;
  /** Привязывает персонажа сцены к утверждённой канонической версии. */
  bindSceneCanonicalVersion(
    sceneId: string,
    input: SceneCanonicalReferenceCreateRequest,
  ): Promise<SceneCanonicalReferenceResponse>;
  /** Связывает персонажа со сценой. */
  linkSceneCharacter(sceneId: string, characterId: string): Promise<void>;

  /** Снимает привязку персонажа сцены к канонической версии. */
  unbindSceneCanonicalVersion(
    sceneId: string,
    characterId: string,
    role: string,
  ): Promise<void>;

  /** Композиция сцены: слои, размещение и реплики. */
  getSceneComposition(sceneId: string, signal?: AbortSignal): Promise<SceneCompositionResponse>;
  /** Сохраняет композицию сцены. */
  updateSceneComposition(
    sceneId: string,
    input: SceneCompositionUpdateRequest,
  ): Promise<SceneCompositionResponse>;
  /** Генерирует локальный голос реплики. */
  generateSceneVoice(
    sceneId: string,
    lineId: string,
    input: { readonly voiceModelId?: string; readonly text?: string },
  ): Promise<SceneDialogueVoiceResponse>;
  /** Ставит рендер сцены в очередь. */
  renderScene(
    sceneId: string,
    input: { readonly outputProfileId?: string; readonly durationSeconds?: number },
  ): Promise<SceneRenderResponse>;
  /** Состояние локальных движков производства. */
  getProductionEngines(signal?: AbortSignal): Promise<ProductionEnginesResponse>;
  /** Проверяет локальные движки производства заново. */
  refreshProductionEngines(signal?: AbortSignal): Promise<ProductionEnginesResponse>;
  /** Адрес файла результата задачи для просмотра и скачивания. */
  getJobResultUrl(jobId: string, fileName: string): string;

  listCharacters(projectId: string, signal?: AbortSignal): Promise<CharacterResponse[]>;
  createCharacter(projectId: string, input: CharacterCreateRequest): Promise<CharacterResponse>;
  updateCharacter(characterId: string, input: CharacterUpdateRequest): Promise<CharacterResponse>;

  listAssets(projectId: string, filter?: AssetListFilter, signal?: AbortSignal): Promise<AssetResponse[]>;
  importAssets(projectId: string, options: AssetImportOptions): Promise<AssetImportResponse>;
  getAsset(assetId: string, signal?: AbortSignal): Promise<AssetResponse>;
  updateAsset(assetId: string, input: AssetUpdateRequest): Promise<AssetResponse>;
  archiveAsset(assetId: string): Promise<AssetResponse>;
  linkAssetScene(assetId: string, input: AssetSceneLinkRequest): Promise<AssetResponse>;
  unlinkAssetScene(assetId: string, sceneId: string): Promise<AssetResponse>;
  deleteAsset(assetId: string): Promise<void>;
  getAssetImportLimits(signal?: AbortSignal): Promise<AssetImportLimits>;

  listCanonicalAssets(projectId: string, signal?: AbortSignal): Promise<CanonicalAssetResponse[]>;
  getCanonicalAsset(canonicalAssetId: string, signal?: AbortSignal): Promise<CanonicalAssetResponse>;
  createCanonicalVersion(
    projectId: string,
    characterId: string,
    input: CanonicalVersionCreateRequest,
  ): Promise<CanonicalAssetResponse>;
  submitCanonicalVersion(
    canonicalAssetId: string,
    versionId: string,
  ): Promise<CanonicalVersionActionResponse>;
  approveCanonicalVersion(
    canonicalAssetId: string,
    versionId: string,
    input: CanonicalVersionDecisionRequest,
  ): Promise<CanonicalVersionActionResponse>;
  rejectCanonicalVersion(
    canonicalAssetId: string,
    versionId: string,
    input: CanonicalVersionDecisionRequest,
  ): Promise<CanonicalVersionActionResponse>;
  archiveCanonicalVersion(
    canonicalAssetId: string,
    versionId: string,
  ): Promise<CanonicalVersionActionResponse>;
  restoreCanonicalVersion(
    canonicalAssetId: string,
    versionId: string,
  ): Promise<CanonicalVersionActionResponse>;

  listDeletionOperations(signal?: AbortSignal): Promise<DeletionOperationResponse[]>;
  getDeletionOperation(operationId: string, signal?: AbortSignal): Promise<DeletionOperationDetailResponse>;
  restoreDeletionOperation(operationId: string): Promise<DeletionActionResponse>;
  purgeDeletionOperation(operationId: string): Promise<DeletionActionResponse>;
  cleanupDeletionOperations(): Promise<DeletionCleanupResponse>;
  getStorageDiagnostics(signal?: AbortSignal): Promise<StorageDiagnosticsResponse>;

  enqueueJob(input: JobCreateRequest): Promise<JobResponse>;
  listJobs(filter?: JobListFilter, signal?: AbortSignal): Promise<JobResponse[]>;
  getJob(jobId: string, signal?: AbortSignal): Promise<JobResponse>;
  listJobLogs(jobId: string, signal?: AbortSignal): Promise<JobLogResponse[]>;
  listJobAttempts(jobId: string, signal?: AbortSignal): Promise<JobAttemptResponse[]>;
  cancelJob(jobId: string): Promise<JobResponse>;

  listIntegrations(signal?: AbortSignal): Promise<IntegrationStatusResponse[]>;
  refreshIntegrations(keys?: string[]): Promise<IntegrationStatusResponse[]>;
  listVoiceModels(query?: { projectId?: string; includeGlobal?: boolean; status?: string }, signal?: AbortSignal): Promise<VoiceModelResponse[]>;
  createVoiceModel(input: VoiceModelCreateRequest): Promise<VoiceModelResponse>;
  updateVoiceModel(voiceId: string, input: VoiceModelUpdateRequest): Promise<VoiceModelResponse>;
}

/** Создаёт клиент API. */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  async function request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (method !== 'GET') {
      headers['x-mig-request'] = '1';
    }
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }

    const request: RequestInit = { method, headers };
    if (body !== undefined) {
      request.body = JSON.stringify(body);
    }
    if (signal !== undefined) {
      request.signal = signal;
    }

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, request);
    } catch (error: unknown) {
      throw toApiError(error);
    }

    const payload = await readPayload(response);

    if (!response.ok) {
      throw parseErrorResponse(response.status, payload);
    }

    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError({
        code: CONTRACT_MISMATCH_CODE,
        message: 'Ответ сервера не соответствует контракту API.',
        status: response.status,
      });
    }
    return parsed.data;
  }

  /**
   * Отправляет файлы на импорт.
   *
   * Тело уходит multipart-потоком: браузер сам собирает `FormData`, поэтому
   * заголовок `content-type` с границей не выставляется вручную. Параметры
   * импорта передаются в query-строке — их порядок не зависит от файлов.
   */
  async function uploadAssets(
    projectId: string,
    options: AssetImportOptions,
  ): Promise<AssetImportResponse> {
    const form = new FormData();
    for (const file of options.files) {
      form.append('file', file, file.name);
    }

    const params = new URLSearchParams();
    if (options.category !== undefined && options.category !== '') {
      params.set('category', options.category);
    }
    if (options.episodeId !== undefined && options.episodeId !== '') {
      params.set('episodeId', options.episodeId);
    }
    if (options.description !== undefined && options.description !== '') {
      params.set('description', options.description);
    }
    const query = params.toString();

    const init: RequestInit = {
      method: 'POST',
      headers: { accept: 'application/json', 'x-mig-request': '1' },
      body: form,
    };

    let response: Response;
    try {
      response = await fetchImpl(
        `${baseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/assets/import${
          query === '' ? '' : `?${query}`
        }`,
        init,
      );
    } catch (error: unknown) {
      throw toApiError(error);
    }

    const payload = await readPayload(response);
    if (!response.ok) {
      throw parseErrorResponse(response.status, payload);
    }

    const parsed = assetImportResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError({
        code: CONTRACT_MISMATCH_CODE,
        message: 'Ответ сервера не соответствует контракту API.',
        status: response.status,
      });
    }
    return parsed.data;
  }

  return {
    getHealth: (signal) => request('GET', '/api/v1/health', healthResponseSchema, undefined, signal),
    getVersion: (signal) => request('GET', '/api/v1/version', versionResponseSchema, undefined, signal),

    listProjects: (signal) => request('GET', '/api/v1/projects', projectListResponseSchema, undefined, signal),
    createProject: (input) => request('POST', '/api/v1/projects', projectResponseSchema, input),
    getProject: (projectId, signal) =>
      request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}`, projectResponseSchema, undefined, signal),
    updateProject: (projectId, input) =>
      request('PATCH', `/api/v1/projects/${encodeURIComponent(projectId)}`, projectResponseSchema, input),
    archiveProject: (projectId) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/archive`, projectResponseSchema),
    unarchiveProject: (projectId) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/unarchive`, projectResponseSchema),

    getDashboard: (projectId, signal) =>
      request(
        'GET',
        `/api/v1/dashboard${projectId === null ? '' : `?projectId=${encodeURIComponent(projectId)}`}`,
        dashboardResponseSchema,
        undefined,
        signal,
      ),

    getBible: (projectId, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/bible`,
        bibleResponseSchema,
        undefined,
        signal,
      ),
    updateBible: (projectId, input) =>
      request(
        'PUT',
        `/api/v1/projects/${encodeURIComponent(projectId)}/bible`,
        bibleResponseSchema,
        input,
      ),
    getProductionSettings: (projectId, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/production-settings`,
        productionSettingsResponseSchema,
        undefined,
        signal,
      ),
    listOutputProfiles: (projectId, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/output-profiles`,
        outputProfileListResponseSchema,
        undefined,
        signal,
      ),
    updateProductionSettings: (projectId, input) =>
      request(
        'PUT',
        `/api/v1/projects/${encodeURIComponent(projectId)}/production-settings`,
        productionSettingsResponseSchema,
        input,
      ),
    createOutputProfile: (projectId, input) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/output-profiles`,
        outputProfileResponseSchema,
        input,
      ),
    updateOutputProfile: (projectId, profileId, input) =>
      request(
        'PATCH',
        `/api/v1/projects/${encodeURIComponent(projectId)}/output-profiles/${encodeURIComponent(profileId)}`,
        outputProfileResponseSchema,
        input,
      ),
    archiveOutputProfile: (projectId, profileId) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/output-profiles/${encodeURIComponent(profileId)}/archive`,
        outputProfileResponseSchema,
      ),

    listEpisodes: (projectId, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/episodes`,
        episodeListResponseSchema,
        undefined,
        signal,
      ),
    createEpisode: (projectId, input) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/episodes`,
        episodeResponseSchema,
        input,
      ),
    getEpisode: (episodeId, signal) =>
      request('GET', `/api/v1/episodes/${encodeURIComponent(episodeId)}`, episodeResponseSchema, undefined, signal),
    updateEpisode: (episodeId, input) =>
      request('PATCH', `/api/v1/episodes/${encodeURIComponent(episodeId)}`, episodeResponseSchema, input),
    archiveEpisode: (episodeId) =>
      request('POST', `/api/v1/episodes/${encodeURIComponent(episodeId)}/archive`, episodeResponseSchema),
    deleteEpisode: async (episodeId) => {
      await request('DELETE', `/api/v1/episodes/${encodeURIComponent(episodeId)}`, z.unknown());
    },

    listScenes: (episodeId, signal) =>
      request(
        'GET',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/scenes`,
        sceneListResponseSchema,
        undefined,
        signal,
      ),
    createScene: (episodeId, input) =>
      request('POST', `/api/v1/episodes/${encodeURIComponent(episodeId)}/scenes`, sceneResponseSchema, input),
    getScene: (sceneId, signal) =>
      request('GET', `/api/v1/scenes/${encodeURIComponent(sceneId)}`, sceneResponseSchema, undefined, signal),
    updateScene: (sceneId, input) =>
      request('PATCH', `/api/v1/scenes/${encodeURIComponent(sceneId)}`, sceneResponseSchema, input),
    deleteScene: async (sceneId) => {
      await request('DELETE', `/api/v1/scenes/${encodeURIComponent(sceneId)}`, z.unknown());
    },

    listSceneCharacters: async (sceneId, signal) => {
      const envelope = await request(
        'GET',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/characters`,
        sceneCharacterListResponseSchema,
        undefined,
        signal,
      );
      return envelope;
    },
    listSceneCanonicalReferences: async (sceneId, signal) => {
      const envelope = await request(
        'GET',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/canonical-references`,
        sceneCanonicalReferenceListResponseSchema,
        undefined,
        signal,
      );
      return envelope;
    },
    bindSceneCanonicalVersion: (sceneId, input) =>
      request(
        'POST',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/canonical-references`,
        sceneCanonicalReferenceResponseSchema,
        input,
      ),
    linkSceneCharacter: async (sceneId, characterId) => {
      await request(
        'POST',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/characters`,
        z.unknown(),
        { characterId },
      );
    },
    unbindSceneCanonicalVersion: async (sceneId, characterId, role) => {
      await request(
        'DELETE',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/canonical-references/${encodeURIComponent(characterId)}/${encodeURIComponent(role)}`,
        z.unknown(),
      );
    },

    getSceneComposition: (sceneId, signal) =>
      request(
        'GET',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/composition`,
        sceneCompositionResponseSchema,
        undefined,
        signal,
      ),
    updateSceneComposition: (sceneId, input) =>
      request(
        'PUT',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/composition`,
        sceneCompositionResponseSchema,
        input,
      ),
    generateSceneVoice: (sceneId, lineId, input) =>
      request(
        'POST',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/dialogue/${encodeURIComponent(lineId)}/voice`,
        sceneDialogueVoiceResponseSchema,
        input,
      ),
    renderScene: (sceneId, input) =>
      request('POST', `/api/v1/scenes/${encodeURIComponent(sceneId)}/render`, sceneRenderResponseSchema, input),
    getProductionEngines: (signal) =>
      request('GET', '/api/v1/production/engines', productionEnginesResponseSchema, undefined, signal),
    refreshProductionEngines: (signal) =>
      request(
        'POST',
        '/api/v1/production/engines/refresh',
        productionEnginesResponseSchema,
        undefined,
        signal,
      ),
    getJobResultUrl: (jobId, fileName) =>
      `${baseUrl}/api/v1/jobs/${encodeURIComponent(jobId)}/results/${encodeURIComponent(fileName)}`,

    listCharacters: (projectId, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/characters`,
        characterListResponseSchema,
        undefined,
        signal,
      ),
    createCharacter: (projectId, input) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/characters`,
        characterResponseSchema,
        input,
      ),
    updateCharacter: (characterId, input) =>
      request('PATCH', `/api/v1/characters/${encodeURIComponent(characterId)}`, characterResponseSchema, input),

    listAssets: (projectId, filter, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/assets${buildAssetQuery(filter)}`,
        assetListResponseSchema,
        undefined,
        signal,
      ),
    importAssets: (projectId, options) => uploadAssets(projectId, options),
    getAsset: (assetId, signal) =>
      request('GET', `/api/v1/assets/${encodeURIComponent(assetId)}`, assetResponseSchema, undefined, signal),
    updateAsset: (assetId, input) =>
      request('PATCH', `/api/v1/assets/${encodeURIComponent(assetId)}`, assetResponseSchema, input),
    archiveAsset: (assetId) =>
      request('POST', `/api/v1/assets/${encodeURIComponent(assetId)}/archive`, assetResponseSchema),
    linkAssetScene: (assetId, input) =>
      request('POST', `/api/v1/assets/${encodeURIComponent(assetId)}/scenes`, assetResponseSchema, input),
    unlinkAssetScene: (assetId, sceneId) =>
      request(
        'DELETE',
        `/api/v1/assets/${encodeURIComponent(assetId)}/scenes/${encodeURIComponent(sceneId)}`,
        assetResponseSchema,
      ),
    deleteAsset: async (assetId) => {
      await request('DELETE', `/api/v1/assets/${encodeURIComponent(assetId)}`, z.unknown());
    },
    getAssetImportLimits: (signal) =>
      request('GET', '/api/v1/assets/limits', assetImportLimitsSchema, undefined, signal),

    listCanonicalAssets: (projectId, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/canonical-assets`,
        canonicalAssetListResponseSchema,
        undefined,
        signal,
      ),
    getCanonicalAsset: (canonicalAssetId, signal) =>
      request(
        'GET',
        `/api/v1/canonical-assets/${encodeURIComponent(canonicalAssetId)}`,
        canonicalAssetResponseSchema,
        undefined,
        signal,
      ),
    createCanonicalVersion: (projectId, characterId, input) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/canonical-assets/${encodeURIComponent(characterId)}/versions`,
        canonicalAssetResponseSchema,
        input,
      ),
    submitCanonicalVersion: (canonicalAssetId, versionId) =>
      request(
        'POST',
        `/api/v1/canonical-assets/${encodeURIComponent(canonicalAssetId)}/versions/${encodeURIComponent(versionId)}/submit`,
        canonicalVersionActionResponseSchema,
      ),
    approveCanonicalVersion: (canonicalAssetId, versionId, input) =>
      request(
        'POST',
        `/api/v1/canonical-assets/${encodeURIComponent(canonicalAssetId)}/versions/${encodeURIComponent(versionId)}/approve`,
        canonicalVersionActionResponseSchema,
        input,
      ),
    rejectCanonicalVersion: (canonicalAssetId, versionId, input) =>
      request(
        'POST',
        `/api/v1/canonical-assets/${encodeURIComponent(canonicalAssetId)}/versions/${encodeURIComponent(versionId)}/reject`,
        canonicalVersionActionResponseSchema,
        input,
      ),
    archiveCanonicalVersion: (canonicalAssetId, versionId) =>
      request(
        'POST',
        `/api/v1/canonical-assets/${encodeURIComponent(canonicalAssetId)}/versions/${encodeURIComponent(versionId)}/archive`,
        canonicalVersionActionResponseSchema,
      ),
    restoreCanonicalVersion: (canonicalAssetId, versionId) =>
      request(
        'POST',
        `/api/v1/canonical-assets/${encodeURIComponent(canonicalAssetId)}/versions/${encodeURIComponent(versionId)}/restore`,
        canonicalVersionActionResponseSchema,
      ),

    listDeletionOperations: async (signal) => {
      const envelope = await request(
        'GET',
        '/api/v1/deletion-operations',
        deletionOperationListResponseSchema,
        undefined,
        signal,
      );
      return envelope.items;
    },
    getDeletionOperation: (operationId, signal) =>
      request(
        'GET',
        `/api/v1/deletion-operations/${encodeURIComponent(operationId)}`,
        deletionOperationDetailResponseSchema,
        undefined,
        signal,
      ),
    restoreDeletionOperation: (operationId) =>
      request(
        'POST',
        `/api/v1/deletion-operations/${encodeURIComponent(operationId)}/restore`,
        deletionActionResponseSchema,
      ),
    purgeDeletionOperation: (operationId) =>
      request(
        'POST',
        `/api/v1/deletion-operations/${encodeURIComponent(operationId)}/purge`,
        deletionActionResponseSchema,
      ),
    cleanupDeletionOperations: () =>
      request('POST', '/api/v1/deletion-operations/cleanup', deletionCleanupResponseSchema),
    getStorageDiagnostics: (signal) =>
      request('GET', '/api/v1/diagnostics/storage', storageDiagnosticsResponseSchema, undefined, signal),

    enqueueJob: (input) => request('POST', '/api/v1/jobs', jobResponseSchema, input),
    listJobs: async (filter, signal) => {
      const envelope = await request('GET', `/api/v1/jobs${buildQuery(filter)}`, jobListResponseSchema, undefined, signal);
      return envelope.items;
    },
    getJob: (jobId, signal) =>
      request('GET', `/api/v1/jobs/${encodeURIComponent(jobId)}`, jobResponseSchema, undefined, signal),
    listJobLogs: async (jobId, signal) => {
      const envelope = await request(
        'GET',
        `/api/v1/jobs/${encodeURIComponent(jobId)}/logs`,
        jobLogListResponseSchema,
        undefined,
        signal,
      );
      return envelope.items;
    },
    listJobAttempts: async (jobId, signal) => {
      const envelope = await request(
        'GET',
        `/api/v1/jobs/${encodeURIComponent(jobId)}/attempts`,
        jobAttemptListResponseSchema,
        undefined,
        signal,
      );
      return envelope.items;
    },
    cancelJob: (jobId) => request('POST', `/api/v1/jobs/${encodeURIComponent(jobId)}/cancel`, jobResponseSchema),

    listIntegrations: async (signal) => {
      const envelope = await request('GET', '/api/v1/integrations/status', integrationListResponseSchema, undefined, signal);
      return envelope.items;
    },
    refreshIntegrations: async (keys) => {
      const envelope = await request('POST', '/api/v1/integrations/status/refresh', integrationListResponseSchema, keys && keys.length > 0 ? { keys } : {});
      return envelope.items;
    },
    listVoiceModels: async (query, signal) => {
      const params = new URLSearchParams();
      if (query?.projectId) params.set('projectId', query.projectId);
      if (query?.includeGlobal !== undefined) params.set('includeGlobal', String(query.includeGlobal));
      if (query?.status) params.set('status', query.status);
      const qs = params.toString();
      const envelope = await request('GET', `/api/v1/voices${qs ? `?${qs}` : ''}`, voiceModelListResponseSchema, undefined, signal);
      return envelope.items;
    },
    createVoiceModel: (input) => request('POST', '/api/v1/voices', voiceModelResponseSchema, input),
    updateVoiceModel: (voiceId, input) => request('PATCH', `/api/v1/voices/${encodeURIComponent(voiceId)}`, voiceModelResponseSchema, input),
  };
}

/** Читает тело ответа: JSON либо пустой текст. */
async function readPayload(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.trim() === '') {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** Собирает query-строку фильтра списка задач. */
function buildQuery(filter: JobListFilter | undefined): string {
  if (filter === undefined) {
    return '';
  }

  const params = new URLSearchParams();
  if (filter.projectId !== undefined && filter.projectId !== '') {
    params.set('projectId', filter.projectId);
  }
  if (filter.status !== undefined && filter.status !== '') {
    params.set('status', filter.status);
  }
  if (filter.type !== undefined && filter.type !== '') {
    params.set('type', filter.type);
  }
  if (filter.limit !== undefined) {
    params.set('limit', String(filter.limit));
  }

  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** Собирает query-строку фильтра каталога ассетов. */
function buildAssetQuery(filter: AssetListFilter | undefined): string {
  if (filter === undefined) {
    return '';
  }

  const params = new URLSearchParams();
  if (filter.category !== undefined && filter.category !== '') {
    params.set('category', filter.category);
  }
  if (filter.status !== undefined && filter.status !== '') {
    params.set('status', filter.status);
  }
  if (filter.episodeId !== undefined && filter.episodeId !== '') {
    params.set('episodeId', filter.episodeId);
  }
  if (filter.search !== undefined && filter.search !== '') {
    params.set('search', filter.search);
  }
  if (filter.limit !== undefined) {
    params.set('limit', String(filter.limit));
  }
  if (filter.offset !== undefined) {
    params.set('offset', String(filter.offset));
  }

  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}
