/**
 * Тесты каталога локаций.
 *
 * Проверяются наблюдаемые свойства (TC-25-15): каталог показывает
 * места действия проекта с фоном, новая локация заводится с фоном из
 * материалов категории «фоны», а локация проводится через утверждение.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AssetResponse, LocationCreateRequest, LocationResponse } from '@mig-studio/contracts';

import LocationsPage from './LocationsPage.vue';
import { mountWithApi } from '../../test/harness';
import type { ApiClient } from '../../shared/api/client';

const PROJECT_ID = 'project-1';

/** Локация проекта в статусе `draft`. */
function location(overrides: Partial<LocationResponse> = {}): LocationResponse {
  return {
    id: 'location-1',
    projectId: PROJECT_ID,
    name: 'Комната Геры',
    description: 'Уютная комната с окном',
    backgroundAssetId: 'asset-1',
    status: 'draft',
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    ...overrides,
  };
}

/** Материал категории `backgrounds`. */
function background(): AssetResponse {
  return {
    id: 'asset-1',
    projectId: PROJECT_ID,
    episodeId: null,
    canonicalVersionId: null,
    supersedesAssetId: null,
    supersededByAssetId: null,
    sceneIds: [],
    name: 'komnata.png',
    category: 'backgrounds',
    description: '',
    storedPath: `assets/${PROJECT_ID}/asset-1/background.png`,
    mimeType: 'image/png',
    sizeBytes: 1024,
    checksumSha256: 'a'.repeat(64),
    status: 'approved',
    isCanonical: false,
    metadata: {},
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  };
}

/** API-заглушка каталога локаций. */
function apiStub() {
  return {
    listLocations: vi.fn(async (_projectId: string, _signal?: AbortSignal) => [location()]),
    listAssets: vi.fn(async (_projectId: string, _filter?: unknown, _signal?: AbortSignal) => [
      background(),
    ]),
    createLocation: vi.fn(
      async (_projectId: string, _input: LocationCreateRequest) =>
        location({ id: 'location-2', name: 'Двор' }),
    ),
    approveLocation: vi.fn(async (_projectId: string, _locationId: string) =>
      location({ status: 'approved' }),
    ),
  } satisfies Partial<ApiClient>;
}

describe('каталог локаций', () => {
  it('показывает локацию проекта с её фоном', async () => {
    const wrapper = await mountWithApi(LocationsPage, {
      props: { projectId: PROJECT_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Комната Геры');
    });

    expect(wrapper.text()).toContain('komnata.png');
    expect(wrapper.text()).toContain('Уютная комната с окном');
  });

  it('заводит новую локацию с выбранным фоном', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(LocationsPage, {
      props: { projectId: PROJECT_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Комната Геры');
    });

    const nameInput = wrapper
      .findAll('input[type="text"]')
      .find((input) => input.attributes('placeholder') === 'Комната Геры');
    await nameInput?.setValue('Двор');

    const backgroundSelect = wrapper
      .findAll('select')
      .find((select) => select.findAll('option').some((option) => option.text() === 'komnata.png'));
    await backgroundSelect?.setValue('asset-1');

    const createButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Создать локацию');
    await createButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.createLocation).toHaveBeenCalledTimes(1);
    });

    const payload = api.createLocation.mock.calls[0]?.[1];
    expect(payload?.name).toBe('Двор');
    expect(payload?.backgroundAssetId).toBe('asset-1');
  });

  it('утверждает черновик локации', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(LocationsPage, {
      props: { projectId: PROJECT_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Комната Геры');
    });

    const approveButton = wrapper.findAll('button').find((button) => button.text() === 'Утвердить');
    await approveButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.approveLocation).toHaveBeenCalledTimes(1);
    });

    expect(api.approveLocation.mock.calls[0]?.[1]).toBe('location-1');
  });
});
