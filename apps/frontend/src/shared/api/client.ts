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
  bibleResponseSchema,
  characterListResponseSchema,
  characterResponseSchema,
  episodeListResponseSchema,
  episodeResponseSchema,
  healthResponseSchema,
  jobAttemptListResponseSchema,
  jobLogListResponseSchema,
  jobListResponseSchema,
  jobResponseSchema,
  outputProfileListResponseSchema,
  projectListResponseSchema,
  projectResponseSchema,
  productionSettingsResponseSchema,
  sceneListResponseSchema,
  sceneResponseSchema,
  versionResponseSchema,
  type BibleResponse,
  type CharacterCreateRequest,
  type CharacterResponse,
  type CharacterUpdateRequest,
  type EpisodeCreateRequest,
  type EpisodeResponse,
  type EpisodeUpdateRequest,
  type HealthResponse,
  type JobAttemptResponse,
  type JobCreateRequest,
  type JobLogResponse,
  type JobResponse,
  type OutputProfileResponse,
  type ProjectCreateRequest,
  type ProjectResponse,
  type ProjectUpdateRequest,
  type ProductionSettingsResponse,
  type SceneCreateRequest,
  type SceneResponse,
  type SceneUpdateRequest,
  type VersionResponse,
} from '@mig-studio/contracts';
import type { z } from 'zod';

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
  listOutputProfiles(projectId: string, signal?: AbortSignal): Promise<OutputProfileResponse[]>;

  listEpisodes(projectId: string, signal?: AbortSignal): Promise<EpisodeResponse[]>;
  createEpisode(projectId: string, input: EpisodeCreateRequest): Promise<EpisodeResponse>;
  getEpisode(episodeId: string, signal?: AbortSignal): Promise<EpisodeResponse>;
  updateEpisode(episodeId: string, input: EpisodeUpdateRequest): Promise<EpisodeResponse>;

  listScenes(episodeId: string, signal?: AbortSignal): Promise<SceneResponse[]>;
  createScene(episodeId: string, input: SceneCreateRequest): Promise<SceneResponse>;
  getScene(sceneId: string, signal?: AbortSignal): Promise<SceneResponse>;
  updateScene(sceneId: string, input: SceneUpdateRequest): Promise<SceneResponse>;

  listCharacters(projectId: string, signal?: AbortSignal): Promise<CharacterResponse[]>;
  createCharacter(projectId: string, input: CharacterCreateRequest): Promise<CharacterResponse>;
  updateCharacter(characterId: string, input: CharacterUpdateRequest): Promise<CharacterResponse>;

  enqueueJob(input: JobCreateRequest): Promise<JobResponse>;
  listJobs(filter?: JobListFilter, signal?: AbortSignal): Promise<JobResponse[]>;
  getJob(jobId: string, signal?: AbortSignal): Promise<JobResponse>;
  listJobLogs(jobId: string, signal?: AbortSignal): Promise<JobLogResponse[]>;
  listJobAttempts(jobId: string, signal?: AbortSignal): Promise<JobAttemptResponse[]>;
  cancelJob(jobId: string): Promise<JobResponse>;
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
