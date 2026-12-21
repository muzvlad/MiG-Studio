/**
 * Единый обработчик ошибок HTTP-слоя.
 *
 * Формат ответа зафиксирован в `docs/ARCHITECTURE.md` §6.3:
 * `{"error":{"code","message","details?","requestId"}}`. Наружу не попадают
 * stack trace, SQL, абсолютные пути, внутренние имена и текст исключения:
 * для неизвестной ошибки возвращается нейтральное сообщение, а диагностика
 * остаётся в логе.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { InvalidManifestRootError } from '@mig-studio/media-core';
import type { BackendApp } from '../backend-app.js';
import { DomainError } from '../modules/domain-error.js';
import {
  API_ERROR_HTTP_STATUS,
  apiErrorResponseSchema,
  type ApiErrorCode,
  type ApiErrorResponse,
} from '@mig-studio/contracts';

/** Безопасные сообщения по умолчанию: без значений из запроса. */
const SAFE_MESSAGES: Readonly<Record<ApiErrorCode, string>> = {
  REMOTE_ADDRESS_NOT_ALLOWED: 'Запрос пришёл не с loopback-адреса.',
  HOST_NOT_ALLOWED: 'Заголовок Host не входит в список разрешённых.',
  ORIGIN_NOT_ALLOWED: 'Origin запроса не входит в список разрешённых.',
  CROSS_SITE_REQUEST_BLOCKED: 'Запрос отклонён как потенциальный cross-site запрос.',
  CSRF_HEADER_MISSING: 'Изменяющий запрос не содержит заголовок X-Mig-Request.',
  CSRF_HEADER_INVALID: 'Заголовок X-Mig-Request имеет неверное значение.',
  PATH_OUTSIDE_STORAGE_ROOT: 'Путь выходит за пределы storage root.',
  PAYLOAD_TOO_LARGE: 'Размер тела запроса превышает допустимый предел.',
  VALIDATION_FAILED: 'Входные данные не прошли проверку.',
  NOT_FOUND: 'Запрошенный ресурс не найден.',
  METHOD_NOT_ALLOWED: 'Метод не поддерживается для этого ресурса.',
  INTERNAL_ERROR: 'Внутренняя ошибка сервера.',
  DOMAIN_VALIDATION_FAILED: 'Входные данные нарушают доменные правила.',
  CROSS_PROJECT_REFERENCE: 'Ссылка пересекает границу проекта.',
  PROJECT_ARCHIVED: 'Проект архивирован: изменяющие операции запрещены.',
  PROJECT_ARCHIVE_BLOCKED: 'Архивирование заблокировано активными задачами.',
  EPISODE_NUMBER_CONFLICT: 'Номер эпизода уже занят в проекте.',
  EPISODE_DELETE_BLOCKED: 'Удаление эпизода заблокировано активными задачами.',
  EPISODE_DELETE_NOT_ALLOWED: 'Эпизод можно удалить только в статусе idea.',
  EPISODE_DELETE_FAILED: 'Не удалось удалить эпизод.',
  SCENE_DELETE_BLOCKED: 'Удаление сцены заблокировано активными задачами.',
  SCENE_DELETE_FAILED: 'Не удалось удалить сцену.',
  SCENE_ORDER_CONFLICT: 'Порядковый номер сцены уже занят в эпизоде.',
  CHARACTER_NAME_CONFLICT: 'Имя персонажа уже занято в проекте.',
  OUTPUT_PROFILE_ROLE_CONFLICT: 'В проекте уже есть активный профиль этой роли.',
  OUTPUT_PROFILE_NAME_CONFLICT: 'Имя активного профиля уже занято в проекте.',
  OUTPUT_PROFILE_MASTER_MISMATCH:
    'Растр master-профиля не совпадает с рабочим холстом проекта.',
  OUTPUT_PROFILE_ASPECT_MISMATCH: 'Соотношение сторон не соответствует роли профиля.',
  OUTPUT_PROFILE_ROLE_MISSING: 'В проекте нет активного профиля требуемой роли.',
  OUTPUT_PROFILE_IN_USE: 'Профиль выдачи используется эпизодом: его нельзя архивировать.',
  OUTPUT_PROFILE_WRITE_FAILED: 'Не удалось записать профиль выдачи.',
  MASTER_FORMAT_IMMUTABLE: 'Master-формат проекта не настраивается.',
  MASTER_ASPECT_RATIO_NOT_ALLOWED: 'Master-профиль поддерживает только соотношение 16:9.',
  STALE_ATTEMPT_REJECTED: 'Сообщение устаревшей попытки отклонено.',
  ATTEMPT_FENCING_VIOLATION: 'Токен попытки в сообщении не совпадает с текущим.',
  ATTEMPT_NOT_PUBLISHABLE: 'Результат нельзя опубликовать в текущем состоянии задачи.',
  ATTEMPT_NOT_STARTED: 'У попытки не выделен рабочий каталог.',
  ADAPTATION_CHECK_FAILED: 'Кадр не прошёл проверку композиции адаптированного профиля.',
  WORKER_PROTOCOL_MISMATCH: 'Worker несовместим с протоколом backend.',
  WORKER_LOST: 'Worker перестал отвечать.',
  RETRY_LIMIT_EXCEEDED: 'Исчерпан лимит попыток задачи.',
  RENDER_ADAPTER_UNAVAILABLE: 'Для этого типа задачи нет доступного исполнителя.',
  INTEGRATION_NOT_FOUND: 'Интеграция не найдена.',
  VOICE_MODEL_DUPLICATE: 'Такая voice-модель уже зарегистрирована в этом scope.',
  VOICE_MODEL_NOT_FOUND: 'Voice-модель не найдена.',
  RESOURCE_GUARD_FAILED: 'Недостаточно ресурсов для запуска задачи.',
  ASSET_TYPE_NOT_ALLOWED: 'Тип файла не входит в allowlist студии.',
  ASSET_TYPE_MISMATCH: 'Содержимое файла не соответствует его расширению.',
  ASSET_IMPORT_LIMIT_EXCEEDED: 'Файл или пакет превышает допустимый размер импорта.',
  ASSET_IMPORT_FAILED: 'Не удалось импортировать файл.',
  ASSET_VERSION_CONFLICT: 'Связь ревизий ассета противоречит текущему состоянию.',
  DELETE_TARGET_IN_USE: 'Удаляемое содержимое используется другой сущностью.',
  DELETE_ROOT_NOT_ALLOWED: 'Удаление этого каталога не разрешено.',
  CANONICAL_DELETE_FORBIDDEN: 'Канонические материалы не удаляются обычным workflow.',
  MANIFEST_INCONSISTENT: 'Манифест операции удаления не согласован с хранилищем.',
  QUARANTINE_MOVE_FAILED: 'Не удалось переместить файл в карантин.',
  QUARANTINE_WRITE_FAILED: 'Не удалось изменить содержимое карантина.',
  DESTINATION_CHECKSUM_MISMATCH: 'Контрольная сумма файла не совпадает с манифестом.',
  QUARANTINE_CHECKSUM_MISMATCH: 'Контрольная сумма файла карантина не совпадает с манифестом.',
  QUARANTINE_RESTORE_IMPOSSIBLE: 'Восстановление из карантина невозможно.',
  QUARANTINE_RESTORE_TARGET_EXISTS: 'На месте восстановления уже есть файл.',
  QUARANTINE_STATE_CHANGED: 'Состояние операции карантина изменилось.',
  FILE_IN_USE: 'Файл используется другой сущностью.',
  FILE_ALREADY_MISSING: 'Файл отсутствует по ожидаемому пути.',
  INSUFFICIENT_SPACE_FOR_QUARANTINE: 'Недостаточно свободного места для карантина.',
  DELETION_RECOVERY_FAILED: 'Не удалось продолжить операцию удаления после запуска.',
  CANONICAL_ASSET_NOT_FOUND: 'Канонический материал не найден.',
  CANONICAL_VERSION_NOT_FOUND: 'Версия канонического материала не найдена.',
  CANONICAL_ENTITY_CONFLICT: 'Канонический материал этого вида уже создан.',
  CANONICAL_VERSION_ALREADY_APPROVED: 'Версия канонического материала уже утверждена.',
  CANONICAL_VERSION_NOT_APPROVABLE: 'Версию канонического материала нельзя утвердить.',
  CANONICAL_VERSION_NOT_SUBMITTABLE: 'Отправить на проверку можно только черновик.',
  CANONICAL_VERSION_NOT_ARCHIVABLE: 'Версию канонического материала нельзя архивировать.',
  CANONICAL_VERSION_NOT_RESTORABLE: 'Восстановить можно только архивированную версию.',
  CANONICAL_VERSION_SUPERSEDED: 'Версия вытеснена: активна другая утверждённая версия.',
  CANONICAL_CHECKSUM_MISMATCH: 'Контрольная сумма файла не совпадает с зафиксированной.',
  CANONICAL_FILE_MISSING: 'Файл канонической версии отсутствует по ожидаемому пути.',
  CANONICAL_APPROVAL_CONFLICT: 'Состояние версии изменилось параллельной операцией.',
  CANONICAL_REPLACEMENT_REASON_REQUIRED: 'Утверждение замены требует причины.',
  CANONICAL_REPLACEMENT_NOT_CONFIRMED: 'Замена утверждённого материала требует подтверждения.',
  CANONICAL_SOURCE_ASSET_INVALID: 'Материал нельзя использовать как источник канонической версии.',
  CANONICAL_ASSET_ARCHIVE_FORBIDDEN: 'Канонический материал архивируется только своим workflow.',
  CANONICAL_REFERENCE_INVALID:
    'Каноническая привязка сцены недопустима: нужна актуальная утверждённая версия.',
  CHARACTER_PROFILE_NOT_FOUND: 'Производственный профиль персонажа не найден.',
  CHARACTER_PROFILE_INVALID: 'Документ производственного профиля нарушает доменные правила.',
  CHARACTER_PROFILE_VERSION_IMMUTABLE: 'Изменить можно только черновик версии профиля.',
  CHARACTER_PROFILE_NOT_APPROVABLE: 'Действие с версией профиля недоступно в её текущем статусе.',
  CHARACTER_PROFILE_IN_USE: 'Версия профиля используется сценой: её нельзя архивировать.',
  SCENE_COMPOSITION_INVALID: 'Композиция сцены недопустима.',
  ANIMATION_CLIP_NOT_FOUND: 'Анимационный клип не найден.',
  ANIMATION_CLIP_INVALID: 'Документ анимационного клипа нарушает доменные правила.',
  ANIMATION_CLIP_IMMUTABLE: 'Изменить можно только черновик анимационного клипа.',
  ANIMATION_CLIP_NOT_APPROVABLE:
    'Действие с анимационным клипом недоступно в его текущем статусе.',
  LOCATION_NOT_FOUND: 'Локация не найдена.',
  LOCATION_INVALID: 'Локация нарушает доменные правила каталога.',
  EPISODE_SCRIPT_NOT_FOUND: 'Сценарий эпизода не найден.',
  EPISODE_SCRIPT_IMMUTABLE: 'Изменить можно только черновик сценария.',
  EPISODE_SCRIPT_NOT_APPROVABLE:
    'Действие со сценарием недоступно в его текущем статусе.',
  SCRIPT_LINE_INVALID: 'Строка сценария нарушает доменные правила.',
  TIMELINE_TRANSITION_INVALID: 'Переход между кадрами нарушает доменные правила монтажа.',
  AUDIO_TRACK_INVALID: 'Аудиодорожка эпизода нарушает доменные правила монтажа.',
  ASSEMBLY_EMPTY: 'В эпизоде нет сцен: собирать нечего.',
  ASSEMBLY_SCENE_RENDER_MISSING: 'Часть сцен ещё не отрендерена: собирать эпизод рано.',
  ASSEMBLY_FAILED: 'Сборка эпизода завершилась ошибкой.',
  PREFLIGHT_FAILED: 'Эпизод не проходит контроль качества: есть блокирующие находки.',
  TTS_ENGINE_UNAVAILABLE: 'Локальный синтезатор речи недоступен.',
  TTS_GENERATION_FAILED: 'Не удалось сгенерировать голос реплики.',
  RENDER_ENGINE_UNAVAILABLE: 'FFmpeg недоступен: рендер сцены невозможен.',
  RENDER_SCENE_EMPTY: 'В сцене нет слоёв для рендера.',
  RENDER_SCENE_FAILED: 'Сборка кадра сцены завершилась ошибкой.',
  GENERATION_ENDPOINT_NOT_LOCAL: 'Адрес локального сервера генерации должен быть loopback.',
  GENERATION_ENDPOINT_UNAVAILABLE: 'Локальный сервер генерации недоступен.',
  GENERATION_MODEL_NOT_FOUND: 'Модель генерации не найдена в реестре.',
  GENERATION_MODEL_NOT_APPROVED: 'Модель генерации не утверждена.',
  GENERATION_MODEL_LICENSE_RESTRICTED: 'Лицензия модели не разрешает использование.',
  GENERATION_MODEL_FILE_MISSING: 'Файл модели не найден в каталоге ComfyUI.',
  GENERATION_FAILED: 'Локальная генерация изображения завершилась ошибкой.',
  GENERATION_ASSET_REGISTRATION_FAILED:
    'Не удалось зарегистрировать результат генерации в каталоге материалов.',
  SCENE_NOT_FOUND: 'Сцена не найдена.',
  VIDEO_ENDPOINT_NOT_LOCAL: 'Адрес локального видеодвижка должен быть loopback.',
  VIDEO_ENDPOINT_UNAVAILABLE: 'Локальный видеодвижок недоступен.',
  VIDEO_WORKFLOW_UNAVAILABLE: 'Установленный ComfyUI не поддерживает нужный workflow.',
  VIDEO_MODEL_NOT_FOUND: 'Видеомодель не найдена в реестре.',
  VIDEO_MODEL_NOT_APPROVED: 'Видеомодель не утверждена.',
  VIDEO_MODEL_LICENSE_RESTRICTED: 'Лицензия видеомодели не разрешает использование.',
  VIDEO_MODEL_FILES_INVALID: 'Файлы видеомодели не прошли проверку.',
  VIDEO_MODEL_ROOT_NOT_CONFIGURED: 'Каталог установки ComfyUI не задан.',
  VIDEO_KEYFRAME_MISSING: 'Ключевой кадр для генерации не найден.',
  VIDEO_KEYFRAME_MISMATCH: 'Ключевой кадр должен совпадать с фоном композиции сцены.',
  VIDEO_KEYFRAME_ARCHIVED: 'Фон композиции сцены архивирован.',
  VIDEO_KEYFRAME_NOT_IMAGE: 'Ключевым кадром может быть только изображение.',
  VIDEO_VARIANT_NOT_FOUND: 'Вариант видео не найден.',
  VIDEO_FAILED: 'Локальная генерация видео завершилась ошибкой.',
  VIDEO_ASSET_REGISTRATION_FAILED:
    'Не удалось зарегистрировать результат генерации видео в каталоге материалов.',
  MODEL_UNAVAILABLE: 'Нейросетевая модель недоступна на целевом оборудовании.',
  BACKGROUND_REMOVAL_FAILED: 'Не удалось удалить фон с изображения.',
  SEGMENTATION_FAILED: 'Не удалось выполнить сегментацию объектов.',
  EDGE_REFINEMENT_FAILED: 'Не удалось обработать контуры изображения.',
  ASSET_EXPORT_FAILED: 'Не удалось экспортировать обработанный ассет.',
  RECONSTRUCTION_FAILED: 'Не удалось восстановить скрытую область изображения.',
};

/**
 * Ожидаемая ошибка HTTP-слоя.
 *
 * Модуль, который отклоняет запрос осознанно, передаёт код из общего реестра,
 * а не HTTP-статус: статус и безопасное сообщение выводятся из реестра.
 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;

  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(
    code: ApiErrorCode,
    options: {
      readonly message?: string;
      readonly details?: Readonly<Record<string, unknown>>;
      readonly cause?: unknown;
    } = {},
  ) {
    super(options.message ?? SAFE_MESSAGES[code], { cause: options.cause });
    this.name = 'ApiError';
    this.code = code;
    this.details = options.details;
  }
}

export function registerErrorHandling(app: BackendApp): void {
  app.setNotFoundHandler((request, reply) => {
    sendApiError(request, reply, 'NOT_FOUND');
  });

  app.setErrorHandler((error: unknown, request, reply) => {
    const mapped = mapError(error);

    if (mapped.statusCode >= 500) {
      request.log.error(
        {
          event: 'request.failed',
          requestId: request.id,
          errorCode: mapped.code,
          errorName: readErrorName(error),
        },
        'запрос завершился внутренней ошибкой',
      );
    }

    sendApiError(request, reply, mapped.code, mapped.message, mapped.details);
  });
}

interface MappedError {
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>> | undefined;
  readonly statusCode: number;
}

/** Приводит известную ошибку к коду реестра, а неизвестную — к `INTERNAL_ERROR`. */
function mapError(error: unknown): MappedError {
  if (error instanceof ApiError) {
    return {
      code: error.code,
      message: error.message,
      details: error.details,
      statusCode: API_ERROR_HTTP_STATUS[error.code],
    };
  }

  if (error instanceof DomainError) {
    return {
      code: error.code,
      message: error.domainMessage ?? SAFE_MESSAGES[error.code],
      details: error.details,
      statusCode: API_ERROR_HTTP_STATUS[error.code],
    };
  }

  // Корень удаления исчез или оказался не каталогом: это факт состояния
  // файловой системы, а не сбой сервера. Пользователь должен увидеть
  // «файл уже отсутствует», а не «внутренняя ошибка»
  // (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.5).
  if (error instanceof InvalidManifestRootError) {
    return {
      code: 'FILE_ALREADY_MISSING',
      message: SAFE_MESSAGES.FILE_ALREADY_MISSING,
      details: undefined,
      statusCode: API_ERROR_HTTP_STATUS.FILE_ALREADY_MISSING,
    };
  }

  const statusCode = readStatusCode(error);
  const frameworkCode = readFrameworkCode(error);

  let code: ApiErrorCode;
  if (frameworkCode === 'FST_ERR_CTP_BODY_TOO_LARGE' || statusCode === 413) {
    code = 'PAYLOAD_TOO_LARGE';
  } else if (statusCode === 404) {
    code = 'NOT_FOUND';
  } else if (statusCode === 405) {
    code = 'METHOD_NOT_ALLOWED';
  } else if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
    code = 'VALIDATION_FAILED';
  } else {
    code = 'INTERNAL_ERROR';
  }

  return {
    code,
    message: SAFE_MESSAGES[code],
    details: undefined,
    statusCode: API_ERROR_HTTP_STATUS[code],
  };
}

/** Отправляет конверт ошибки и проверяет его по общему контракту. */
function sendApiError(
  request: FastifyRequest,
  reply: FastifyReply,
  code: ApiErrorCode,
  message: string = SAFE_MESSAGES[code],
  details: Readonly<Record<string, unknown>> | undefined = undefined,
): void {
  const envelope: ApiErrorResponse = apiErrorResponseSchema.parse({
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
      requestId: request.id,
    },
  });

  reply.status(API_ERROR_HTTP_STATUS[code]).send(envelope);
}

/** Читает HTTP-статус из ошибки Fastify, не доверяя произвольным полям. */
function readStatusCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const value = (error as { statusCode?: unknown }).statusCode;
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
}

/** Читает машинный код ошибки Fastify. */
function readFrameworkCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const value = (error as { code?: unknown }).code;
  return typeof value === 'string' ? value : undefined;
}

/** Имя класса ошибки: безопасно и полезно для диагностики. */
function readErrorName(error: unknown): string {
  if (error instanceof Error && error.name !== '') {
    return error.name;
  }
  return 'UnknownError';
}
