/**
 * Планировщик планового обслуживания студии.
 *
 * Очистка журналов выполняется раз в сутки: таймер проверяет, был ли запуск
 * сегодня, и запускает процедуру, если нет. Дата последнего запуска хранится
 * в `app_settings`, поэтому перезапуск студии не превращает ежедневную
 * процедуру в ежеминутную.
 *
 * Планировщик не мешает работе студии: сбой процедуры пишется в лог и не
 * прерывает обслуживание остальных частей (ADR-057).
 */
import { withTransaction, type DatabaseClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import type { AppSettingsRepository } from '../settings/app-settings-repository.js';
import {
  LOG_RETENTION_LAST_RUN_SETTING_KEY,
} from './log-retention-policy-repository.js';
import type { LogRetentionService } from './log-retention-service.js';

/** Интервал проверки расписания по умолчанию, в миллисекундах. */
export const DEFAULT_MAINTENANCE_INTERVAL_MS = 60 * 60 * 1000;

/** Логгер технических событий обслуживания. */
export interface MaintenanceLogger {
  /** Фиксирует обычное событие обслуживания. */
  info(payload: Record<string, unknown>, message: string): void;
  /** Фиксирует сбой обслуживания. */
  warn(payload: Record<string, unknown>, message: string): void;
}

/** Планировщик планового обслуживания. */
export interface MaintenanceScheduler {
  /** Запускает планировщик. */
  start(): Promise<void>;
  /** Останавливает планировщик. */
  stop(): Promise<void>;
}

/** Зависимости планировщика обслуживания. */
export interface MaintenanceSchedulerOptions {
  readonly client: DatabaseClient;
  readonly retention: LogRetentionService;
  readonly settings: AppSettingsRepository;
  readonly clock: Clock;
  /** Интервал проверки расписания, в миллисекундах. */
  readonly intervalMs?: number;
  /** Логгер технических событий обслуживания. */
  readonly logger?: MaintenanceLogger;
}

/** Создаёт планировщик планового обслуживания. */
export function createMaintenanceScheduler(
  options: MaintenanceSchedulerOptions,
): MaintenanceScheduler {
  const intervalMs = options.intervalMs ?? DEFAULT_MAINTENANCE_INTERVAL_MS;

  let timer: NodeJS.Timeout | null = null;
  let started = false;
  let running = false;

  return {
    async start(): Promise<void> {
      if (started) {
        return;
      }
      started = true;

      tick();

      timer = setInterval(() => {
        tick();
      }, intervalMs);
      timer.unref();
    },

    async stop(): Promise<void> {
      started = false;
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
  };

  /** Проверяет расписание и выполняет процедуру, если она сегодня ещё не выполнялась. */
  function tick(): void {
    if (!started || running) {
      return;
    }
    running = true;

    try {
      const now = options.clock.now();
      const day = dayKey(now);

      if (readLastRunDay() === day) {
        return;
      }

      const report = options.retention.prune(now);
      writeLastRunDay(day);

      options.logger?.info(
        {
          event: 'maintenance.logs_pruned',
          removedJobLogs: report.removedJobLogs,
          removedAuditLogs: report.removedAuditLogs,
          retentionDays: report.retentionDays,
        },
        'старые записи журналов удалены по расписанию',
      );
    } catch (error: unknown) {
      options.logger?.warn(
        { event: 'maintenance.logs_prune_failed', reason: error instanceof Error ? error.message : String(error) },
        'очистка журналов по расписанию не выполнена',
      );
    } finally {
      running = false;
    }
  }

  /** Возвращает дату последнего запуска очистки. */
  function readLastRunDay(): string | null {
    const value = withTransaction(options.client, (tx) =>
      options.settings.getJson<string>(tx, LOG_RETENTION_LAST_RUN_SETTING_KEY),
    );
    return typeof value === 'string' ? value : null;
  }

  /** Запоминает дату запуска очистки. */
  function writeLastRunDay(day: string): void {
    withTransaction(options.client, (tx) =>
      options.settings.setJson(tx, LOG_RETENTION_LAST_RUN_SETTING_KEY, day, options.clock.now()),
    );
  }
}

/**
 * Возвращает календарную дату момента времени в локальной зоне.
 *
 * Очистка выполняется по пользовательским суткам: ночью студия обычно не
 * работает, и процедура приходится на начало нового дня.
 */
function dayKey(epochMilliseconds: number): string {
  const date = new Date(epochMilliseconds);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
