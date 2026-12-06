/**
 * Типизированный клиент API.
 *
 * Клиент построен на контрактах из `@mig-studio/contracts`: ответы разбираются
 * той же Zod-схемой, которую использует backend, поэтому frontend не может
 * молча разойтись с сервером по форме данных.
 */
import { healthResponseSchema, type HealthResponse } from '@mig-studio/contracts';

export interface ApiClientOptions {
  /** Базовый URL API. Пустая строка — same-origin. */
  readonly baseUrl: string;
  /** Подменяемая реализация `fetch` для тестов. */
  readonly fetchImpl?: typeof fetch;
}

export interface ApiClient {
  getHealth(signal?: AbortSignal): Promise<HealthResponse>;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  return {
    async getHealth(signal?: AbortSignal): Promise<HealthResponse> {
      const request: RequestInit = {
        method: 'GET',
        headers: {
          accept: 'application/json',
          // Заголовок обязателен для изменяющих методов (архитектура §14.1.1);
          // на безопасных методах сервер его игнорирует, но клиент всегда
          // формирует его одинаково.
          'x-mig-request': '1',
        },
      };
      if (signal !== undefined) {
        request.signal = signal;
      }

      const response = await fetchImpl(`${baseUrl}/api/v1/health`, request);
      if (!response.ok) {
        throw new Error(`health endpoint вернул статус ${response.status}`);
      }

      return healthResponseSchema.parse(await response.json());
    },
  };
}
