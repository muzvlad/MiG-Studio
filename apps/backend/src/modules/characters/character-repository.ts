/**
 * Порт доступа к таблице `characters`.
 *
 * Персонаж — нормализованная сущность проекта со своим lifecycle и approval
 * status (ADR-035). Структурированных данных персонажей в Bible нет, поэтому
 * модуль читает и пишет только эту таблицу.
 */
import type { ApprovalStatus } from '@mig-studio/shared';
import type { characters, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `characters`. */
export type CharacterRecord = typeof characters.$inferSelect;

/** Значения для вставки строки `characters`. */
export type NewCharacterRecord = typeof characters.$inferInsert;

/**
 * Узкий порт чтения персонажа.
 *
 * Его использует модуль сцен: связь сцены с персонажем допустима только внутри
 * одного проекта (ADR-033), поэтому сцене нужен проект персонажа.
 */
export interface CharacterStatusReader {
  /** Возвращает персонажа или `null`. */
  findById(executor: TransactionClient, characterId: string): CharacterRecord | null;
}

/** Порт таблицы `characters`. */
export interface CharacterRepository extends CharacterStatusReader {
  /** Создаёт персонажа. */
  insert(executor: TransactionClient, record: NewCharacterRecord): void;
  /** Возвращает персонажа проекта по имени или `null`. */
  findByName(
    executor: TransactionClient,
    projectId: string,
    name: string,
  ): CharacterRecord | null;
  /** Возвращает персонажей проекта. */
  listByProject(executor: TransactionClient, projectId: string): CharacterRecord[];
  /**
   * Возвращает имена персонажей по списку идентификаторов.
   *
   * Ключ карты — идентификатор персонажа, значение — имя. Персонаж, которого
   * нет в списке, в карте отсутствует.
   */
  findNamesByIds(
    executor: TransactionClient,
    characterIds: readonly string[],
  ): Map<string, string>;
  /** Обновляет персонажа. */
  update(
    executor: TransactionClient,
    characterId: string,
    patch: {
      readonly name?: string;
      readonly description?: string;
      readonly age?: string;
      readonly height?: string;
      readonly appearanceFeatures?: string;
      readonly personalityFeatures?: string;
      readonly speechStyle?: string;
      readonly approvalStatus?: ApprovalStatus;
      readonly additionalMetadataJson?: string;
      readonly updatedAt: number;
    },
  ): void;
}
