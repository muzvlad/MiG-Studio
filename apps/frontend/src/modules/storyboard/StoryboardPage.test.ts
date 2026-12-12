/**
 * Тесты страницы сценария и раскадровки.
 *
 * Проверяются три наблюдаемых свойства (TC-25-15): лист кадров
 * показывает постановку кадра с хронометражом, строки сценария добавляются
 * в выбранный кадр, а команда синхронизации переносит реплики в постановку
 * сцены.
 */
import { describe, expect, it, vi } from 'vitest';
import type {
  EpisodeScriptResponse,
  ScriptLineCreateRequest,
  ScriptSyncResponse,
  StoryboardResponse,
} from '@mig-studio/contracts';

import StoryboardPage from './StoryboardPage.vue';
import { mountWithApi } from '../../test/harness';
import type { ApiClient } from '../../shared/api/client';

const PROJECT_ID = 'project-1';
const EPISODE_ID = 'episode-1';
const SCENE_ID = 'scene-1';
const CHARACTER_ID = 'character-1';

/** Ревизия сценария в статусе `draft`. */
function script(): EpisodeScriptResponse {
  return {
    id: 'script-1',
    projectId: PROJECT_ID,
    episodeId: EPISODE_ID,
    title: 'Сценарий первого эпизода',
    logline: 'Мирон и Гера считают звёзды.',
    synopsis: 'Ночная сцена в комнате Геры.',
    status: 'draft',
    sceneCount: 1,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    submittedAt: null,
    approvedAt: null,
    archivedAt: null,
  };
}

/** Лист кадров с одним кадром и одной репликой. */
function board(): StoryboardResponse {
  return {
    projectId: PROJECT_ID,
    episodeId: EPISODE_ID,
    script: script(),
    shots: [
      {
        sceneId: SCENE_ID,
        number: 1,
        title: 'В комнате',
        heading: 'ИНТ. КОМНАТА ГЕРА — НОЧЬ',
        description: '',
        shotType: 'medium',
        cameraMovement: 'static',
        durationMs: 2000,
        startMs: 0,
        locationId: 'location-1',
        locationName: 'Комната Геры',
        backgroundAssetId: null,
        characters: [{ characterId: CHARACTER_ID, name: 'Гера' }],
        lines: [
          {
            id: 'line-1',
            kind: 'dialogue',
            characterId: CHARACTER_ID,
            characterName: 'Гера',
            text: 'Смотри, Мирон, там созвездие!',
            estimatedDurationMs: 2400,
          },
        ],
        estimatedDialogueMs: 2400,
        overflowMs: 400,
      },
    ],
    totalDurationMs: 2000,
    targetDurationMs: 180_000,
  };
}

/** API-заглушка страницы: лист кадров, справочники и действия. */
function apiStub() {
  return {
    getStoryboard: vi.fn(async (_episodeId: string, _signal?: AbortSignal) => board()),
    listLocations: vi.fn(async (_projectId: string, _signal?: AbortSignal) => [
      {
        id: 'location-1',
        projectId: PROJECT_ID,
        name: 'Комната Геры',
        description: 'Уютная комната',
        backgroundAssetId: null,
        status: 'approved' as const,
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
    ]),
    listCharacters: vi.fn(async (_projectId: string, _signal?: AbortSignal) => [
      {
        id: CHARACTER_ID,
        projectId: PROJECT_ID,
        name: 'Гера',
        description: '',
        age: '',
        height: '',
        appearanceFeatures: '',
        personalityFeatures: '',
        speechStyle: '',
        approvalStatus: 'approved' as const,
        additionalMetadata: {},
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
    ]),
    createScriptLine: vi.fn(
      async (_sceneId: string, _input: ScriptLineCreateRequest) => ({
        id: 'line-2',
        projectId: PROJECT_ID,
        sceneId: SCENE_ID,
        sortOrder: 1,
        kind: 'dialogue' as const,
        characterId: CHARACTER_ID,
        characterName: 'Гера',
        text: 'Ещё одна реплика',
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      }),
    ),
    syncSceneScript: vi.fn(async (_sceneId: string): Promise<ScriptSyncResponse> => ({
      sceneId: SCENE_ID,
      syncedLineCount: 1,
      linkedCharacterCount: 1,
      composition: { version: 1, layers: [], dialogue: [] },
    })),
  } satisfies Partial<ApiClient>;
}

describe('страница сценария и раскадровки', () => {
  it('показывает лист кадров с постановкой и хронометражом', async () => {
    const wrapper = await mountWithApi(StoryboardPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('ИНТ. КОМНАТА ГЕРА — НОЧЬ');
    });

    expect(wrapper.text()).toContain('medium');
    expect(wrapper.text()).toContain('Комната Геры');
    expect(wrapper.text()).toContain('Смотри, Мирон, там созвездие!');
    expect(wrapper.text()).toContain('перебор 0.40 с');
    expect(wrapper.text()).toContain('2.00 с');
  });

  it('добавляет реплику в выбранный кадр с персонажем', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(StoryboardPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('ИНТ. КОМНАТА ГЕРА — НОЧЬ');
    });

    const characterSelect = wrapper
      .findAll('select')
      .find((select) => select.findAll('option').some((option) => option.text() === 'Гера'));
    await characterSelect?.setValue(CHARACTER_ID);

    const textInput = wrapper
      .findAll('input[type="text"]')
      .find((input) => input.attributes('placeholder') === 'Текст реплики или действия');
    await textInput?.setValue('Ещё одна реплика');

    const addButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Добавить строку');
    await addButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.createScriptLine).toHaveBeenCalledTimes(1);
    });

    const [sceneId, payload] = api.createScriptLine.mock.calls[0] ?? [];
    expect(sceneId).toBe(SCENE_ID);
    expect(payload).toMatchObject({
      kind: 'dialogue',
      text: 'Ещё одна реплика',
      characterId: CHARACTER_ID,
    });
  });

  it('переносит реплики сценария в постановку сцены', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(StoryboardPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('ИНТ. КОМНАТА ГЕРА — НОЧЬ');
    });

    const syncButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Синхронизировать с постановкой');
    await syncButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.syncSceneScript).toHaveBeenCalledTimes(1);
    });

    expect(api.syncSceneScript.mock.calls[0]?.[0]).toBe(SCENE_ID);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Реплики перенесены в постановку.');
    });
  });

  it('показывает состояние сценария и позволяет сохранить правку', async () => {
    const api = {
      ...apiStub(),
      updateEpisodeScript: vi.fn(async (_episodeId: string, _input: { title: string }) => ({
        ...script(),
        title: 'Новое название',
      })),
    } satisfies Partial<ApiClient>;

    const wrapper = await mountWithApi(StoryboardPage, {
      props: { projectId: PROJECT_ID, episodeId: EPISODE_ID },
      api,
    });

    await vi.waitFor(() => {
      const titleInput = wrapper
        .findAll('input[type="text"]')
        .find((input) => input.attributes('placeholder') === 'Название сценария');
      expect((titleInput?.element as HTMLInputElement | undefined)?.value).toBe(
        'Сценарий первого эпизода',
      );
    });

    const saveButton = wrapper.findAll('button').find((button) => button.text() === 'Сохранить');
    await saveButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.updateEpisodeScript).toHaveBeenCalledTimes(1);
    });
  });
});
