/**
 * Доступность FFmpeg для производственного конвейера.
 *
 * Проверка движка не выполняется в пути HTTP-запроса: `renderScene` использует
 * последний известный результат, а сама проверка запускается при старте
 * backend и по явной команде «Обновить». Так запрос постановки рендера не
 * блокируется на 10 секунд из-за проверки бинарника.
 *
 * Кэш проверки инвалидируется сменой пути к инструменту: переменная окружения
 * `MIG_FFMPEG_PATH` или путь в `tool_paths` меняют проверяемый бинарник, и
 * прежний результат больше не описывает его.
 */
import type { Clock } from '../../infrastructure/clock.js';
import { createProcessRunner, type ProcessRunner } from '../../infrastructure/process-runner.js';

/** Таймаут проверки FFmpeg, миллисекунды. */
const PROBE_TIMEOUT_MS = 10_000;

/** Состояние доступности FFmpeg. */
export interface FfmpegAvailabilityStatus {
  /**
   * Доступен ли движок.
   *
   * `null` — проверка ещё не выполнялась или её результат устарел: вызывающий
   * код обязан сообщить об этом, а не считать движок доступным.
   */
  readonly available: boolean | null;
  /** Момент последней успешной проверки; `null` — проверки не было. */
  readonly checkedAt: number | null;
  /** Причина: `not_checked`, `not_found`, `timeout`, `probe_failed`. */
  readonly reason: string | null;
}

/** Сервис доступности FFmpeg. */
export interface FfmpegAvailabilityService {
  /** Возвращает последний известный результат проверки. */
  status(): FfmpegAvailabilityStatus;
  /** Проверяет движок заново и сохраняет результат. */
  refresh(): Promise<FfmpegAvailabilityStatus>;
}

/** Зависимости сервиса доступности FFmpeg. */
export interface FfmpegAvailabilityOptions {
  /** Возвращает путь к проверяемому бинарнику; `null` — инструмент не найден. */
  readonly resolvePath: () => string | null;
  /** Часы: отмечают момент проверки. */
  readonly clock: Clock;
  /** Подменяемый запускатель процесса. */
  readonly runner?: ProcessRunner;
}

/** Создаёт сервис доступности FFmpeg. */
export function createFfmpegAvailability(
  options: FfmpegAvailabilityOptions,
): FfmpegAvailabilityService {
  const runner = options.runner ?? createProcessRunner();
  let probe: {
    readonly path: string | null;
    readonly available: boolean;
    readonly checkedAt: number;
    readonly reason: string | null;
  } | null = null;

  function status(): FfmpegAvailabilityStatus {
    const currentPath = options.resolvePath();
    if (probe === null || probe.path !== currentPath) {
      // Проверки ещё не было или путь к инструменту изменился: прежний
      // результат описывает другой бинарник и не может быть использован.
      return { available: null, checkedAt: null, reason: 'not_checked' };
    }

    return {
      available: probe.available,
      checkedAt: probe.checkedAt,
      reason: probe.reason,
    };
  }

  async function refresh(): Promise<FfmpegAvailabilityStatus> {
    const currentPath = options.resolvePath();
    const now = options.clock.now();

    if (currentPath === null) {
      probe = { path: null, available: false, checkedAt: now, reason: 'not_found' };
      return status();
    }

    try {
      const result = await runner.run(currentPath, ['-version'], { timeoutMs: PROBE_TIMEOUT_MS });
      if (result.timedOut) {
        probe = { path: currentPath, available: false, checkedAt: now, reason: 'timeout' };
        return status();
      }
      const available = result.code === 0;
      probe = {
        path: currentPath,
        available,
        checkedAt: now,
        reason: available ? null : 'probe_failed',
      };
    } catch {
      probe = { path: currentPath, available: false, checkedAt: now, reason: 'not_found' };
    }

    return status();
  }

  return { status, refresh };
}
