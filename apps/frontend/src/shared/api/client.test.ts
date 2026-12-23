/**
 * Тесты клиента API: предел ожидания, отмена, прогресс импорта и постраничный
 * журнал.
 *
 * Проверяется поведение, важное для владельца студии: зависший backend даёт
 * понятный отказ, отмена не выглядит как «backend недоступен», тяжёлый импорт
 * виден и отменяем, а журнал задачи не перечитывается целиком.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from './client';
import { BACKEND_UNAVAILABLE_CODE, CONTRACT_MISMATCH_CODE, REQUEST_ABORTED_CODE } from './errors';

/** Собирает ответ сервера без сетевого слоя. */
function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

/** Заглушка `fetch`, которая не отвечает никогда. */
function hangingFetch() {
  return vi.fn(
    (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      }),
  );
}

/** Заглушка `XMLHttpRequest` для проверки импорта. */
class FakeXmlHttpRequest {
  /** Последний созданный экземпляр. */
  static last: FakeXmlHttpRequest | null = null;

  status = 200;
  responseText = '';
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor() {
    FakeXmlHttpRequest.last = this;
  }

  open(): void {}

  setRequestHeader(): void {}

  send(): void {}

  abort(): void {
    this.onabort?.();
  }

  /** Имитирует ответ сервера. */
  respond(body: unknown): void {
    this.responseText = JSON.stringify(body);
    this.status = 200;
    this.onload?.();
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('клиент API', () => {
  it('запрос, который не ответил дольше предела ожидания, даёт отказ о таймауте', async () => {
    vi.useFakeTimers();
    const fetchImpl = hangingFetch();
    const client = createApiClient({ baseUrl: 'http://studio.test', fetchImpl, requestTimeoutMs: 300 });

    const pending = client.getHealth();
    // Обработчик отказа подключается до истечения предела: иначе отказ
    // остаётся без подписчика и считается необработанным.
    const assertion = expect(pending).rejects.toMatchObject({
      code: BACKEND_UNAVAILABLE_CODE,
      message: 'Backend не ответил за 300 мс.',
    });
    await vi.advanceTimersByTimeAsync(320);
    await assertion;
  });

  it('отмена сигналом вызывающего не выглядит как недоступность backend', async () => {
    const fetchImpl = hangingFetch();
    const client = createApiClient({ baseUrl: 'http://studio.test', fetchImpl });
    const controller = new AbortController();

    const pending = client.getHealth(controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: REQUEST_ABORTED_CODE });
  });

  it('ответ, не совпадающий с контрактом, даёт CONTRACT_MISMATCH', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ unexpected: true }),
    );
    const client = createApiClient({ baseUrl: 'http://studio.test', fetchImpl });

    await expect(client.getHealth()).rejects.toMatchObject({ code: CONTRACT_MISMATCH_CODE });
  });

  it('импорт сообщает о прогрессе и отменяется по сигналу', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXmlHttpRequest);
    const client = createApiClient({ baseUrl: 'http://studio.test' });
    const file = new File(['0123456789'], 'clip.mp4', { type: 'video/mp4' });
    const progress: number[] = [];

    const pending = client.importAssets('project-1', {
      files: [file],
      onProgress: (value) => progress.push(value.loadedBytes),
    });

    const xhr = FakeXmlHttpRequest.last;
    expect(xhr).not.toBeNull();
    xhr?.upload.onprogress?.({
      loaded: 512,
      total: 1024,
      lengthComputable: true,
    } as ProgressEvent);

    xhr?.respond({ items: [], totalBytes: 0 });

    await expect(pending).resolves.toMatchObject({ totalBytes: 0 });
    expect(progress).toEqual([512]);
  });

  it('отмена импорта прерывает передачу файлов', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXmlHttpRequest);
    const client = createApiClient({ baseUrl: 'http://studio.test' });
    const file = new File(['0123456789'], 'clip.mp4', { type: 'video/mp4' });
    const controller = new AbortController();

    const pending = client.importAssets('project-1', {
      files: [file],
      signal: controller.signal,
    });

    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: REQUEST_ABORTED_CODE });
  });

  it('журнал задачи читается постранично', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ items: [], hasMore: true, nextBefore: 42 }),
    );
    const client = createApiClient({ baseUrl: 'http://studio.test', fetchImpl });

    const page = await client.listJobLogs('job-1', { limit: 200, before: 42 });

    expect(page.hasMore).toBe(true);
    expect(page.nextBefore).toBe(42);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('/api/v1/jobs/job-1/logs?limit=200&before=42');
  });
});

describe('клиент API: локальная генерация видео', () => {
  it('состояние видеодвижка читается с корневого маршрута', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({
        available: true,
        endpoint: 'http://127.0.0.1:8188',
        version: '0.49.0',
        reason: null,
        rootConfigured: true,
        workflowSupported: true,
        missingNodes: [],
        workflowVersion: 1,
        checkedAt: '2026-12-16T00:00:00.000Z',
      }),
    );
    const client = createApiClient({ baseUrl: 'http://studio.test', fetchImpl });

    const status = await client.readVideoStatus();

    expect(status.workflowSupported).toBe(true);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('/api/v1/video/status');
  });

  it('реестр видеомоделей читается вместе с глобальными', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ items: [] }),
    );
    const client = createApiClient({ baseUrl: 'http://studio.test', fetchImpl });

    await client.listVideoModels('project-1');

    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(
      '/api/v1/projects/project-1/video/models?includeGlobal=true',
    );
  });

  it('постановка генерации видео уходит в маршрут проекта', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({
        jobId: 'job-1',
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
    );
    const client = createApiClient({ baseUrl: 'http://studio.test', fetchImpl });

    const response = await client.generateVideo('project-1', {
      modelId: 'video-model-1',
      sceneId: 'scene-1',
      mode: 'i2v',
      keyframeAssetId: null,
      prompt: 'Мирон и Гера идут по лесу',
      negativePrompt: '',
      profile: 'production',
      seed: null,
    });

    expect(response.variantId).toBe('variant-1');
    const url = String(fetchImpl.mock.calls[0]?.[0]);
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect(url).toContain('/api/v1/projects/project-1/video/generations');
    expect(init.method).toBe('POST');
    expect(String(init.body)).toContain('"profile":"production"');
  });

  it('варианты читаются по сцене', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ items: [] }),
    );
    const client = createApiClient({ baseUrl: 'http://studio.test', fetchImpl });

    await client.listVideoVariants('project-1', 'scene-1');

    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(
      '/api/v1/projects/project-1/video/variants?sceneId=scene-1',
    );
  });

  it('решение по варианту уходит отдельным маршрутом', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({
        id: 'variant-1',
        projectId: 'project-1',
        sceneId: 'scene-1',
        jobId: 'job-1',
        modelId: 'video-model-1',
        modelName: 'wan 2.2 ti2v 5b',
        mode: 'i2v',
        profile: 'production',
        prompt: 'Мирон и Гера идут по лесу',
        negativePrompt: '',
        width: 1280,
        height: 704,
        length: 121,
        fps: 24,
        durationSeconds: 5.04,
        seed: 4242,
        steps: 20,
        cfg: 5,
        decision: 'accepted',
        assetId: 'asset-1',
        jobStatus: 'completed',
        errorCode: null,
        errorMessage: null,
        createdAt: '2026-12-16T00:00:00.000Z',
        updatedAt: '2026-12-16T00:05:00.000Z',
      }),
    );
    const client = createApiClient({ baseUrl: 'http://studio.test', fetchImpl });

    const updated = await client.decideVideoVariant('project-1', 'variant-1', 'accepted');

    expect(updated.decision).toBe('accepted');
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(
      '/api/v1/projects/project-1/video/variants/variant-1/decision',
    );
  });
});
