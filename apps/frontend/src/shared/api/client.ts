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
  animationClipActionResponseSchema,
  animationClipListResponseSchema,
  animationClipResponseSchema,
  assetImportLimitsSchema,
  assetImportResponseSchema,
  assetListResponseSchema,
  assetResponseSchema,
  audioTrackListResponseSchema,
  bibleResponseSchema,
  canonicalAssetListResponseSchema,
  canonicalAssetResponseSchema,
  canonicalVersionActionResponseSchema,
  characterListResponseSchema,
  characterProductionProfileResponseSchema,
  characterProfileVersionActionResponseSchema,
  characterProfileVersionResponseSchema,
  characterResponseSchema,
  deletionActionResponseSchema,
  deletionCleanupResponseSchema,
  deletionOperationDetailResponseSchema,
  deletionOperationListResponseSchema,
  dashboardResponseSchema,
  episodeListResponseSchema,
  episodeResponseSchema,
  generationImageListResponseSchema,
  generationModelActionResponseSchema,
  generationModelListResponseSchema,
  generationModelResponseSchema,
  generationSettingsResponseSchema,
  generationStatusResponseSchema,
  imageGenerationResponseSchema,
  episodeScriptResponseSchema,
  episodeAssemblyResponseSchema,
  episodePreflightResponseSchema,
  episodeRenderBatchResponseSchema,
  episodeTimelineResponseSchema,
  healthResponseSchema,
  jobAttemptListResponseSchema,
  jobLogListResponseSchema,
  jobListResponseSchema,
  jobResponseSchema,
  locationListResponseSchema,
  locationResponseSchema,
  outputProfileListResponseSchema,
  outputProfileResponseSchema,
  projectListResponseSchema,
  projectResponseSchema,
  productionEnginesResponseSchema,
  productionSettingsResponseSchema,
  sceneCanonicalReferenceListResponseSchema,
  sceneCanonicalReferenceResponseSchema,
  sceneCharacterListResponseSchema,
  sceneCharacterProfileReferenceListResponseSchema,
  sceneCharacterProfileReferenceResponseSchema,
  sceneCompositionResponseSchema,
  sceneDialogueVoiceResponseSchema,
  sceneListResponseSchema,
  sceneRenderResponseSchema,
  sceneResponseSchema,
  scriptLineListResponseSchema,
  scriptLineResponseSchema,
  scriptSyncResponseSchema,
  storageDiagnosticsResponseSchema,
  storyboardResponseSchema,
  timelineAudioTrackSchema,
  versionResponseSchema,
  videoEngineStatusResponseSchema,
  videoGenerationResponseSchema,
  videoModelActionResponseSchema,
  videoModelListResponseSchema,
  videoModelResponseSchema,
  videoVariantListResponseSchema,
  videoVariantResponseSchema,
  integrationListResponseSchema,
  voiceModelListResponseSchema,
  voiceModelResponseSchema,
  type AnimationClipActionResponse,
  type AnimationClipCreateRequest,
  type AnimationClipDocument,
  type AnimationClipResponse,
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
  type CharacterProductionProfileResponse,
  type CharacterProfileDocument,
  type CharacterProfileVersionActionResponse,
  type CharacterProfileVersionCreateRequest,
  type CharacterProfileVersionResponse,
  type CharacterResponse,
  type CharacterUpdateRequest,
  type DashboardResponse,
  type DeletionActionResponse,
  type DeletionCleanupResponse,
  type DeletionOperationDetailResponse,
  type DeletionOperationResponse,
  type EpisodeCreateRequest,
  type EpisodeResponse,
  type EpisodeScriptCreateRequest,
  type EpisodeScriptResponse,
  type EpisodeScriptUpdateRequest,
  type EpisodeUpdateRequest,
  type HealthResponse,
  type AudioTrackCreateRequest,
  type AudioTrackUpdateRequest,
  type EpisodeAssemblyRequest,
  type EpisodeAssemblyResponse,
  type EpisodePreflightResponse,
  type EpisodeRenderBatchResponse,
  type EpisodeTimelineResponse,
  type GenerationImageResponse,
  type GenerationModelActionResponse,
  type GenerationModelCreateRequest,
  type GenerationModelResponse,
  type GenerationModelUpdateRequest,
  type GenerationSettingsResponse,
  type GenerationStatusResponse,
  type ImageGenerationRequest,
  type ImageGenerationResponse,
  type JobAttemptResponse,
  type JobCreateRequest,
  type JobLogListResponse,
  type JobResponse,
  type LocationCreateRequest,
  type LocationResponse,
  type LocationUpdateRequest,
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
  type SceneCharacterProfileReferenceCreateRequest,
  type SceneCharacterProfileReferenceResponse,
  type SceneCharacterResponse,
  type SceneCompositionResponse,
  type SceneCompositionUpdateRequest,
  type SceneCreateRequest,
  type SceneDialogueVoiceResponse,
  type SceneRenderResponse,
  type SceneResponse,
  type SceneUpdateRequest,
  type ScriptLineCreateRequest,
  type ScriptLineOrderRequest,
  type ScriptLineResponse,
  type ScriptLineUpdateRequest,
  type ScriptSyncResponse,
  type StorageDiagnosticsResponse,
  type StoryboardResponse,
  type TimelineAudioTrack,
  type TimelineTransitionRequest,
  type VersionResponse,
  type IntegrationStatusResponse,
  type VideoEngineStatusResponse,
  type VideoGenerationRequest,
  type VideoGenerationResponse,
  type VideoModelActionResponse,
  type VideoModelCreateRequest,
  type VideoModelResponse,
  type VideoVariantDecisionRequest,
  type VideoVariantResponse,
  type VoiceModelResponse,
  type VoiceModelCreateRequest,
  type VoiceModelUpdateRequest,
} from '@mig-studio/contracts';
import { z } from 'zod';
import {
  ApiError,
  BACKEND_UNAVAILABLE_CODE,
  CONTRACT_MISMATCH_CODE,
  TransportError,
  createAbortError,
  isAbortError,
  parseErrorResponse,
  toApiError,
} from './errors';

/** Предел ожидания запроса по умолчанию, миллисекунды. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

export interface ApiClientOptions {
  /** Базовый URL API. Пустая строка — same-origin. */
  readonly baseUrl: string;
  /** Подменяемая реализация `fetch` для тестов. */
  readonly fetchImpl?: typeof fetch;
  /**
   * Предел ожидания запроса в миллисекундах.
   *
   * Зависший backend не должен оставлять страницу без состояния и кнопки
   * «повторить». Значение `0` отключает предел: его используют операции,
   * время которых определяет содержимое, а не клиент (импорт файлов).
   */
  readonly requestTimeoutMs?: number;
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
  /** Сигнал отмены загрузки: отмена прерывает передачу файлов. */
  readonly signal?: AbortSignal;
  /** Отчёт о прогрессе загрузки. */
  readonly onProgress?: (progress: AssetImportProgress) => void;
}

/** Прогресс загрузки файлов импорта. */
export interface AssetImportProgress {
  /** Сколько байт отправлено. */
  readonly loadedBytes: number;
  /** Размер отправляемого объёма; `null` — размер неизвестен. */
  readonly totalBytes: number | null;
}

/** Параметры страницы журнала задачи. */
export interface JobLogListOptions {
  /** Предел числа записей в ответе. */
  readonly limit?: number;
  /** Курсор: читать записи старше указанного идентификатора. */
  readonly before?: number;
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

  /** Каталог переиспользуемых мест действия проекта. */
  listLocations(projectId: string, signal?: AbortSignal): Promise<LocationResponse[]>;
  /** Создаёт локацию проекта. */
  createLocation(projectId: string, input: LocationCreateRequest): Promise<LocationResponse>;
  /** Возвращает локацию проекта. */
  getLocation(
    projectId: string,
    locationId: string,
    signal?: AbortSignal,
  ): Promise<LocationResponse>;
  /** Сохраняет изменения локации; правка доступна только в статусе `draft`. */
  updateLocation(
    projectId: string,
    locationId: string,
    input: LocationUpdateRequest,
  ): Promise<LocationResponse>;
  /** Утверждает локацию. */
  approveLocation(projectId: string, locationId: string): Promise<LocationResponse>;
  /** Архивирует локацию, освобождая её название. */
  archiveLocation(projectId: string, locationId: string): Promise<LocationResponse>;

  /** Активный сценарий эпизода; `null` — сценария ещё нет. */
  getEpisodeScript(episodeId: string, signal?: AbortSignal): Promise<EpisodeScriptResponse | null>;
  /** Создаёт ревизию сценария эпизода. */
  createEpisodeScript(
    episodeId: string,
    input: EpisodeScriptCreateRequest,
  ): Promise<EpisodeScriptResponse>;
  /** Сохраняет изменения сценария; правка доступна только в статусе `draft`. */
  updateEpisodeScript(
    episodeId: string,
    input: EpisodeScriptUpdateRequest,
  ): Promise<EpisodeScriptResponse>;
  /** Отправляет сценарий на проверку. */
  submitEpisodeScript(episodeId: string): Promise<EpisodeScriptResponse>;
  /** Утверждает сценарий. */
  approveEpisodeScript(episodeId: string): Promise<EpisodeScriptResponse>;
  /** Архивирует сценарий. */
  archiveEpisodeScript(episodeId: string): Promise<EpisodeScriptResponse>;

  /** Строки сценария сцены. */
  listScriptLines(sceneId: string, signal?: AbortSignal): Promise<ScriptLineResponse[]>;
  /** Добавляет строку сценария в сцену. */
  createScriptLine(sceneId: string, input: ScriptLineCreateRequest): Promise<ScriptLineResponse>;
  /** Сохраняет изменения строки сценария. */
  updateScriptLine(
    sceneId: string,
    lineId: string,
    input: ScriptLineUpdateRequest,
  ): Promise<ScriptLineResponse>;
  /** Переставляет строки сценария: передаётся полный порядок. */
  reorderScriptLines(
    sceneId: string,
    input: ScriptLineOrderRequest,
  ): Promise<ScriptLineResponse[]>;
  /** Удаляет строку сценария. */
  deleteScriptLine(sceneId: string, lineId: string): Promise<void>;

  /** Лист кадров раскадровки эпизода. */
  getStoryboard(episodeId: string, signal?: AbortSignal): Promise<StoryboardResponse>;
  /** Переносит реплики сценария в постановку сцены. */
  syncSceneScript(sceneId: string): Promise<ScriptSyncResponse>;

  /** Монтажный таймлайн эпизода: кадры, переходы и аудиодорожки. */
  getEpisodeTimeline(episodeId: string, signal?: AbortSignal): Promise<EpisodeTimelineResponse>;
  /** Создаёт или меняет переход между кадрами. */
  saveEpisodeTransition(
    episodeId: string,
    sceneId: string,
    input: TimelineTransitionRequest,
  ): Promise<EpisodeTimelineResponse>;
  /** Убирает переход между кадрами. */
  deleteEpisodeTransition(
    episodeId: string,
    sceneId: string,
  ): Promise<EpisodeTimelineResponse>;
  /** Аудиодорожки эпизода. */
  listEpisodeAudioTracks(
    episodeId: string,
    signal?: AbortSignal,
  ): Promise<TimelineAudioTrack[]>;
  /** Создаёт аудиодорожку эпизода. */
  createEpisodeAudioTrack(
    episodeId: string,
    input: AudioTrackCreateRequest,
  ): Promise<TimelineAudioTrack>;
  /** Сохраняет изменения аудиодорожки. */
  updateEpisodeAudioTrack(
    episodeId: string,
    trackId: string,
    input: AudioTrackUpdateRequest,
  ): Promise<TimelineAudioTrack>;
  /** Удаляет аудиодорожку. */
  deleteEpisodeAudioTrack(episodeId: string, trackId: string): Promise<void>;
  /** Ставит рендер всех сцен эпизода в очередь. */
  renderEpisodeScenes(episodeId: string): Promise<EpisodeRenderBatchResponse>;
  /**
   * Проверяет готовность эпизода к рендеру и сборке.
   *
   * Проверка ничего не сохраняет: ответ всегда отражает текущее состояние.
   */
  getEpisodePreflight(
    episodeId: string,
    signal?: AbortSignal,
  ): Promise<EpisodePreflightResponse>;
  /** Ставит сборку эпизода в очередь. */
  assembleEpisode(
    episodeId: string,
    input: EpisodeAssemblyRequest,
  ): Promise<EpisodeAssemblyResponse>;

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

  /** Производственный профиль персонажа с историей версий. */
  getCharacterProductionProfile(
    characterId: string,
    signal?: AbortSignal,
  ): Promise<CharacterProductionProfileResponse>;
  /** Создаёт черновик версии производственного профиля. */
  createCharacterProfileVersion(
    characterId: string,
    input: CharacterProfileVersionCreateRequest,
  ): Promise<CharacterProductionProfileResponse>;
  /** Возвращает версию производственного профиля. */
  getCharacterProfileVersion(
    characterId: string,
    versionId: string,
    signal?: AbortSignal,
  ): Promise<CharacterProfileVersionResponse>;
  /** Сохраняет документ черновика производственного профиля. */
  updateCharacterProfileVersion(
    characterId: string,
    versionId: string,
    document: CharacterProfileDocument,
  ): Promise<CharacterProfileVersionResponse>;
  /** Отправляет версию профиля на проверку. */
  submitCharacterProfileVersion(
    characterId: string,
    versionId: string,
  ): Promise<CharacterProfileVersionActionResponse>;
  /** Утверждает версию профиля. */
  approveCharacterProfileVersion(
    characterId: string,
    versionId: string,
  ): Promise<CharacterProfileVersionActionResponse>;
  /** Архивирует версию профиля. */
  archiveCharacterProfileVersion(
    characterId: string,
    versionId: string,
  ): Promise<CharacterProfileVersionActionResponse>;

  /** Привязки персонажей сцены к версиям производственного профиля. */
  listSceneCharacterProfiles(
    sceneId: string,
    signal?: AbortSignal,
  ): Promise<SceneCharacterProfileReferenceResponse[]>;
  /** Привязывает персонажа сцены к утверждённой версии профиля. */
  bindSceneCharacterProfile(
    sceneId: string,
    characterId: string,
    input: SceneCharacterProfileReferenceCreateRequest,
  ): Promise<SceneCharacterProfileReferenceResponse>;
  /** Снимает привязку персонажа сцены к версии профиля. */
  unbindSceneCharacterProfile(sceneId: string, characterId: string): Promise<void>;

  /** Библиотека анимационных клипов проекта. */
  listAnimationClips(projectId: string, signal?: AbortSignal): Promise<AnimationClipResponse[]>;
  /** Возвращает клип библиотеки. */
  getAnimationClip(
    projectId: string,
    clipId: string,
    signal?: AbortSignal,
  ): Promise<AnimationClipResponse>;
  /** Создаёт черновик анимационного клипа. */
  createAnimationClip(
    projectId: string,
    input: AnimationClipCreateRequest,
  ): Promise<AnimationClipResponse>;
  /** Сохраняет документ черновика анимационного клипа. */
  updateAnimationClip(
    projectId: string,
    clipId: string,
    document: AnimationClipDocument,
  ): Promise<AnimationClipResponse>;
  /** Отправляет анимационный клип на проверку. */
  submitAnimationClip(projectId: string, clipId: string): Promise<AnimationClipActionResponse>;
  /** Утверждает анимационный клип. */
  approveAnimationClip(projectId: string, clipId: string): Promise<AnimationClipActionResponse>;
  /** Архивирует анимационный клип. */
  archiveAnimationClip(projectId: string, clipId: string): Promise<AnimationClipActionResponse>;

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
  listJobLogs(
    jobId: string,
    options?: JobLogListOptions,
    signal?: AbortSignal,
  ): Promise<JobLogListResponse>;
  listJobAttempts(jobId: string, signal?: AbortSignal): Promise<JobAttemptResponse[]>;
  cancelJob(jobId: string): Promise<JobResponse>;

  listIntegrations(signal?: AbortSignal): Promise<IntegrationStatusResponse[]>;
  refreshIntegrations(keys?: string[]): Promise<IntegrationStatusResponse[]>;
  listVoiceModels(query?: { projectId?: string; includeGlobal?: boolean; status?: string }, signal?: AbortSignal): Promise<VoiceModelResponse[]>;
  createVoiceModel(input: VoiceModelCreateRequest): Promise<VoiceModelResponse>;
  updateVoiceModel(voiceId: string, input: VoiceModelUpdateRequest): Promise<VoiceModelResponse>;

  /** Реестр моделей генерации: модели проекта и глобальные. */
  listGenerationModels(projectId: string, signal?: AbortSignal): Promise<GenerationModelResponse[]>;
  /** Регистрирует модель генерации в проекте. */
  createGenerationModel(
    projectId: string,
    input: GenerationModelCreateRequest,
  ): Promise<GenerationModelResponse>;
  /** Обновляет карточку модели генерации. */
  updateGenerationModel(
    modelId: string,
    input: GenerationModelUpdateRequest,
  ): Promise<GenerationModelResponse>;
  /** Утверждает карточку модели генерации. */
  approveGenerationModel(modelId: string): Promise<GenerationModelActionResponse>;
  /** Архивирует карточку модели генерации. */
  archiveGenerationModel(modelId: string): Promise<GenerationModelActionResponse>;
  /** Состояние локального сервера генерации. */
  readGenerationStatus(signal?: AbortSignal): Promise<GenerationStatusResponse>;
  /** Настройки локального сервера генерации. */
  readGenerationSettings(signal?: AbortSignal): Promise<GenerationSettingsResponse>;
  /** Сохраняет настройки локального сервера генерации. */
  writeGenerationSettings(input: GenerationSettingsResponse): Promise<GenerationSettingsResponse>;
  /** Задачи генерации проекта и их результаты. */
  listGenerationImages(projectId: string, signal?: AbortSignal): Promise<GenerationImageResponse[]>;
  /** Ставит генерацию изображения в очередь. */
  generateImage(projectId: string, input: ImageGenerationRequest): Promise<ImageGenerationResponse>;

  /** Состояние локального видеодвижка. */
  readVideoStatus(signal?: AbortSignal): Promise<VideoEngineStatusResponse>;
  /** Реестр видеомоделей проекта вместе с глобальными. */
  listVideoModels(projectId: string, signal?: AbortSignal): Promise<VideoModelResponse[]>;
  /** Регистрирует видеомодель в каталоге студии. */
  createVideoModel(input: VideoModelCreateRequest): Promise<VideoModelResponse>;
  /** Утверждает карточку видеомодели. */
  approveVideoModel(modelId: string): Promise<VideoModelActionResponse>;
  /** Архивирует карточку видеомодели. */
  archiveVideoModel(modelId: string): Promise<VideoModelActionResponse>;
  /** Рендер анимационного ядра (Animation Core Test). */
  renderAnimationCoreTest(projectId: string): Promise<unknown>;
  /** Ставит генерацию видео в очередь. */
  generateVideo(projectId: string, input: VideoGenerationRequest): Promise<VideoGenerationResponse>;
  /** Варианты видео сцены. */
  listVideoVariants(
    projectId: string,
    sceneId: string,
    signal?: AbortSignal,
  ): Promise<VideoVariantResponse[]>;
  /** Принимает или отклоняет вариант видео. */
  decideVideoVariant(
    projectId: string,
    variantId: string,
    decision: VideoVariantDecisionRequest['decision'],
  ): Promise<VideoVariantResponse>;
}

/** Создаёт клиент API. */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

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

    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }

    // Собственный контроллер связывает предел ожидания с отменой вызывающего:
    // запрос прерывается и по таймауту, и по сигналу страницы.
    const controller = new AbortController();
    const detach = linkAbortSignal(signal, controller);
    let timedOut = false;
    const timer =
      requestTimeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, requestTimeoutMs)
        : null;

    try {
      const { response, payload } = await readResponse(`${baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
      });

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
    } catch (error: unknown) {
      if (timedOut && isAbortError(error)) {
        throw new ApiError({
          code: BACKEND_UNAVAILABLE_CODE,
          message: `Backend не ответил за ${formatTimeout(requestTimeoutMs)}.`,
          status: 0,
        });
      }
      throw toApiError(error);
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
      detach();
    }
  }

  /**
   * Читает ответ и тело, отделяя сетевую ошибку от ошибок разбора.
   *
   * Ошибка транспорта помечается `TransportError`: её код — «backend
   * недоступен», а не «ошибка в коде интерфейса».
   */
  async function readResponse(
    url: string,
    init: RequestInit,
  ): Promise<{ readonly response: Response; readonly payload: unknown }> {
    try {
      const response = await fetchImpl(url, init);
      return { response, payload: await readPayload(response) };
    } catch (error: unknown) {
      if (isAbortError(error)) {
        throw error;
      }
      throw new TransportError(error);
    }
  }

  /**
   * Отправляет файлы на импорт.
   *
   * Тело уходит multipart-потоком: браузер сам собирает `FormData`, поэтому
   * заголовок `content-type` с границей не выставляется вручную. Параметры
   * импорта передаются в query-строке — их порядок не зависит от файлов.
   *
   * Загрузка идёт через `XMLHttpRequest`: `fetch` не сообщает прогресс
   * отправки, а импорт — самая тяжёлая операция студии (до 1 ГБ на файл).
   * Общий предел ожидания к загрузке не применяется: её время определяет
   * скорость диска, а не клиент.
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

    const raw = await sendUpload(
      `${baseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/assets/import${
        query === '' ? '' : `?${query}`
      }`,
      form,
      options,
    );

    const payload = parsePayload(raw.body);
    if (raw.status < 200 || raw.status >= 300) {
      throw parseErrorResponse(raw.status, payload);
    }

    const parsed = assetImportResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError({
        code: CONTRACT_MISMATCH_CODE,
        message: 'Ответ сервера не соответствует контракту API.',
        status: raw.status,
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

    listLocations: (projectId, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/locations`,
        locationListResponseSchema,
        undefined,
        signal,
      ),
    createLocation: (projectId, input) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/locations`,
        locationResponseSchema,
        input,
      ),
    getLocation: (projectId, locationId, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(locationId)}`,
        locationResponseSchema,
        undefined,
        signal,
      ),
    updateLocation: (projectId, locationId, input) =>
      request(
        'PUT',
        `/api/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(locationId)}`,
        locationResponseSchema,
        input,
      ),
    approveLocation: (projectId, locationId) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(locationId)}/approve`,
        locationResponseSchema,
      ),
    archiveLocation: (projectId, locationId) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(locationId)}/archive`,
        locationResponseSchema,
      ),

    getEpisodeScript: (episodeId, signal) =>
      request(
        'GET',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/script`,
        episodeScriptResponseSchema.nullable(),
        undefined,
        signal,
      ),
    createEpisodeScript: (episodeId, input) =>
      request(
        'POST',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/script`,
        episodeScriptResponseSchema,
        input,
      ),
    updateEpisodeScript: (episodeId, input) =>
      request(
        'PUT',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/script`,
        episodeScriptResponseSchema,
        input,
      ),
    submitEpisodeScript: (episodeId) =>
      request(
        'POST',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/script/submit`,
        episodeScriptResponseSchema,
      ),
    approveEpisodeScript: (episodeId) =>
      request(
        'POST',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/script/approve`,
        episodeScriptResponseSchema,
      ),
    archiveEpisodeScript: (episodeId) =>
      request(
        'POST',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/script/archive`,
        episodeScriptResponseSchema,
      ),

    listScriptLines: (sceneId, signal) =>
      request(
        'GET',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/script-lines`,
        scriptLineListResponseSchema,
        undefined,
        signal,
      ),
    createScriptLine: (sceneId, input) =>
      request(
        'POST',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/script-lines`,
        scriptLineResponseSchema,
        input,
      ),
    updateScriptLine: (sceneId, lineId, input) =>
      request(
        'PUT',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/script-lines/${encodeURIComponent(lineId)}`,
        scriptLineResponseSchema,
        input,
      ),
    reorderScriptLines: (sceneId, input) =>
      request(
        'PUT',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/script-lines/order`,
        scriptLineListResponseSchema,
        input,
      ),
    deleteScriptLine: async (sceneId, lineId) => {
      await request(
        'DELETE',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/script-lines/${encodeURIComponent(lineId)}`,
        z.unknown(),
      );
    },

    getStoryboard: (episodeId, signal) =>
      request(
        'GET',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/storyboard`,
        storyboardResponseSchema,
        undefined,
        signal,
      ),
    syncSceneScript: (sceneId) =>
      request(
        'POST',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/script/sync`,
        scriptSyncResponseSchema,
      ),

    getEpisodeTimeline: (episodeId, signal) =>
      request(
        'GET',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/timeline`,
        episodeTimelineResponseSchema,
        undefined,
        signal,
      ),
    saveEpisodeTransition: (episodeId, sceneId, input) =>
      request(
        'PUT',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/timeline/transitions/${encodeURIComponent(sceneId)}`,
        episodeTimelineResponseSchema,
        input,
      ),
    deleteEpisodeTransition: (episodeId, sceneId) =>
      request(
        'DELETE',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/timeline/transitions/${encodeURIComponent(sceneId)}`,
        episodeTimelineResponseSchema,
      ),
    listEpisodeAudioTracks: async (episodeId, signal) => {
      const envelope = await request(
        'GET',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/audio-tracks`,
        audioTrackListResponseSchema,
        undefined,
        signal,
      );
      return envelope;
    },
    createEpisodeAudioTrack: (episodeId, input) =>
      request(
        'POST',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/audio-tracks`,
        timelineAudioTrackSchema,
        input,
      ),
    updateEpisodeAudioTrack: (episodeId, trackId, input) =>
      request(
        'PUT',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/audio-tracks/${encodeURIComponent(trackId)}`,
        timelineAudioTrackSchema,
        input,
      ),
    deleteEpisodeAudioTrack: async (episodeId, trackId) => {
      await request(
        'DELETE',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/audio-tracks/${encodeURIComponent(trackId)}`,
        z.unknown(),
      );
    },
    renderEpisodeScenes: (episodeId) =>
      request(
        'POST',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/render`,
        episodeRenderBatchResponseSchema,
        {},
      ),
    getEpisodePreflight: (episodeId, signal) =>
      request(
        'GET',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/preflight`,
        episodePreflightResponseSchema,
        undefined,
        signal,
      ),
    assembleEpisode: (episodeId, input) =>
      request(
        'POST',
        `/api/v1/episodes/${encodeURIComponent(episodeId)}/assembly`,
        episodeAssemblyResponseSchema,
        input,
      ),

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
    /** Рендер анимационного ядра (Animation Core Test). */
    renderAnimationCoreTest: (projectId) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/animation-core-test/render`,
        z.unknown(),
      ),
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

    getCharacterProductionProfile: (characterId, signal) =>
      request(
        'GET',
        `/api/v1/characters/${encodeURIComponent(characterId)}/production-profile`,
        characterProductionProfileResponseSchema,
        undefined,
        signal,
      ),
    createCharacterProfileVersion: (characterId, input) =>
      request(
        'POST',
        `/api/v1/characters/${encodeURIComponent(characterId)}/production-profile/versions`,
        characterProductionProfileResponseSchema,
        input,
      ),
    getCharacterProfileVersion: (characterId, versionId, signal) =>
      request(
        'GET',
        `/api/v1/characters/${encodeURIComponent(characterId)}/production-profile/versions/${encodeURIComponent(versionId)}`,
        characterProfileVersionResponseSchema,
        undefined,
        signal,
      ),
    updateCharacterProfileVersion: (characterId, versionId, document) =>
      request(
        'PUT',
        `/api/v1/characters/${encodeURIComponent(characterId)}/production-profile/versions/${encodeURIComponent(versionId)}`,
        characterProfileVersionResponseSchema,
        { document },
      ),
    submitCharacterProfileVersion: (characterId, versionId) =>
      request(
        'POST',
        `/api/v1/characters/${encodeURIComponent(characterId)}/production-profile/versions/${encodeURIComponent(versionId)}/submit`,
        characterProfileVersionActionResponseSchema,
      ),
    approveCharacterProfileVersion: (characterId, versionId) =>
      request(
        'POST',
        `/api/v1/characters/${encodeURIComponent(characterId)}/production-profile/versions/${encodeURIComponent(versionId)}/approve`,
        characterProfileVersionActionResponseSchema,
      ),
    archiveCharacterProfileVersion: (characterId, versionId) =>
      request(
        'POST',
        `/api/v1/characters/${encodeURIComponent(characterId)}/production-profile/versions/${encodeURIComponent(versionId)}/archive`,
        characterProfileVersionActionResponseSchema,
      ),
    listSceneCharacterProfiles: async (sceneId, signal) => {
      const envelope = await request(
        'GET',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/character-profiles`,
        sceneCharacterProfileReferenceListResponseSchema,
        undefined,
        signal,
      );
      return envelope;
    },
    bindSceneCharacterProfile: (sceneId, characterId, input) =>
      request(
        'PUT',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/character-profiles/${encodeURIComponent(characterId)}`,
        sceneCharacterProfileReferenceResponseSchema,
        input,
      ),
    unbindSceneCharacterProfile: async (sceneId, characterId) => {
      await request(
        'DELETE',
        `/api/v1/scenes/${encodeURIComponent(sceneId)}/character-profiles/${encodeURIComponent(characterId)}`,
        z.unknown(),
      );
    },

    listAnimationClips: async (projectId, signal) => {
      const envelope = await request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/animation-clips`,
        animationClipListResponseSchema,
        undefined,
        signal,
      );
      return envelope;
    },
    getAnimationClip: (projectId, clipId, signal) =>
      request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/animation-clips/${encodeURIComponent(clipId)}`,
        animationClipResponseSchema,
        undefined,
        signal,
      ),
    createAnimationClip: (projectId, input) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/animation-clips`,
        animationClipResponseSchema,
        input,
      ),
    updateAnimationClip: (projectId, clipId, document) =>
      request(
        'PUT',
        `/api/v1/projects/${encodeURIComponent(projectId)}/animation-clips/${encodeURIComponent(clipId)}`,
        animationClipResponseSchema,
        { document },
      ),
    submitAnimationClip: (projectId, clipId) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/animation-clips/${encodeURIComponent(clipId)}/submit`,
        animationClipActionResponseSchema,
      ),
    approveAnimationClip: (projectId, clipId) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/animation-clips/${encodeURIComponent(clipId)}/approve`,
        animationClipActionResponseSchema,
      ),
    archiveAnimationClip: (projectId, clipId) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/animation-clips/${encodeURIComponent(clipId)}/archive`,
        animationClipActionResponseSchema,
      ),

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
    listJobLogs: (jobId, options, signal) =>
      request(
        'GET',
        `/api/v1/jobs/${encodeURIComponent(jobId)}/logs${buildJobLogQuery(options)}`,
        jobLogListResponseSchema,
        undefined,
        signal,
      ),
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

    listGenerationModels: async (projectId, signal) => {
      const params = new URLSearchParams();
      params.set('projectId', projectId);
      params.set('includeGlobal', 'true');
      const envelope = await request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/generation/models?${params.toString()}`, generationModelListResponseSchema, undefined, signal);
      return envelope.items;
    },
    createGenerationModel: (projectId, input) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/generation/models`, generationModelResponseSchema, input),
    updateGenerationModel: (modelId, input) =>
      request('PATCH', `/api/v1/generation/models/${encodeURIComponent(modelId)}`, generationModelResponseSchema, input),
    approveGenerationModel: (modelId) =>
      request('POST', `/api/v1/generation/models/${encodeURIComponent(modelId)}/approve`, generationModelActionResponseSchema, {}),
    archiveGenerationModel: (modelId) =>
      request('POST', `/api/v1/generation/models/${encodeURIComponent(modelId)}/archive`, generationModelActionResponseSchema, {}),
    readGenerationStatus: (signal) =>
      request('GET', '/api/v1/generation/status', generationStatusResponseSchema, undefined, signal),
    readGenerationSettings: (signal) =>
      request('GET', '/api/v1/generation/settings', generationSettingsResponseSchema, undefined, signal),
    writeGenerationSettings: (input) =>
      request('PUT', '/api/v1/generation/settings', generationSettingsResponseSchema, input),
    listGenerationImages: async (projectId, signal) => {
      const envelope = await request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/generation/images`, generationImageListResponseSchema, undefined, signal);
      return envelope.items;
    },
    generateImage: (projectId, input) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/generation/images`, imageGenerationResponseSchema, input),

    readVideoStatus: (signal) =>
      request('GET', '/api/v1/video/status', videoEngineStatusResponseSchema, undefined, signal),
    listVideoModels: async (projectId, signal) => {
      const params = new URLSearchParams();
      params.set('includeGlobal', 'true');
      const envelope = await request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/video/models?${params.toString()}`,
        videoModelListResponseSchema,
        undefined,
        signal,
      );
      return envelope.items;
    },
    createVideoModel: (input) => request('POST', '/api/v1/video/models', videoModelResponseSchema, input),
    approveVideoModel: (modelId) =>
      request('POST', `/api/v1/video/models/${encodeURIComponent(modelId)}/approve`, videoModelActionResponseSchema, {}),
    archiveVideoModel: (modelId) =>
      request('POST', `/api/v1/video/models/${encodeURIComponent(modelId)}/archive`, videoModelActionResponseSchema, {}),
    generateVideo: (projectId, input) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/video/generations`,
        videoGenerationResponseSchema,
        input,
      ),
    listVideoVariants: async (projectId, sceneId, signal) => {
      const params = new URLSearchParams();
      params.set('sceneId', sceneId);
      const envelope = await request(
        'GET',
        `/api/v1/projects/${encodeURIComponent(projectId)}/video/variants?${params.toString()}`,
        videoVariantListResponseSchema,
        undefined,
        signal,
      );
      return envelope.items;
    },
    decideVideoVariant: (projectId, variantId, decision) =>
      request(
        'POST',
        `/api/v1/projects/${encodeURIComponent(projectId)}/video/variants/${encodeURIComponent(variantId)}/decision`,
        videoVariantResponseSchema,
        { decision },
      ),
  };
}

/** Читает тело ответа: JSON либо пустой текст. */
async function readPayload(response: Response): Promise<unknown> {
  return parsePayload(await response.text());
}

/** Разбирает тело ответа: JSON либо пустой текст. */
function parsePayload(text: string): unknown {
  if (text.trim() === '') {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/**
 * Связывает сигнал вызывающего с контроллером запроса.
 *
 * Возвращает функцию отвязки: слушатель не должен оставаться на сигнале
 * после завершения запроса.
 */
function linkAbortSignal(source: AbortSignal | undefined, target: AbortController): () => void {
  if (source === undefined) {
    return () => {};
  }
  if (source.aborted) {
    target.abort();
    return () => {};
  }
  const onAbort = (): void => target.abort();
  source.addEventListener('abort', onAbort, { once: true });
  return () => source.removeEventListener('abort', onAbort);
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

/** Собирает query-строку страницы журнала задачи. */
function buildJobLogQuery(options: JobLogListOptions | undefined): string {
  if (options === undefined) {
    return '';
  }

  const params = new URLSearchParams();
  if (options.limit !== undefined) {
    params.set('limit', String(options.limit));
  }
  if (options.before !== undefined) {
    params.set('before', String(options.before));
  }

  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/**
 * Отправляет multipart через `XMLHttpRequest`.
 *
 * Транспорт выбран ради прогресса отправки: `fetch` его не сообщает.
 * Отмена сигнала прерывает передачу, а сетевая ошибка даёт отказ
 * «backend недоступен».
 */
function sendUpload(
  url: string,
  form: FormData,
  options: AssetImportOptions,
): Promise<{ readonly status: number; readonly body: string }> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted === true) {
      reject(createAbortError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('accept', 'application/json');
    xhr.setRequestHeader('x-mig-request', '1');

    const detach = (): void => options.signal?.removeEventListener('abort', onAbort);
    const onAbort = (): void => xhr.abort();

    if (xhr.upload !== undefined) {
      xhr.upload.onprogress = (event: ProgressEvent): void => {
        options.onProgress?.({
          loadedBytes: event.loaded,
          totalBytes: event.lengthComputable ? event.total : null,
        });
      };
    }

    xhr.onload = (): void => {
      detach();
      resolve({ status: xhr.status, body: xhr.responseText });
    };
    xhr.onerror = (): void => {
      detach();
      reject(
        new ApiError({
          code: BACKEND_UNAVAILABLE_CODE,
          message: 'Backend недоступен: проверьте, что процесс студии запущен.',
          status: 0,
        }),
      );
    };
    xhr.onabort = (): void => {
      detach();
      reject(createAbortError());
    };

    options.signal?.addEventListener('abort', onAbort, { once: true });
    xhr.send(form);
  });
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

/** Форматирует предел ожидания для сообщения об отказе. */
function formatTimeout(timeoutMs: number): string {
  if (timeoutMs < 1000) {
    return `${timeoutMs} мс`;
  }
  return `${Math.round(timeoutMs / 1000)} с`;
}
