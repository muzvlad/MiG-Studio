/**
 * Тесты страницы библиотеки анимационных клипов.
 *
 * Проверяются три наблюдаемых свойства (TC-24-12…TC-24-14): страница показывает
 * клипы проекта, позволяет завести новый клип и рисует движение клипа на
 * персонаже тем же кодом, что и worker при сборке кадра.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AnimationClipCreateRequest,
  AnimationClipDocument,
  AnimationClipResponse,
  CharacterProductionProfileResponse,
} from '@mig-studio/contracts';

import AnimationClipsPage from './AnimationClipsPage.vue';
import { mountWithApi } from '../../test/harness';
import type { ApiClient } from '../../shared/api/client';

const PROJECT_ID = 'project-1';
const CHARACTER_ID = 'character-1';

/** Клип библиотеки с движением персонажа по вертикали. */
function clip(
  overrides: Partial<AnimationClipResponse> = {},
): AnimationClipResponse {
  return {
    id: 'clip-1',
    projectId: PROJECT_ID,
    name: 'дыхание',
    category: 'idle',
    status: 'approved',
    document: {
      version: 1,
      durationMs: 2000,
      loop: true,
      tracks: [
        {
          target: 'character',
          keyframes: [
            {
              timeMs: 0,
              rotation: 0,
              offsetX: 0,
              offsetY: 0,
              scale: 1,
              opacity: 1,
              interpolation: 'linear',
            },
            {
              timeMs: 2000,
              rotation: 0,
              offsetX: 0,
              offsetY: 0.05,
              scale: 1,
              opacity: 1,
              interpolation: 'linear',
            },
          ],
        },
      ],
    },
    durationMs: 2000,
    loop: true,
    createdBy: 'local_user',
    createdAt: '2026-12-12T00:00:00.000Z',
    submittedAt: '2026-12-12T00:00:01.000Z',
    approvedAt: '2026-12-12T00:00:02.000Z',
    archivedAt: null,
    ...overrides,
  };
}

/** Профиль персонажа с одной частью и ролью кости. */
function profile(
  canvas: { width: number; height: number } = { width: 1024, height: 1024 },
): CharacterProductionProfileResponse {
  return {
    id: 'profile-1',
    projectId: PROJECT_ID,
    characterId: CHARACTER_ID,
    characterName: 'Мирон',
    approvedVersionId: 'version-1',
    versions: [
      {
        id: 'version-1',
        profileId: 'profile-1',
        versionNumber: 1,
        status: 'approved',
        document: {
          version: 1,
          canvas,
          bones: [
            {
              id: 'root',
              name: 'Корень',
              parentId: null,
              offsetX: 0.5,
              offsetY: 0.5,
              rotation: 0,
            },
          ],
          parts: [
            {
              id: 'torso',
              name: 'Торс',
              assetId: 'asset-1',
              boneId: 'root',
              pivotX: 0.5,
              pivotY: 0.5,
              offsetX: 0,
              offsetY: 0,
              rotation: 0,
              scale: 1,
              zIndex: 1,
              opacity: 1,
            },
          ],
          poses: [],
          voice: { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
          boneRoles: { body: 'root' },
        },
        createdBy: 'local_user',
        createdAt: '2026-12-12T00:00:00.000Z',
        submittedAt: null,
        approvedAt: null,
        archivedAt: null,
      },
    ],
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  };
}

/** API-заглушка страницы: клипы, персонажи и профиль. */
function apiStub(
  clips: AnimationClipResponse[] = [clip()],
  productionProfile: CharacterProductionProfileResponse = profile(),
) {
  return {
    listAnimationClips: vi.fn(async (_projectId: string, _signal?: AbortSignal) => clips),
    listCharacters: vi.fn(async (_projectId: string, _signal?: AbortSignal) => [
      {
        id: CHARACTER_ID,
        projectId: PROJECT_ID,
        name: 'Мирон',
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
    getCharacterProductionProfile: vi.fn(
      async (_characterId: string, _signal?: AbortSignal) => productionProfile,
    ),
    createAnimationClip: vi.fn(
      async (_projectId: string, _input: AnimationClipCreateRequest) =>
        clip({ id: 'clip-2', name: 'новый клип', status: 'draft' }),
    ),
    updateAnimationClip: vi.fn(
      async (_projectId: string, _clipId: string, _document: AnimationClipDocument) => clip(),
    ),
    submitAnimationClip: vi.fn(async (_projectId: string, _clipId: string) => ({
      clipId: 'clip-1',
      status: 'pending_approval' as const,
      archivedClipId: null,
    })),
    approveAnimationClip: vi.fn(async (_projectId: string, _clipId: string) => ({
      clipId: 'clip-1',
      status: 'approved' as const,
      archivedClipId: null,
    })),
    archiveAnimationClip: vi.fn(async (_projectId: string, _clipId: string) => ({
      clipId: 'clip-1',
      status: 'archived' as const,
      archivedClipId: null,
    })),
  } satisfies Partial<ApiClient>;
}

/** Подменяет `Image`: в jsdom изображения не загружаются, а предпросмотру нужен материал. */
function stubImages(): void {
  class FakeImage {
    complete = true;
    naturalWidth = 64;
    naturalHeight = 64;

    addEventListener(): void {}

    set src(_value: string) {}
  }

  vi.stubGlobal('Image', FakeImage);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('библиотека анимационных клипов', () => {
  it('показывает клипы проекта с категорией и статусом', async () => {
    const wrapper = await mountWithApi(AnimationClipsPage, {
      props: { projectId: PROJECT_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('дыхание');
    });

    expect(wrapper.text()).toContain('idle');
    expect(wrapper.text()).toContain('всего: 1');
    expect(wrapper.find('canvas[data-testid="animation-canvas"]').exists()).toBe(true);
  });

  it('сохраняет пропорции неквадратного холста в предпросмотре', async () => {
    const wrapper = await mountWithApi(AnimationClipsPage, {
      props: { projectId: PROJECT_ID },
      api: apiStub([clip()], profile({ width: 330, height: 750 })),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('дыхание');
    });

    const characterSelect = wrapper
      .findAll('select')
      .find((select) => select.findAll('option').some((option) => option.text() === 'Мирон'));
    await characterSelect?.setValue(CHARACTER_ID);

    await vi.waitFor(() => {
      const element = wrapper.find('canvas').element as HTMLCanvasElement;
      expect(element.width).toBe(211);
      expect(element.height).toBe(480);
    });

    wrapper.unmount();
  });

  it('заводит новый клип по имени и категории', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(AnimationClipsPage, {
      props: { projectId: PROJECT_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('дыхание');
    });

    const nameInput = wrapper.find('input[type="text"]');
    await nameInput.setValue('машет рукой');
    const categorySelect = wrapper.findAll('select').at(0);
    await categorySelect?.setValue('gesture');

    const createButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Создать черновик');
    await createButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.createAnimationClip).toHaveBeenCalledTimes(1);
    });

    const payload = api.createAnimationClip.mock.calls[0]?.[1];
    expect(payload?.name).toBe('машет рукой');
    expect(payload?.category).toBe('gesture');
  });

  it('предпросмотр рисует персонажа с применённым клипом', async () => {
    stubImages();
    const wrapper = await mountWithApi(AnimationClipsPage, {
      props: { projectId: PROJECT_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('дыхание');
    });

    const context = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(),
      fillStyle: '',
      globalAlpha: 1,
    };
    const element = wrapper.find('canvas').element as HTMLCanvasElement;
    Object.defineProperty(element, 'getContext', {
      value: vi.fn(() => context as unknown as CanvasRenderingContext2D),
      configurable: true,
    });

    // Персонаж выбирается из списка: предпросмотр требует утверждённый профиль.
    const characterSelect = wrapper
      .findAll('select')
      .find((select) => select.findAll('option').some((option) => option.text() === 'Мирон'));
    await characterSelect?.setValue(CHARACTER_ID);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Мирон');
    });

    // Изображение части загружается один раз: первый вызов кэширует файл,
    // второй рисует его. Поэтому предпросмотр перерисовывается движением по
    // времени клипа.
    const timelineSlider = wrapper.find('[data-testid="preview-timeline"]');
    await timelineSlider.setValue(1000);

    await vi.waitFor(() => {
      expect(context.drawImage).toHaveBeenCalled();
    });

    const translateCall = context.translate.mock.calls.at(-1);
    // Собственная точка части — центр холста (0.5), дельта клипа на половине
    // клипа — 0.025: персонаж смещается вниз на 2.5 % высоты холста.
    expect(translateCall?.[1]).toBeCloseTo(480 * 0.525, 3);

    wrapper.unmount();
  });

  it('предпросмотр применяет прозрачность части из клипа', async () => {
    stubImages();
    const invisiblePartClip = clip({
      document: {
        version: 1,
        durationMs: 2000,
        loop: true,
        tracks: [
          {
            target: 'part',
            partId: 'torso',
            keyframes: [
              {
                timeMs: 0,
                rotation: 0,
                offsetX: 0,
                offsetY: 0,
                scale: 1,
                opacity: 0,
                interpolation: 'step',
              },
            ],
          },
        ],
      },
    });
    const wrapper = await mountWithApi(AnimationClipsPage, {
      props: { projectId: PROJECT_ID },
      api: apiStub([invisiblePartClip]),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('дыхание');
    });

    const context = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(),
      fillStyle: '',
      globalAlpha: 1,
    };
    const element = wrapper.find('canvas').element as HTMLCanvasElement;
    Object.defineProperty(element, 'getContext', {
      value: vi.fn(() => context as unknown as CanvasRenderingContext2D),
      configurable: true,
    });

    const characterSelect = wrapper
      .findAll('select')
      .find((select) => select.findAll('option').some((option) => option.text() === 'Мирон'));
    await characterSelect?.setValue(CHARACTER_ID);

    // Изображение части загружается лениво: первый расчёт кэширует файл,
    // а движение по времени клипа вызывает следующий расчёт и отрисовку.
    const timelineSlider = wrapper.find('[data-testid="preview-timeline"]');
    await timelineSlider.setValue(1000);

    await vi.waitFor(() => {
      expect(context.drawImage).toHaveBeenCalled();
    });

    expect(context.globalAlpha).toBe(0);
    wrapper.unmount();
  });
});
