/**
 * Тесты страницы локальной генерации изображений.
 *
 * Проверяются наблюдаемые свойства (TC-28-16, `docs/TEST_SPECIFICATION.md`,
 * ISSUE-28): страница показывает состояние локального сервера, реестр моделей
 * с лицензией и форму генерации; модель без утверждения и разрешённой лицензии
 * не попадает в форму.
 */
import { describe, expect, it, vi } from 'vitest';
import type {
  GenerationImageResponse,
  GenerationModelResponse,
  GenerationStatusResponse,
  ImageGenerationRequest,
} from '@mig-studio/contracts';

import GenerationPage from './GenerationPage.vue';
import { mountWithApi } from '../../test/harness';
import type { ApiClient } from '../../shared/api/client';
import {
  composition,
  engineStatus,
  videoModel,
} from '../video/video-test-fixtures';

const PROJECT_ID = 'project-1';

/** Модель генерации в реестре. */
function model(overrides: Partial<GenerationModelResponse> = {}): GenerationModelResponse {
  return {
    id: 'model-1',
    projectId: PROJECT_ID,
    name: 'sdxl base',
    provider: 'comfyui',
    version: '1.0',
    modelFileName: 'sdxl_base.safetensors',
    licenseId: 'creativeml-openrail-m',
    licenseSummary: 'Коммерческое использование разрешено',
    sourceUrl: 'https://huggingface.co/stabilityai/sdxl-base-1.0',
    commercialUseStatus: 'approved',
    status: 'approved',
    availability: 'available',
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    ...overrides,
  };
}

/** Состояние локального сервера генерации. */
function status(overrides: Partial<GenerationStatusResponse> = {}): GenerationStatusResponse {
  return {
    available: true,
    endpoint: 'http://127.0.0.1:8188',
    version: '0.47.0',
    reason: null,
    rootConfigured: true,
    checkpoints: ['sdxl_base.safetensors'],
    checkedAt: '2026-12-12T00:00:00.000Z',
    ...overrides,
  };
}

/** Задача генерации в списке. */
function image(overrides: Partial<GenerationImageResponse> = {}): GenerationImageResponse {
  return {
    jobId: 'job-1',
    status: 'completed',
    modelName: 'sdxl base',
    prompt: 'Уютная комната Геры',
    category: 'backgrounds',
    assetName: 'Комната Геры, день',
    width: 1024,
    height: 768,
    seed: 24_680,
    assetId: 'asset-1',
    errorCode: null,
    errorMessage: null,
    createdAt: '2026-12-12T00:00:00.000Z',
    finishedAt: '2026-12-12T00:01:00.000Z',
    ...overrides,
  };
}

/** API-заглушка раздела генерации. */
function apiStub() {
  return {
    readGenerationStatus: vi.fn(async (_signal?: AbortSignal) => status()),
    readGenerationSettings: vi.fn(async (_signal?: AbortSignal) => ({
      endpoint: 'http://127.0.0.1:8188',
      root: 'D:\\ComfyUI',
    })),
    listGenerationModels: vi.fn(async (_projectId: string, _signal?: AbortSignal) => [model()]),
    listGenerationImages: vi.fn(async (_projectId: string, _signal?: AbortSignal) => [image()]),
    approveGenerationModel: vi.fn(async (_modelId: string) => ({
      id: 'model-1',
      status: 'approved' as const,
    })),
    archiveGenerationModel: vi.fn(async (_modelId: string) => ({
      id: 'model-1',
      status: 'archived' as const,
    })),
    generateImage: vi.fn(async (_projectId: string, _input: ImageGenerationRequest) => ({
      jobId: 'job-2',
      status: 'queued',
      width: 1024,
      height: 768,
      seed: 1,
    })),
    readVideoStatus: vi.fn(async (_signal?: AbortSignal) => engineStatus()),
    listVideoModels: vi.fn(async (_projectId: string, _signal?: AbortSignal) => [videoModel()]),
    listEpisodes: vi.fn(async (_projectId: string, _signal?: AbortSignal) => []),
    listScenes: vi.fn(async (_episodeId: string, _signal?: AbortSignal) => []),
    getSceneComposition: vi.fn(async (_sceneId: string, _signal?: AbortSignal) => composition()),
  } satisfies Partial<ApiClient>;
}

describe('раздел локальной генерации', () => {
  it('показывает состояние локального сервера', async () => {
    const wrapper = await mountWithApi(GenerationPage, {
      props: { projectId: PROJECT_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('http://127.0.0.1:8188');
    });

    expect(wrapper.text()).toContain('0.47.0');
    expect(wrapper.text()).toContain('sdxl_base.safetensors');
  });

  it('показывает причину недоступности сервера', async () => {
    const wrapper = await mountWithApi(GenerationPage, {
      props: { projectId: PROJECT_ID },
      api: {
        ...apiStub(),
        readGenerationStatus: vi.fn(async () =>
          status({ available: false, version: null, reason: 'not_reachable' }),
        ),
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('сервер не отвечает');
    });
  });

  it('показывает реестр моделей с лицензией', async () => {
    const wrapper = await mountWithApi(GenerationPage, {
      props: { projectId: PROJECT_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('sdxl base');
    });

    expect(wrapper.text()).toContain('creativeml-openrail-m');
    expect(wrapper.text()).toContain('Коммерческое использование разрешено');
    expect(wrapper.text()).toContain('файл найден');
  });

  it('утверждает черновик модели', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(GenerationPage, {
      props: { projectId: PROJECT_ID },
      api: {
        ...api,
        listGenerationModels: vi.fn(async () => [model({ status: 'draft' })]),
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('sdxl base');
    });

    const approveButton = wrapper.findAll('button').find((button) => button.text() === 'Утвердить');
    await approveButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.approveGenerationModel).toHaveBeenCalledTimes(1);
    });

    expect(api.approveGenerationModel.mock.calls[0]?.[0]).toBe('model-1');
  });

  it('не показывает в форме модель без разрешённой лицензии', async () => {
    const wrapper = await mountWithApi(GenerationPage, {
      props: { projectId: PROJECT_ID },
      api: {
        ...apiStub(),
        listGenerationModels: vi.fn(async () => [
          model({ commercialUseStatus: 'review_required' }),
        ]),
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('sdxl base');
    });

    const modelSelect = wrapper
      .findAll('select')
      .find((select) => select.findAll('option').some((option) => option.text() === 'Выберите утверждённую модель'));
    expect(modelSelect).toBeDefined();
    const options = modelSelect?.findAll('option') ?? [];
    expect(options.length).toBe(1);
    expect(options[0]?.text()).toBe('Выберите утверждённую модель');
  });

  it('ставит генерацию в очередь с выбранной моделью', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(GenerationPage, {
      props: { projectId: PROJECT_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('sdxl base');
    });

    const modelSelect = wrapper
      .findAll('select')
      .find((select) => select.findAll('option').some((option) => option.text() === 'sdxl base 1.0'));
    await modelSelect?.setValue('model-1');

    const promptArea = wrapper.find('textarea');
    await promptArea.setValue('Уютная комната Геры');

    const nameInput = wrapper
      .findAll('input[type="text"]')
      .find((input) => input.attributes('placeholder') === 'Комната Геры, день');
    await nameInput?.setValue('Комната Геры, день');

    const submitButton = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Поставить в очередь');
    await submitButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.generateImage).toHaveBeenCalledTimes(1);
    });

    const payload = api.generateImage.mock.calls[0]?.[1] as ImageGenerationRequest;
    expect(payload.modelId).toBe('model-1');
    expect(payload.prompt).toBe('Уютная комната Геры');
    expect(payload.name).toBe('Комната Геры, день');
    expect(payload.category).toBe('backgrounds');
  });

  it('показывает задачи генерации и созданный материал', async () => {
    const wrapper = await mountWithApi(GenerationPage, {
      props: { projectId: PROJECT_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Комната Геры, день');
    });

    expect(wrapper.text()).toContain('материал создан');
    expect(wrapper.text()).toContain('1024×768');
  });

  it('показывает блок видеодвижка и форму видеогенерации', async () => {
    const wrapper = await mountWithApi(GenerationPage, {
      props: { projectId: PROJECT_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Видеодвижок');
    });

    expect(wrapper.text()).toContain('Новая видеогенерация');
    expect(wrapper.text()).toContain('wan 2.2 ti2v 5b 1.0');
    expect(wrapper.text()).toContain('1280×704');
  });
});
