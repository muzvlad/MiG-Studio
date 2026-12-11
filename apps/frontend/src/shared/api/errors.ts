/**
 * Ошибка API в виде, пригодном для интерфейса.
 *
 * Backend отдаёт единый конверт §6.3: код, безопасное сообщение, детали и
 * `requestId`. Интерфейс показывает код и сообщение, но не stack trace, SQL и
 * абсолютные пути — их в конверте нет по определению.
 *
 * Три кода вне реестра API возникают на стороне клиента: backend недоступен,
 * ответ не соответствует контракту и ошибка в коде самого интерфейса. Они не
 * маскируются под серверные отказы: пользователь должен видеть, что проблема
 * в соединении, в версии API или в приложении, а не в своих данных.
 */
import { apiErrorResponseSchema } from '@mig-studio/contracts';

/** Backend не ответил или соединение прервано. */
export const BACKEND_UNAVAILABLE_CODE = 'BACKEND_UNAVAILABLE';

/** Ответ сервера не соответствует контракту пакета. */
export const CONTRACT_MISMATCH_CODE = 'CONTRACT_MISMATCH';

/** Ошибка в коде интерфейса: не доменный отказ и не проблема соединения. */
export const CLIENT_ERROR_CODE = 'CLIENT_ERROR';

/** Запрос отменён самим приложением. */
export const REQUEST_ABORTED_CODE = 'REQUEST_ABORTED';

/**
 * Ошибка транспорта HTTP.
 *
 * Запрос не дошёл до сервера или ответ не пришёл: это не доменный отказ и не
 * ошибка кода интерфейса. Транспортный слой помечает такие ошибки, чтобы
 * `toApiError` не путала их с дефектом приложения.
 */
export class TransportError extends Error {
  constructor(override readonly cause: unknown) {
    super('Ошибка транспорта HTTP.');
    this.name = 'TransportError';
  }
}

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

  /** Отказ означает, что запрос отменён приложением. */
  get isAborted(): boolean {
    return this.code === REQUEST_ABORTED_CODE;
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
 * Различаются три случая: доменный отказ возвращается как есть, отмена
 * приложением получает отдельный код, а ошибка транспорта — код недоступности
 * backend. Всё остальное — дефект кода интерфейса: он получает код
 * `CLIENT_ERROR`, а не «Backend недоступен», иначе владелец перезапускает
 * студию из-за ошибки в самом интерфейсе.
 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (isAbortError(error)) {
    return createAbortError();
  }
  if (error instanceof TransportError) {
    return new ApiError({
      code: BACKEND_UNAVAILABLE_CODE,
      message: 'Backend недоступен: проверьте, что процесс студии запущен.',
      status: 0,
    });
  }

  // Полное описание ошибки уходит в консоль браузера, в интерфейс — короткая
  // безопасная строка без стека и внутренних деталей.
  console.error('Внутренняя ошибка интерфейса:', error);
  return new ApiError({
    code: CLIENT_ERROR_CODE,
    message: `Внутренняя ошибка интерфейса: ${describeError(error)}`,
    status: 0,
  });
}

/** Проверяет, что запрос отменён самим приложением. */
export function isAbortError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.isAborted;
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { readonly name?: unknown }).name === 'AbortError'
  );
}

/** Строит отказ отменённого запроса. */
export function createAbortError(): ApiError {
  return new ApiError({
    code: REQUEST_ABORTED_CODE,
    message: 'Запрос отменён.',
    status: 0,
  });
}

/** Безопасно описывает ошибку без стека. */
function describeError(error: unknown): string {
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  return 'неизвестная причина';
}
