/**
 * Порт доступа к каталогу локаций.
 *
 * Граница модуля (ADR-052): сервис сценария знает только форму строк и операции
 * над ними; SQL и Drizzle живут в реализации порта.
 *
 * Статус локации меняется условным UPDATE (`WHERE status = <ожидаемый>`):
 * параллельная операция не может проскочить между проверкой и записью.
 */
import type { ApprovalStatus } from '@mig-studio/shared';
import type { locations, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `locations`. */
export type LocationRecord = typeof locations.$inferSelect;

/** Значения для вставки строки `locations`. */
export type NewLocationRecord = typeof locations.$inferInsert;

/** Порт каталога локаций. */
export interface LocationRepository {
  /** Создаёт локацию. */
  insert(executor: TransactionClient, record: NewLocationRecord): void;
  /** Возвращает локацию по идентификатору или `null`. */
  findById(executor: TransactionClient, locationId: string): LocationRecord | null;
  /** Возвращает локацию проекта с именем или `null`. */
  findByName(
    executor: TransactionClient,
    projectId: string,
    name: string,
  ): LocationRecord | null;
  /** Возвращает локации проекта по имени. */
  listByProject(executor: TransactionClient, projectId: string): LocationRecord[];
  /** Возвращает идентификаторы локаций, у которых фон — этот ассет. */
  findIdsByBackgroundAsset(
    executor: TransactionClient,
    assetId: string,
  ): string[];
  /** Обновляет локацию. */
  update(
    executor: TransactionClient,
    locationId: string,
    patch: {
      readonly name?: string;
      readonly description?: string;
      readonly backgroundAssetId?: string | null;
      readonly updatedAt: number;
    },
  ): void;
  /** Переводит локацию в новый статус. */
  updateStatus(
    executor: TransactionClient,
    locationId: string,
    expectedStatus: ApprovalStatus,
    nextStatus: ApprovalStatus,
    updatedAt: number,
  ): boolean;
}
