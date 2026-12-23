/**
 * Тесты панели вариантов видео (SPEC-012, этапы D3 и D4).
 *
 * Проверяется пользовательский поток: прогресс берётся из задачи, отмена
 * уходит в Job Manager, превью открывает опубликованный файл, приёмка и
 * повторная генерация создают новую задачу и новый вариант.
 */
import { describe, expect, it, vi } from 'vitest';
import type { VideoGenerationRequest, VideoGenerationResponse } from '@mig-studio/contracts';

import VideoVariantPanel from './VideoVariantPanel.vue';
import { mountWithApi } from '../../test/harness';
import type { ApiClient } from '../../shared/api/client';
import { PROJECT_ID, SCENE_ID, variant, videoJob } from './video-test-fixtures';

/** API-заглушка панели вариантов. */
function apiStub() {
  return {
    listVideoVariants: vi.fn(async (_projectId: string, _sceneId: string, _signal?: AbortSignal) => [
      variant(),
    ]),
    getJob: vi.fn(async (_jobId: string) => videoJob()),
    getJobResultUrl: vi.fn(
      (jobId: string, fileName: string) => `/api/v1/jobs/${jobId}/results/${fileName}`,
    ),
    cancelJob: vi.fn(async (_jobId: string) => videoJob({ status: 'cancelled', progress: 0 })),
    decideVideoVariant: vi.fn(async (
      _projectId: string,
      _variantId: string,
      _decision: 'accepted' | 'rejected',
    ) => variant({ decision: 'accepted' })),
    generateVideo: vi.fn(
      async (
        _projectId: string,
        _input: VideoGenerationRequest,
      ): Promise<VideoGenerationResponse> => ({
        jobId: 'job-video-2',
        status: 'queued',
        variantId: 'variant-2',
        width: 1280,
        height: 704,
        length: 121,
        fps: 24,
        durationSeconds: 5.04,
        seed: 777,
        profile: 'production',
        mode: 'i2v',
      }),
    ),
  } satisfies Partial<ApiClient>;
}

/** Находит кнопку по подписи. */
function buttonByText(
  wrapper: Awaited<ReturnType<typeof mountWithApi>>,
  text: string,
) {
  return wrapper.findAll('button').find((button) => button.text() === text);
}

describe('панель вариантов видео', () => {
  it('показывает параметры варианта и превью опубликованного файла', async () => {
    const wrapper = await mountWithApi(VideoVariantPanel, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b');
    });

    expect(wrapper.text()).toContain('1280×704');
    expect(wrapper.text()).toContain('121 кадр(ов)');
    expect(wrapper.text()).toContain('seed 4242');

    await vi.waitFor(() => {
      expect(wrapper.find('video').exists()).toBe(true);
    });
    expect(wrapper.find('video').attributes('src')).toContain(
      '/api/v1/jobs/job-video-1/results/wan-video.mp4',
    );
  });

  it('принимает вариант', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoVariantPanel, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b');
    });

    await buttonByText(wrapper, 'Принять')?.trigger('click');

    await vi.waitFor(() => {
      expect(api.decideVideoVariant).toHaveBeenCalledTimes(1);
    });

    expect(api.decideVideoVariant.mock.calls[0]?.[1]).toBe('variant-1');
    expect(api.decideVideoVariant.mock.calls[0]?.[2]).toBe('accepted');
  });

  it('отклоняет вариант', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoVariantPanel, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b');
    });

    await buttonByText(wrapper, 'Отклонить')?.trigger('click');

    await vi.waitFor(() => {
      expect(api.decideVideoVariant).toHaveBeenCalledTimes(1);
    });

    expect(api.decideVideoVariant.mock.calls[0]?.[2]).toBe('rejected');
  });

  it('отменяет выполняющуюся задачу', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoVariantPanel, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api: {
        ...api,
        listVideoVariants: vi.fn(async () => [variant({ jobStatus: 'running', assetId: null })]),
        getJob: vi.fn(async () => videoJob({ status: 'running', progress: 45 })),
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b');
    });

    const cancelButton = buttonByText(wrapper, 'Отменить');
    expect(cancelButton).toBeDefined();
    await cancelButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.cancelJob).toHaveBeenCalledTimes(1);
    });

    expect(api.cancelJob.mock.calls[0]?.[0]).toBe('job-video-1');
  });

  it('повторяет генерацию с теми же параметрами и новым seed', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoVariantPanel, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b');
    });

    await buttonByText(wrapper, 'Сгенерировать заново')?.trigger('click');

    await vi.waitFor(() => {
      expect(api.generateVideo).toHaveBeenCalledTimes(1);
    });

    const payload = api.generateVideo.mock.calls[0]?.[1] as VideoGenerationRequest;
    expect(payload.modelId).toBe('video-model-1');
    expect(payload.sceneId).toBe(SCENE_ID);
    expect(payload.prompt).toBe('Мирон и Гера идут по лесу');
    expect(payload.profile).toBe('production');
    expect(payload.seed).toBeNull();
    expect(payload.width).toBeUndefined();
  });

  it('показывает причину отказа задачи', async () => {
    const wrapper = await mountWithApi(VideoVariantPanel, {
      props: { projectId: PROJECT_ID, sceneId: SCENE_ID },
      api: {
        ...apiStub(),
        listVideoVariants: vi.fn(async () => [
          variant({
            jobStatus: 'failed',
            assetId: null,
            errorCode: 'VIDEO_FAILED',
            errorMessage: 'Локальный видеодвижок: ошибка узла KSampler: CUDA out of memory',
          }),
        ]),
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('CUDA out of memory');
    });

    expect(wrapper.text()).toContain('VIDEO_FAILED');
  });
});
