/**
 * Тесты страницы производственного профиля персонажа.
 *
 * Проверяются три наблюдаемых свойства (TC-23-17…TC-23-19): страница показывает
 * части и версии, утверждённая версия недоступна для правки, а предпросмотр
 * рисует части по ригу.
 */
import { describe, expect, it, vi } from 'vitest';
import type {
  CharacterProductionProfileResponse,
  CharacterProfileVersionResponse,
} from '@mig-studio/contracts';

import CharacterProductionPage from './CharacterProductionPage.vue';
import { mountWithApi } from '../../test/harness';

const CHARACTER_ID = 'character-1';
const PROJECT_ID = 'project-1';

/** Документ профиля с одной частью и одной костью. */
function document() {
  return {
    version: 1 as const,
    canvas: { width: 1024, height: 1024 },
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
  };
}

/** Версия профиля с заданным статусом. */
function version(status: CharacterProfileVersionResponse['status']): CharacterProfileVersionResponse {
  return {
    id: `version-${status}`,
    profileId: 'profile-1',
    versionNumber: status === 'approved' ? 2 : 1,
    status,
    document: document(),
    createdBy: 'local_user',
    createdAt: '2026-12-12T00:00:00.000Z',
    submittedAt: null,
    approvedAt: null,
    archivedAt: null,
  };
}

/** Профиль персонажа с заданными версиями. */
function profile(
  versions: CharacterProfileVersionResponse[],
): CharacterProductionProfileResponse {
  return {
    id: 'profile-1',
    projectId: PROJECT_ID,
    characterId: CHARACTER_ID,
    characterName: 'Мирон',
    approvedVersionId:
      versions.find((item) => item.status === 'approved')?.id ?? null,
    versions,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  };
}

/** API-заглушка страницы: профиль, материалы, голоса и эпизоды. */
function apiStub(profileValue: CharacterProductionProfileResponse) {
  return {
    getCharacterProductionProfile: vi.fn(async () => profileValue),
    listAssets: vi.fn(async () => []),
    listVoiceModels: vi.fn(async () => []),
    listEpisodes: vi.fn(async () => []),
    listScenes: vi.fn(async () => []),
    listSceneCharacterProfiles: vi.fn(async () => []),
  };
}

describe('производственный профиль персонажа', () => {
  it('показывает части, кости и версии профиля', async () => {
    const wrapper = await mountWithApi(CharacterProductionPage, {
      props: { projectId: PROJECT_ID, characterId: CHARACTER_ID },
      api: apiStub(profile([version('draft')])),
    });
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Версия 1');
    });

    expect((wrapper.find('input[type="text"]').element as HTMLInputElement).value).toBe('Торс');
    expect(wrapper.text()).toContain('Корень');
    expect(wrapper.find('canvas[data-testid="profile-canvas"]').exists()).toBe(true);
  });

  it('утверждённая версия открывается только для чтения', async () => {
    const wrapper = await mountWithApi(CharacterProductionPage, {
      props: { projectId: PROJECT_ID, characterId: CHARACTER_ID },
      api: apiStub(profile([version('approved')])),
    });
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Версия 2');
    });

    const nameInput = wrapper.find('input[type="text"]');
    expect(nameInput.attributes('disabled')).toBeDefined();

    const saveButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Сохранить');
    expect(saveButton?.attributes('disabled')).toBeDefined();
  });

  it('предпросмотр рисует части по ригу', async () => {
    const wrapper = await mountWithApi(CharacterProductionPage, {
      props: { projectId: PROJECT_ID, characterId: CHARACTER_ID },
      api: apiStub(profile([version('draft')])),
    });
    await vi.waitFor(() => {
      expect((wrapper.find('input[type="text"]').element as HTMLInputElement).value).toBe('Торс');
    });

    // В jsdom изображения не загружаются, поэтому проверяется расчёт рига:
    // опорная точка кости попадает в canvas на позиции pivot холста.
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
      drawImage: vi.fn(),
      fillStyle: '',
    };
    const element = wrapper.find('canvas').element as HTMLCanvasElement;
    Object.defineProperty(element, 'getContext', {
      value: vi.fn(() => context as unknown as CanvasRenderingContext2D),
      configurable: true,
    });

    const rotateButton = wrapper
      .findAll('button')
      .find((button) => button.text() === '+15°');
    await rotateButton?.trigger('click');
    await vi.waitFor(() => {
      expect(context.arc).toHaveBeenCalled();
    });

    expect(context.arc.mock.calls[0]?.[0]).toBeCloseTo(240);
    expect(context.arc.mock.calls[0]?.[1]).toBeCloseTo(240);

    wrapper.unmount();
  });
});
