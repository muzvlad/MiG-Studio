/**
 * Общие заготовки тестов видеомодуля (SPEC-012, этап D).
 *
 * Заготовки повторяют форму ответов API этапа C: тесты интерфейса проверяют
 * поведение страницы на настоящих контрактах, а не на выдуманных объектах.
 */
import type {
  JobResponse,
  SceneCompositionResponse,
  VideoEngineStatusResponse,
  VideoModelResponse,
  VideoVariantResponse,
} from '@mig-studio/contracts';

export const PROJECT_ID = 'project-1';
export const SCENE_ID = 'scene-1';

/** Состояние локального видеодвижка. */
export function engineStatus(
  overrides: Partial<VideoEngineStatusResponse> = {},
): VideoEngineStatusResponse {
  return {
    available: true,
    endpoint: 'http://127.0.0.1:8188',
    version: '0.49.0',
    reason: null,
    rootConfigured: true,
    workflowSupported: true,
    missingNodes: [],
    workflowVersion: 1,
    checkedAt: '2026-12-16T00:00:00.000Z',
    ...overrides,
  };
}

/** Видеомодель в реестре. */
export function videoModel(
  overrides: Partial<VideoModelResponse> = {},
): VideoModelResponse {
  return {
    id: 'video-model-1',
    projectId: null,
    name: 'wan 2.2 ti2v 5b',
    provider: 'comfyui',
    version: '1.0',
    diffusionModel: {
      fileName: 'wan2.2_ti2v_5B_fp16.safetensors',
      sizeBytes: 9_999_658_848,
      sha256: 'a'.repeat(64),
      status: 'verified',
    },
    textEncoder: {
      fileName: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
      sizeBytes: 6_735_906_897,
      sha256: 'b'.repeat(64),
      status: 'verified',
    },
    vae: {
      fileName: 'wan2.2_vae.safetensors',
      sizeBytes: 1_409_400_960,
      sha256: 'c'.repeat(64),
      status: 'verified',
    },
    licenseId: 'apache-2.0',
    licenseSummary: 'Коммерческое использование разрешено',
    sourceUrl: 'https://huggingface.co/Wan-AI',
    commercialUseStatus: 'approved',
    status: 'approved',
    availability: 'available',
    createdAt: '2026-12-16T00:00:00.000Z',
    updatedAt: '2026-12-16T00:00:00.000Z',
    ...overrides,
  };
}

/** Композиция сцены с фоновым слоем. */
export function composition(
  overrides: Partial<SceneCompositionResponse> = {},
): SceneCompositionResponse {
  return {
    sceneId: SCENE_ID,
    projectId: PROJECT_ID,
    episodeId: 'episode-1',
    version: 1,
    layers: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        kind: 'background',
        name: 'Лесная тропинка',
        assetId: 'asset-background-1',
        canonicalVersionId: null,
        characterId: null,
        positionX: 0.5,
        positionY: 0.5,
        scale: 1,
        zIndex: 0,
        animation: 'static',
        startMs: 0,
        endMs: null,
        clips: [],
      },
    ],
    dialogue: [],
    updatedAt: '2026-12-16T00:00:00.000Z',
    ...overrides,
  };
}

/** Вариант видео в истории сцены. */
export function variant(
  overrides: Partial<VideoVariantResponse> = {},
): VideoVariantResponse {
  return {
    id: 'variant-1',
    projectId: PROJECT_ID,
    sceneId: SCENE_ID,
    jobId: 'job-video-1',
    modelId: 'video-model-1',
    modelName: 'wan 2.2 ti2v 5b',
    mode: 'i2v',
    profile: 'production',
    prompt: 'Мирон и Гера идут по лесу',
    negativePrompt: '',
    width: 1280,
    height: 704,
    length: 121,
    fps: 24,
    durationSeconds: 5.04,
    seed: 4242,
    steps: 20,
    cfg: 5,
    decision: 'pending',
    assetId: 'asset-video-1',
    jobStatus: 'completed',
    errorCode: null,
    errorMessage: null,
    createdAt: '2026-12-16T00:00:00.000Z',
    updatedAt: '2026-12-16T00:05:00.000Z',
    ...overrides,
  };
}

/** Задача генерации видео. */
export function videoJob(overrides: Partial<JobResponse> = {}): JobResponse {
  return {
    id: 'job-video-1',
    projectId: PROJECT_ID,
    episodeId: 'episode-1',
    sceneId: SCENE_ID,
    type: 'generate_video',
    status: 'completed',
    progress: 100,
    input: {},
    output: {
      files: [
        {
          path: 'renders/job-video-1/wan-video.mp4',
          sha256: 'd'.repeat(64),
          size: 1024,
        },
      ],
    },
    errorCode: null,
    errorMessage: null,
    attempts: 1,
    maxAttempts: 2,
    cancelRequestedAt: null,
    workerId: 'media-worker',
    protocolVersion: '1.0',
    createdAt: '2026-12-16T00:00:00.000Z',
    startedAt: '2026-12-16T00:00:01.000Z',
    finishedAt: '2026-12-16T00:05:00.000Z',
    heartbeatAt: '2026-12-16T00:05:00.000Z',
    ...overrides,
  };
}
