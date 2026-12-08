/**
 * Ошибка API в виде, пригодном для интерфейса.
 *
 * Backend отдаёт единый конверт §6.3: код, безопасное сообщение, детали и
 * `requestId`. Интерфейс показывает код и сообщение, но не stack trace, SQL и
 * абсолютные пути — их в конверте нет по определению.
 *
 * Два кода вне реестра API возникают на стороне клиента: backend недоступен
 * или ответ не соответствует контракту. Они не маскируются под серверные
 * отказы: пользователь должен видеть, что проблема в соединении или в версии
 * API, а не в своих данных.
 */
import { apiErrorResponseSchema } from '@mig-studio/contracts';

/** Backend не ответил или соединение прервано. */
export const BACKEND_UNAVAILABLE_CODE = 'BACKEND_UNAVAILABLE';

/** Ответ сервера не соответствует контракту пакета. */
export const CONTRACT_MISMATCH_CODE = 'CONTRACT_MISMATCH';

/** Ошибка вызова API. */
export class ApiError extends Error {
  /** Машинный код отказа: серверный из §6.3 или клиентский. */
  readonly code: string;
  /** HTTP-статус ответа; `0` — ответа не было. */
  readonly status: number;
  /** Безопасные детали отказа. */
  readonly details: Readonly<Record<string, unknown>> | null;
  /** Идентификатор запроса из конверта ошибки. */
  readonly requestId: string | null;

  constructor(options: {
    readonly code: string;
    readonly message: string;
    readonly status: number;
    readonly details?: Readonly<Record<string, unknown>> | null;
    readonly requestId?: string | null;
  }) {
    super(options.message);
    this.name = 'ApiError';
    this.code = options.code;
    this.status = options.status;
    this.details = options.details ?? null;
    this.requestId = options.requestId ?? null;
  }

  /** Отказ означает, что backend недоступен. */
  get isBackendUnavailable(): boolean {
    return this.code === BACKEND_UNAVAILABLE_CODE;
  }
}

/**
 * Строит ошибку из тела ответа.
 *
 * Тело разбирается конвертом §6.3; если тело не соответствует конверту,
 * отказ описывается нейтральным сообщением без внутренних деталей.
 */
export function parseErrorResponse(status: number, payload: unknown): ApiError {
  const parsed = apiErrorResponseSchema.safeParse(payload);
  if (!parsed.success) {
    return new ApiError({
      code: 'INTERNAL_ERROR',
      message: `Сервер вернул ответ, который не удалось разобрать (HTTP ${status}).`,
      status,
    });
  }

  const error = parsed.data.error;
  return new ApiError({
    code: error.code,
    message: error.message,
    status,
    details: error.details ?? null,
    requestId: error.requestId,
  });
}

/**
 * Приводит неизвестную ошибку к `ApiError`.
 *
 * Ошибка сети превращается в отказ «backend недоступен»: интерфейс обязан
 * отличать недоступность сервера от доменного отказа.
 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  return new ApiError({
    code: BACKEND_UNAVAILABLE_CODE,
    message: 'Backend недоступен: проверьте, что процесс студии запущен.',
    status: 0,
  });
}
