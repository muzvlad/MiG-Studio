/**
 * Тесты страницы монтажа эпизода.
 *
 * Проверяются наблюдаемые свойства страницы (TC-26-17): монтажный лист
 * показывает кадры с хронометражом и переходами, переход сохраняется для
 * выбранного кадра, аудиодорожка добавляется из материалов проекта, а сборка
 * эпизода ставится в очередь.
 *
 * Панель контроля качества (TC-27-16) показывает находки проверки, состояние
 * кадров сцен и запускает проверку и пакетный рендер.
 */
import { describe, expect, it, vi } from 'vitest';
import type {
  EpisodePreflightResponse,
  EpisodeTimelineResponse,
  TimelineAudioTrack,
} from '@mig-studio/contracts';

import AssemblyPage from './AssemblyPage.vue';
import { mountWithApi } from '../../test/harness';
import type { ApiClient } from '../../shared/api/client';

const PROJECT_ID = 'project-1';
const EPISODE_ID = 'episode-1';
const SCENE_ID = 'scene-1';
const ASSET_ID = 'asset-1';

/** Монтажный лист с двумя кадрами, переходом и одной дорожкой. */
function timeline(): EpisodeTimelineResponse {
  return {
    projectId: PROJECT_ID,
    episodeId: EPISODE_ID,
    shots: [
      {
        sceneId: SCENE_ID,
        number: 1,
        title: 'В комнате',
        heading: 'ИНТ. КОМНАТА ГЕРА — НОЧЬ',
        durationMs: 2000,
        startMs: 0,
        transition: { type: 'dissolve', durationMs: 500 },
        transitionStartMs: 1500,
        rendered: true,
        renderJobId: 'job-1',
        characters: [{ characterId: 'character-1', name: 'Гера' }],
      },
      {
        sceneId: 'scene-2',
        number: 2,
        title: 'На балконе',
        heading: null,
        durationMs: 3000,
        startMs: 1500,
        transition: null,
        transitionStartMs: 4500,
        rendered: false,
        renderJobId: null,
        characters: [],
      },
    ],
    audioTracks: [
      {
        id: 'track-1',
        name: 'Музыка — вступление',
        kind: 'music',
        assetId: ASSET_ID,
        assetName: 'Музыка.wav',
        startMs: 200,
        durationMs: 4000,
        volume: 0.3,
        muted: false,
      },
    ],
    totalDurationMs: 4500,
    targetDurationMs: 180_000,
    masterProfile: {
      id: 'profile-master',
      role: 'master',
      name: 'Мастер',
      aspectRatio: '16:9',
      width: 1920,
      height: 1080,
    },
    adaptedProfile: {
      id: 'profile-adapted',
      role: 'adapted',
      name: 'Вертикальный',
      aspectRatio: '9:16',
      width: 1080,
      height: 1920,
    },
    adaptationCheck: {
      passed: true,
      policy: 'crop_center',
      safeArea: { top: 0.1, bottom: 0.2, left: 0.05, right: 0.05 },
      violations: [],
    },
    rendersReady: false,
  };
}

/** Дорожка после создания. */
function track(): TimelineAudioTrack {
  return {
    id: 'track-2',
    name: 'Шум ветра',
    kind: 'sound_effects',
    assetId: ASSET_ID,
    assetName: 'Музыка.wav',
    startMs: 0,
    durationMs: 4000,
    volume: 0.5,
    muted: false,
  };
}

/** Отчёт контроля качества с одной находкой и устаревшим кадром. */
function preflight(): EpisodePreflightResponse {
  return {
    episodeId: EPISODE_ID,
    projectId: PROJECT_ID,
    checkedAt: '2026-12-12T00:00:00.000Z',
    passed: true,
    readyToAssemble: false,
    errorCount: 0,
    warningCount: 1,
    findings: [
      {
        code: 'PREFLIGHT_RENDER_STALE',
        severity: 'warning',
        sceneId: SCENE_ID,
        subject: null,
        message: 'Рендер сцены устарел: состав кадра изменился.',
      },
    ],
    scenes: [
      {
        sceneId: SCENE_ID,
        number: 1,
        title: 'В комнате',
        current: false,
        staleJobId: 'job-old',
      },
      {
        sceneId: 'scene-2',
        number: 2,
        title: 'На балконе',
        current: false,
        staleJobId: null,
      },
    ],
  };
}

/** API-заглушка страницы: таймлайн, материалы и действия монтажа. */
function apiStub() {
  return {
    getEpisodeTimeline: vi.fn(async (_episodeId: string, _signal?: AbortSignal) => timeline()),
    getEpisodePreflight: vi.fn(async (_episodeId: string, _signal?: AbortSignal) => preflight()),
    listAssets: vi.fn(async (_projectId: string, _filter?: unknown, _signal?: AbortSignal) => [
      {
        id: ASSET_ID,
        projectId: PROJECT_ID,
        episodeId: null,
        name: 'Музыка.wav',
        category: 'music' as const,
        description: '',
        storedPath: `assets/${PROJECT_ID}/${ASSET_ID}/music.wav`,
        mimeType: 'audio/wav',
        sizeBytes: 1024,
        checksumSha256: 'a'.repeat(64),
        status: 'approved' as const,
        isCanonical: false,
        canonicalVersionId: null,
        supersedesAssetId: null,
        supersededByAssetId: null,
        sceneIds: [],
        metadata: {},
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
    ]),
    saveEpisodeTransition: vi.fn(
      async (_episodeId: string, _sceneId: string, _input: unknown) => timeline(),
    ),
    deleteEpisodeTransition: vi.fn(async (_episodeId: string, _sceneId: string) => timeline()),
    createEpisodeAudioTrack: vi.fn(async (_episodeId: string, _input: unknown) => track()),
    updateEpisodeAudioTrack: vi.fn(
      async (_episodeId: string, _trackId: string, _input: unknown) => track(),
    ),
    deleteEpisodeAudioTrack: vi.fn(async (_episodeId: string, _trackId: string) => undefined),
    renderEpisodeScenes: vi.fn(async (_episodeId: string) => ({
      episodeId: EPISODE_ID,
      enqueued: [{ sceneId: SCENE_ID, jobId: 'job-2' }],
      reused: [{ sceneId: 'scene-2', jobId: 'job-1' }],
      skipped: [],
    })),
    assembleEpisode: vi.fn(async (_episodeId: string, _input: unknown) => ({
      jobId: 'job-3',
      episodeId: EPISODE_ID,
      status: 'queued' as const,
      totalDurationMs: 4500,
      shotCount: 2,
    })),
  } satisfies Partial<ApiClient>;
}

describe('страница монтажа эпизода', () => {
  it('показывает монтажный лист с кадрами, переходом и дорожкой', async () => {
    const wrapper = await mountWithApi(AssemblyPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('ИНТ. КОМНАТА ГЕРА — НОЧЬ');
    });

    expect(wrapper.text()).toContain('На балконе');
    expect(wrapper.text()).toContain('2.00 с');
    expect(wrapper.text()).toContain('4.50 с');
    expect(wrapper.text()).toContain('Музыка — вступление');
    expect(wrapper.text()).toContain('нужен рендер');
  });

  it('сохраняет переход для выбранного кадра', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(AssemblyPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('ИНТ. КОМНАТА ГЕРА — НОЧЬ');
    });

    const shotSelect = wrapper
      .findAll('select')
      .find((select) =>
        select.findAll('option').some((option) => option.text().includes('ИНТ. КОМНАТА ГЕРА')),
      );
    await shotSelect?.setValue(SCENE_ID);

    const saveButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Сохранить переход');
    await saveButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.saveEpisodeTransition).toHaveBeenCalledTimes(1);
    });

    const [episodeId, sceneId, payload] = api.saveEpisodeTransition.mock.calls[0] ?? [];
    expect(episodeId).toBe(EPISODE_ID);
    expect(sceneId).toBe(SCENE_ID);
    expect(payload).toMatchObject({ type: 'dissolve', durationMs: 500 });
  });

  it('добавляет аудиодорожку из материалов проекта', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(AssemblyPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Музыка — вступление');
    });

    const nameInput = wrapper
      .findAll('input[type="text"]')
      .find((input) => input.attributes('placeholder') === 'Музыка — вступление');
    await nameInput?.setValue('Шум ветра');

    const assetSelect = wrapper
      .findAll('select')
      .find((select) =>
        select.findAll('option').some((option) => option.text().includes('Музыка.wav')),
      );
    await assetSelect?.setValue(ASSET_ID);

    const addButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Добавить дорожку');
    await addButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.createEpisodeAudioTrack).toHaveBeenCalledTimes(1);
    });

    const [episodeId, payload] = api.createEpisodeAudioTrack.mock.calls[0] ?? [];
    expect(episodeId).toBe(EPISODE_ID);
    expect(payload).toMatchObject({
      name: 'Шум ветра',
      kind: 'music',
      assetId: ASSET_ID,
    });
  });

  it('ставит сборку эпизода в очередь', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(AssemblyPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('ИНТ. КОМНАТА ГЕРА — НОЧЬ');
    });

    const assembleButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Собрать эпизод');
    await assembleButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.assembleEpisode).toHaveBeenCalledTimes(1);
    });

    const [episodeId, payload] = api.assembleEpisode.mock.calls[0] ?? [];
    expect(episodeId).toBe(EPISODE_ID);
    expect(payload).toMatchObject({ includeAdapted: true, includePreview: true });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Сборка эпизода поставлена в очередь.');
    });
  });

  it('ставит рендер всех сцен эпизода в очередь', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(AssemblyPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('ИНТ. КОМНАТА ГЕРА — НОЧЬ');
    });

    const renderButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Отрендерить сцены');
    await renderButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.renderEpisodeScenes).toHaveBeenCalledTimes(1);
    });

    expect(api.renderEpisodeScenes.mock.calls[0]?.[0]).toBe(EPISODE_ID);
  });

  it('TC-27-16: панель контроля качества показывает находки и состояние кадров', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(AssemblyPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Рендер сцены устарел');
    });

    expect(api.getEpisodePreflight).toHaveBeenCalledTimes(1);
    expect(wrapper.text()).toContain('PREFLIGHT_RENDER_STALE');
    expect(wrapper.text()).toContain('нужен рендер');
    expect(wrapper.text()).toContain('устарел');
    expect(wrapper.text()).toContain('ошибок: 0 · предупреждений: 1');
  });

  it('TC-27-16: проверка готовности запускается по кнопке', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(AssemblyPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Рендер сцены устарел');
    });

    const checkButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Проверить готовность');
    await checkButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.getEpisodePreflight).toHaveBeenCalledTimes(2);
    });

    expect(api.getEpisodePreflight.mock.calls[1]?.[0]).toBe(EPISODE_ID);
  });

  it('TC-27-16: пакетный рендер показывает переиспользованные кадры', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(AssemblyPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('ИНТ. КОМНАТА ГЕРА — НОЧЬ');
    });

    const renderButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Отрендерить сцены');
    await renderButton?.trigger('click');

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('переиспользовано: 1');
    });
  });
});
