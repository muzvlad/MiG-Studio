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
