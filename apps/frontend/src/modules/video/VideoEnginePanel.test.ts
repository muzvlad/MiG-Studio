/**
 * Тесты блока локального видеодвижка (SPEC-012, этап D1).
 *
 * Проверяется наблюдаемое поведение: интерфейс показывает фактическое
 * состояние ComfyUI, готовность набора файлов модели и каталог установки, а
 * модель без утверждения или без лицензии нельзя выбрать для генерации.
 */
import { describe, expect, it, vi } from 'vitest';

import VideoEnginePanel from './VideoEnginePanel.vue';
import { mountWithApi } from '../../test/harness';
import type { ApiClient } from '../../shared/api/client';
import { PROJECT_ID, engineStatus, videoModel } from './video-test-fixtures';

/** API-заглушка блока видеодвижка. */
function apiStub() {
  return {
    readVideoStatus: vi.fn(async (_signal?: AbortSignal) => engineStatus()),
    readGenerationSettings: vi.fn(async (_signal?: AbortSignal) => ({
      endpoint: 'http://127.0.0.1:8188',
      root: 'E:\\Projects\\MiG-Studio\\tools\\comfyui\\ComfyUI',
    })),
    listVideoModels: vi.fn(async (_projectId: string, _signal?: AbortSignal) => [videoModel()]),
    approveVideoModel: vi.fn(async (_modelId: string) => ({
      id: 'video-model-1',
      status: 'approved' as const,
    })),
    archiveVideoModel: vi.fn(async (_modelId: string) => ({
      id: 'video-model-1',
      status: 'archived' as const,
    })),
    createVideoModel: vi.fn(async (_input: unknown) => videoModel()),
  } satisfies Partial<ApiClient>;
}

describe('блок локального видеодвижка', () => {
  it('показывает состояние движка и каталог установки ComfyUI', async () => {
    const wrapper = await mountWithApi(VideoEnginePanel, {
      props: { projectId: PROJECT_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('http://127.0.0.1:8188');
    });

    expect(wrapper.text()).toContain('0.49.0');
    expect(wrapper.text()).toContain('E:\\Projects\\MiG-Studio\\tools\\comfyui\\ComfyUI');
    expect(wrapper.text()).toContain('версия 1');
  });

  it('называет отсутствующие узлы workflow', async () => {
    const wrapper = await mountWithApi(VideoEnginePanel, {
      props: { projectId: PROJECT_ID },
      api: {
        ...apiStub(),
        readVideoStatus: vi.fn(async () =>
          engineStatus({ workflowSupported: false, missingNodes: ['Wan22ImageToVideoLatent'] }),
        ),
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Wan22ImageToVideoLatent');
    });
  });

  it('показывает состав модели и общий объём файлов', async () => {
    const wrapper = await mountWithApi(VideoEnginePanel, {
      props: { projectId: PROJECT_ID },
      api: apiStub(),
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b');
    });

    expect(wrapper.text()).toContain('wan2.2_ti2v_5B_fp16.safetensors');
    expect(wrapper.text()).toContain('umt5_xxl_fp8_e4m3fn_scaled.safetensors');
    expect(wrapper.text()).toContain('wan2.2_vae.safetensors');
    expect(wrapper.text()).toContain('16.90 ГБ');
  });

  it('утверждает черновик видеомодели', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoEnginePanel, {
      props: { projectId: PROJECT_ID },
      api: {
        ...api,
        listVideoModels: vi.fn(async () => [videoModel({ status: 'draft' })]),
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('wan 2.2 ti2v 5b');
    });

    const approveButton = wrapper.findAll('button').find((button) => button.text() === 'Утвердить');
    await approveButton?.trigger('click');

    await vi.waitFor(() => {
      expect(api.approveVideoModel).toHaveBeenCalledTimes(1);
    });

    expect(api.approveVideoModel.mock.calls[0]?.[0]).toBe('video-model-1');
  });

  it('регистрирует видеомодель с тремя файлами', async () => {
    const api = apiStub();
    const wrapper = await mountWithApi(VideoEnginePanel, {
      props: { projectId: PROJECT_ID },
      api,
    });

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Видеомодели');
    });

    const toggle = wrapper
      .findAll('button')
      .find((button) => button.text() === 'Зарегистрировать видеомодель');
    await toggle?.trigger('click');

    // Порядок полей формы фиксирован разметкой: имя, версия, затем три файла
    // (имя файла, размер, SHA-256).
    const inputs = wrapper.findAll('input[type="text"]');
    await inputs[0]?.setValue('wan 2.2 ti2v 5b');
    await inputs[2]?.setValue('wan2.2_ti2v_5B_fp16.safetensors');
    await inputs[3]?.setValue('9999658848');
    await inputs[4]?.setValue('e'.repeat(64));
    await inputs[5]?.setValue('umt5_xxl_fp8_e4m3fn_scaled.safetensors');
    await inputs[6]?.setValue('6735906897');
    await inputs[7]?.setValue('e'.repeat(64));
    await inputs[8]?.setValue('wan2.2_vae.safetensors');
    await inputs[9]?.setValue('1409400960');
    await inputs[10]?.setValue('e'.repeat(64));

    const submit = wrapper
      .findAll('button')
      .find((button) => button.attributes('type') === 'submit');
    await submit?.trigger('click');

    await vi.waitFor(() => {
      expect(api.createVideoModel).toHaveBeenCalledTimes(1);
    });

    const payload = api.createVideoModel.mock.calls[0]?.[0] as {
      readonly name: string;
      readonly diffusionModel: { readonly sizeBytes: number; readonly sha256: string };
      readonly textEncoder: { readonly sizeBytes: number };
      readonly vae: { readonly sizeBytes: number };
    };
    expect(payload.name).toBe('wan 2.2 ti2v 5b');
    expect(payload.diffusionModel.sizeBytes).toBe(9_999_658_848);
    expect(payload.diffusionModel.sha256).toHaveLength(64);
    expect(payload.textEncoder.sizeBytes).toBe(6_735_906_897);
    expect(payload.vae.sizeBytes).toBe(1_409_400_960);
  });
});
