/**
 * Тесты формы постановки генерации видео (SPEC-012, этапы D2 и D3).
 *
 * Проверяется главное требование гейта D: интерфейс не предлагает того, чего
 * движок не поддерживает, и не отправляет параметры, которые студия проигнорирует.
 *
 * 1. в форме есть только модели, которые можно использовать;
 * 2. профили `draft` и `production` показывают зафиксированные значения и не
 *    отправляют ручные параметры;
 * 3. профиль `custom` отправляет разрешение, длительность, шаги и CFG;
 * 4. ключевой кадр подтверждается, но не подменяется;
 * 5. отказ сервера показывается пользователю.
 */
import { describe, expect, it, vi } from 'vitest';
import type { VideoGenerationRequest, VideoGenerationResponse } from '@mig-studio/contracts';

import VideoGenerationForm from './VideoGenerationForm.vue';
import { mountWithApi } from '../../test/harness';
import type { ApiClient } from '../../shared/api/client';
import {
  PROJECT_ID,
  SCENE_ID,
  composition,
  videoModel,
} from './video-test-fixtures';

/** API-заглушка формы постановки. */
function apiStub() {
  return {
    listVideoModels: vi.fn(async (_projectId: string, _signal?: AbortSignal) => [videoModel()]),
    listEpisodes: vi.fn(async (_projectId: string, _signal?: AbortSignal) => []),
    listScenes: vi.fn(async (_episodeId: string, _signal?: AbortSignal) => []),
    getSceneComposition: vi.fn(async (_sceneId: string, _signal?: AbortSignal) => composition()),
    generateVideo: vi.fn(
      async (
        _projectId: string,
        _input: VideoGenerationRequest,
      ): Promise<VideoGenerationResponse> => ({
        jobId: 'job-video-1',
        status: 'queued',
        variantId: 'variant-1',
        width: 1280,
        height: 704,
        length: 121,
        fps: 24,
        durationSeconds: 5.04,
        seed: 4242,
        profile: 'production',
        mode: 'i2v',
      }),
    ),
  } satisfies Partial<ApiClient>;
}

/** Заполняет форму до готовности к запуску. */
async function fillForm(wrapper: Awaited<ReturnType<typeof mountWithApi>>): Promise<void> {
  const modelSelect = wrapper
    .findAll('select')
    .find((select) =>
      select.findAll('option').some((option) => option.text() === 'wan 2.2 ti2v 5b 1.0'),
    );
  await modelSelect?.setValue('video-model-1');

  const promptArea = wrapper.find('textarea');
  await promptArea.setValue('Мирон и Гера идут по лесу');
}

/** Находит кнопку запуска формы. */
function submitButton(wrapper: Awaited<ReturnType<typeof mountWithApi>>) {
  return wrapper.findAll('button').find((button) => button.text() === 'Поставить в очередь');
}

describe('форма постановки генерации видео', () => {
  it('предлагает только модели, которыми можно генерировать', async () => {
    const wrapper = await mountWithApi(VideoGenerationForm, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api: {
        ...apiStub(),
        listVideoModels: vi.fn(async () => [
          videoModel(),
          videoModel({ id: 'video-model-2', name: 'не утверждена', status: 'draft' }),
          videoModel({ id: 'video-model-3', name: 'без лицензии', commercialUseStatus: 'review_required' }),
          videoModel({ id: 'video-model-4', name: 'без файлов', availability: 'missing' }),
        ]),
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b 1.0');
    });

    const modelSelect = wrapper
      .findAll('select')
      .find((select) =>
        select.findAll('option').some((option) => option.text() === 'wan 2.2 ti2v 5b 1.0'),
      );
    const options = modelSelect?.findAll('option') ?? [];
    expect(options).toHaveLength(2);
    expect(options[1]?.text()).toBe('wan 2.2 ti2v 5b 1.0');
  });

  it('показывает зафиксированные параметры профиля и не отправляет ручные значения', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoGenerationForm, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b 1.0');
    });

    await fillForm(wrapper);
    expect(wrapper.text()).toContain('1280×704');
    expect(wrapper.text()).toContain('20 шагов');
    expect(wrapper.text()).toContain('CFG 5');

    const submit = submitButton(wrapper);
    expect(submit?.attributes('disabled')).toBeUndefined();
    await submit?.trigger('click');

    await vi.waitFor(() => {
      expect(api.generateVideo).toHaveBeenCalledTimes(1);
    });

    const payload = api.generateVideo.mock.calls[0]?.[1] as VideoGenerationRequest;
    expect(payload.profile).toBe('production');
    expect(payload.mode).toBe('i2v');
    expect(payload.prompt).toBe('Мирон и Гера идут по лесу');
    expect(payload.width).toBeUndefined();
    expect(payload.height).toBeUndefined();
    expect(payload.steps).toBeUndefined();
    expect(payload.cfg).toBeUndefined();
    expect(payload.durationSeconds).toBeUndefined();
  });

  it('отправляет ручные параметры в профиле custom', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoGenerationForm, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b 1.0');
    });

    await fillForm(wrapper);

    const customRadio = wrapper
      .findAll('input[type="radio"]')
      .find((radio) => radio.attributes('value') === 'custom');
    await customRadio?.setValue(true);

    const numberInputs = wrapper.findAll('input[type="number"]');
    await numberInputs[0]?.setValue('640');
    await numberInputs[1]?.setValue('352');
    await numberInputs[2]?.setValue('16');
    await numberInputs[3]?.setValue('2');
    await numberInputs[4]?.setValue('8');
    await numberInputs[5]?.setValue('4');

    const submit = submitButton(wrapper);
    await submit?.trigger('click');

    await vi.waitFor(() => {
      expect(api.generateVideo).toHaveBeenCalledTimes(1);
    });

    const payload = api.generateVideo.mock.calls[0]?.[1] as VideoGenerationRequest;
    expect(payload.profile).toBe('custom');
    expect(payload.width).toBe(640);
    expect(payload.height).toBe(352);
    expect(payload.fps).toBe(16);
    expect(payload.durationSeconds).toBe(2);
    expect(payload.steps).toBe(8);
    expect(payload.cfg).toBe(4);
  });

  it('подтверждает ключевой кадр, не подменяя его', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoGenerationForm, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Лесная тропинка');
    });

    await fillForm(wrapper);

    const confirm = wrapper
      .findAll('input[type="checkbox"]')
      .find((input) => input.element.parentElement?.textContent?.includes('Подтверждаю') === true);
    await confirm?.setValue(true);

    const submit = submitButton(wrapper);
    await submit?.trigger('click');

    await vi.waitFor(() => {
      expect(api.generateVideo).toHaveBeenCalledTimes(1);
    });

    const payload = api.generateVideo.mock.calls[0]?.[1] as VideoGenerationRequest;
    expect(payload.keyframeAssetId).toBe('asset-background-1');
  });

  it('не отправляет ключевой кадр в режиме генерации по тексту', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoGenerationForm, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b 1.0');
    });

    await fillForm(wrapper);

    const textRadio = wrapper
      .findAll('input[type="radio"]')
      .find((radio) => radio.attributes('value') === 't2v');
    await textRadio?.setValue(true);

    const submit = submitButton(wrapper);
    await submit?.trigger('click');

    await vi.waitFor(() => {
      expect(api.generateVideo).toHaveBeenCalledTimes(1);
    });

    const payload = api.generateVideo.mock.calls[0]?.[1] as VideoGenerationRequest;
    expect(payload.mode).toBe('t2v');
    expect(payload.keyframeAssetId).toBeNull();
  });

  it('показывает отказ сервера', async () => {
    const wrapper = await mountWithApi(VideoGenerationForm, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api: {
        ...apiStub(),
        generateVideo: vi.fn(async () => {
          throw new Error('boom');
        }),
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b 1.0');
    });

    await fillForm(wrapper);
    const submit = submitButton(wrapper);
    await submit?.trigger('click');

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('boom');
    });
  });
});
