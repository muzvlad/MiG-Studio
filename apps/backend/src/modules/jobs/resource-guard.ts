/**
 * Resource guard: лёгкая проверка ресурсов перед тяжёлой задачей.
 *
 * Проверка не является benchmark'ом: она не запускает внешние программы и не
 * измеряет peak memory. Проверяется только то, что можно узнать дёшево:
 * свободное место в storage root и доступная системная память
 * (`docs/ARCHITECTURE.md` §10.4).
 *
 * Пороги задаются конфигурацией: значения по умолчанию следуют документации,
 * а тесты и запуск на машине с иными условиями могут задать свои. Проверка
 * записывается в журнал задачи в любом случае — и успешная, и неуспешная.
 */
import { statfsSync } from 'node:fs';
import { freemem } from 'node:os';

/** Пороги resource guard. */
export interface ResourceGuardOptions {
  /** Минимум свободного места в storage root. */
  readonly minimumFreeDiskBytes: number;
  /** Минимум доступной системной памяти. */
  readonly minimumFreeMemoryBytes: number;
  /** Ожидаемый размер результата; влияет на требование к диску. */
  readonly estimatedOutputBytes?: number;
}

/** Значения по умолчанию из `docs/ARCHITECTURE.md` §10.4. */
export const DEFAULT_RESOURCE_GUARD_OPTIONS: ResourceGuardOptions = {
  minimumFreeDiskBytes: 2 * 1024 * 1024 * 1024,
  minimumFreeMemoryBytes: 4 * 1024 * 1024 * 1024,
};

/** Результат проверки ресурсов. */
export interface ResourceCheckResult {
  readonly passed: boolean;
  readonly freeDiskBytes: number | null;
  readonly freeMemoryBytes: number;
  readonly requiredDiskBytes: number;
  readonly requiredMemoryBytes: number;
  /** Причины отказа; пустой список при успешной проверке. */
  readonly reasons: readonly string[];
}

/**
 * Проверяет ресурсы перед запуском тяжёлой задачи.
 *
 * Требование к диску: `max(минимум, estimatedOutputSize * 3 + 1 GB)`.
 * Требование к памяти: не меньше заданного порога.
 */
export function checkResources(
  storageRoot: string,
  options: ResourceGuardOptions,
): ResourceCheckResult {
  const estimatedOutputBytes = options.estimatedOutputBytes ?? 0;
  const requiredDiskBytes = Math.max(
    options.minimumFreeDiskBytes,
    estimatedOutputBytes * 3 + 1024 * 1024 * 1024,
  );
  const requiredMemoryBytes = options.minimumFreeMemoryBytes;

  const freeDiskBytes = readFreeDiskBytes(storageRoot);
  const freeMemoryBytes = freemem();

  const reasons: string[] = [];
  if (freeDiskBytes !== null && freeDiskBytes < requiredDiskBytes) {
    reasons.push('insufficient_disk_space');
  }
  if (freeMemoryBytes < requiredMemoryBytes) {
    reasons.push('insufficient_memory');
  }

  return {
    passed: reasons.length === 0,
    freeDiskBytes,
    freeMemoryBytes,
    requiredDiskBytes,
    requiredMemoryBytes,
    reasons,
  };
}

/**
 * Читает свободное место в storage root.
 *
 * Если корень недоступен или файловая система не поддерживает `statfs`,
 * проверка диска пропускается: неизвестное значение не должно блокировать
 * задачу, которая сама по себе безопасна.
 */
function readFreeDiskBytes(storageRoot: string): number | null {
  try {
    const stats = statfsSync(storageRoot);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}
