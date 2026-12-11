/**
 * Сервис Production Settings.
 *
 * Production Settings отвечает на вопрос «как снимаем» и отделена от Bible
 * (ADR-022). Master-холст в Foundation закреплён на `1920×1080`/`16:9`
 * (ADR-044): попытка изменить растр или соотношение сторон отклоняется, а
 * остальные технические параметры настраиваются.
 */
import type {
  ProductionSettingsResponse,
  ProductionSettingsUpdateRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';
import type { MasterAspectRatio } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { isSameJson } from '../../infrastructure/json-equality.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import { requireActiveProject, requireReadableProject } from './project-access.js';
import type { ProductionSettingsRecord, ProductionSettingsRepository } from './production-settings-repository.js';
import type { ProjectStatusReader } from './project-repository.js';

/** Единственный допустимый master-формат Foundation (ADR-044). */
export const MASTER_ASPECT_RATIO: MasterAspectRatio = '16:9';

/** Зависимости сервиса Production Settings. */
export interface ProductionSettingsServiceOptions {
  readonly client: DatabaseClient;
  readonly productionSettings: ProductionSettingsRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
}

/** Сервис Production Settings. */
export interface ProductionSettingsService {
  /** Возвращает технические настройки проекта. */
  get(projectId: string): ProductionSettingsResponse;
  /** Обновляет технические настройки проекта. */
  update(
    projectId: string,
    input: ProductionSettingsUpdateRequest,
  ): ProductionSettingsResponse;
}

/** Создаёт сервис Production Settings. */
export function createProductionSettingsService(
  options: ProductionSettingsServiceOptions,
): ProductionSettingsService {
  return {
    get(projectId: string): ProductionSettingsResponse {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
        const settings = options.productionSettings.findByProject(tx, projectId);
        if (settings === null) {
          throw new DomainError('NOT_FOUND');
        }
        return toProductionSettingsResponse(settings);
      });
    },

    update(
      projectId: string,
      input: ProductionSettingsUpdateRequest,
    ): ProductionSettingsResponse {
      const masterAspectRatio = input.masterAspectRatio;
      assertMasterAspectRatio(masterAspectRatio);
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const settings = options.productionSettings.findByProject(tx, projectId);
        if (settings === null) {
          throw new DomainError('NOT_FOUND');
        }

        assertMasterFormatImmutable(input, settings);

        const nextRenderSettings =
          input.renderSettings ?? parseSection(settings.renderSettingsJson);
        const nextExportSettings =
          input.exportSettings ?? parseSection(settings.exportSettingsJson);
        const nextProductionSettings =
          input.productionSettings ?? parseSection(settings.productionSettingsJson);

        // В аудит попадают только действительно изменившиеся поля: идемпотентный
        // PATCH не должен выглядеть как изменение (ADR-058).
        const changedFields: string[] = [];
        if (input.fps !== undefined && input.fps !== settings.fps) {
          changedFields.push('fps');
        }
        if (input.masterWidth !== undefined && input.masterWidth !== settings.masterWidth) {
          changedFields.push('masterWidth');
        }
        if (input.masterHeight !== undefined && input.masterHeight !== settings.masterHeight) {
          changedFields.push('masterHeight');
        }
        if (masterAspectRatio !== undefined && masterAspectRatio !== settings.masterAspectRatio) {
          changedFields.push('masterAspectRatio');
        }
        if (
          input.renderSettings !== undefined &&
          !isSameSection(input.renderSettings, parseSection(settings.renderSettingsJson))
        ) {
          changedFields.push('renderSettings');
        }
        if (
          input.exportSettings !== undefined &&
          !isSameSection(input.exportSettings, parseSection(settings.exportSettingsJson))
        ) {
          changedFields.push('exportSettings');
        }
        if (
          input.productionSettings !== undefined &&
          !isSameSection(input.productionSettings, parseSection(settings.productionSettingsJson))
        ) {
          changedFields.push('productionSettings');
        }

        options.productionSettings.update(tx, projectId, {
          ...(input.fps === undefined ? {} : { fps: input.fps }),
          ...(input.masterWidth === undefined ? {} : { masterWidth: input.masterWidth }),
          ...(input.masterHeight === undefined ? {} : { masterHeight: input.masterHeight }),
          ...(masterAspectRatio === undefined ? {} : { masterAspectRatio }),
          ...(input.renderSettings === undefined
            ? {}
            : { renderSettingsJson: JSON.stringify(input.renderSettings) }),
          ...(input.exportSettings === undefined
            ? {}
            : { exportSettingsJson: JSON.stringify(input.exportSettings) }),
          ...(input.productionSettings === undefined
            ? {}
            : { productionSettingsJson: JSON.stringify(input.productionSettings) }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'production_settings.updated',
            entityType: 'production_settings',
            entityId: projectId,
            summary: 'Технические настройки производства обновлены',
            details: { fields: changedFields },
          },
          tx,
        );

        return {
          projectId,
          fps: input.fps ?? settings.fps,
          masterWidth: input.masterWidth ?? settings.masterWidth,
          masterHeight: input.masterHeight ?? settings.masterHeight,
          masterAspectRatio: masterAspectRatio ?? settings.masterAspectRatio,
          renderSettings: nextRenderSettings,
          exportSettings: nextExportSettings,
          productionSettings: nextProductionSettings,
          updatedAt: toIsoTimestamp(now),
        };
      });
    },
  };
}

/**
 * Проверяет неизменность master-формата (ADR-044).
 *
 * Отказ срабатывает на фактическом изменении растра, а не на самом факте
 * передачи полей: клиент, который отправляет форму целиком, меняет FPS и
 * получает текущий растр обратно, а не `MASTER_FORMAT_IMMUTABLE`.
 */
function assertMasterFormatImmutable(
  input: ProductionSettingsUpdateRequest,
  settings: ProductionSettingsRecord,
): void {
  const rasterChanged =
    (input.masterWidth !== undefined && input.masterWidth !== settings.masterWidth) ||
    (input.masterHeight !== undefined && input.masterHeight !== settings.masterHeight);
  if (rasterChanged) {
    throw new DomainError('MASTER_FORMAT_IMMUTABLE');
  }
}

/**
 * Сравнивает разделы настроек по содержимому.
 *
 * Порядок ключей не считается изменением: раздел с теми же значениями в
 * другом порядке — тот же раздел.
 */
function isSameSection(left: unknown, right: unknown): boolean {
  return isSameJson(left, right);
}

/**
 * Проверяет соотношение сторон master-формата.
 *
 * Тип-guard сужает значение до единственного допустимого `16:9`, поэтому в
 * хранилище попадает только значение из allowlist'а схемы.
 */
function assertMasterAspectRatio(
  value: string | undefined,
): asserts value is MasterAspectRatio | undefined {
  if (value !== undefined && value !== MASTER_ASPECT_RATIO) {
    throw new DomainError('MASTER_ASPECT_RATIO_NOT_ALLOWED');
  }
}

/** Преобразует строку настроек в ответ API. */
export function toProductionSettingsResponse(settings: {
  readonly projectId: string;
  readonly fps: number;
  readonly masterWidth: number;
  readonly masterHeight: number;
  readonly masterAspectRatio: string;
  readonly renderSettingsJson: string;
  readonly exportSettingsJson: string;
  readonly productionSettingsJson: string;
  readonly updatedAt: number;
}): ProductionSettingsResponse {
  return {
    projectId: settings.projectId,
    fps: settings.fps,
    masterWidth: settings.masterWidth,
    masterHeight: settings.masterHeight,
    masterAspectRatio: settings.masterAspectRatio,
    renderSettings: parseSection(settings.renderSettingsJson),
    exportSettings: parseSection(settings.exportSettingsJson),
    productionSettings: parseSection(settings.productionSettingsJson),
    updatedAt: toIsoTimestamp(settings.updatedAt),
  };
}

/** Разбирает JSON-объект настроек. */
function parseSection(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new DomainError('INTERNAL_ERROR');
  }
  return parsed as Record<string, unknown>;
}
