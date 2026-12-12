/**
 * Порт доступа к производственному профилю персонажа, его версиям и привязкам
 * сцен.
 *
 * Граница модуля (ADR-052): сервис производственного профиля знает только форму
 * строк и операции над ними; SQL и Drizzle живут в реализации порта.
 *
 * Статус версии профиля меняется условным UPDATE (`WHERE status = <ожидаемый>`):
 * параллельная операция не может проскочить между проверкой и записью.
 */
import type {
  characterProductionProfiles,
  characterProductionProfileVersions,
  sceneCharacterProfileReferences,
  TransactionClient,
} from '@mig-studio/database';
import type { ApprovalStatus } from '@mig-studio/shared';

/** Строка таблицы `character_production_profiles`. */
export type CharacterProductionProfileRecord = typeof characterProductionProfiles.$inferSelect;

/** Значения для вставки строки `character_production_profiles`. */
export type NewCharacterProductionProfileRecord = typeof characterProductionProfiles.$inferInsert;

/** Строка таблицы `character_production_profile_versions`. */
export type CharacterProductionProfileVersionRecord =
  typeof characterProductionProfileVersions.$inferSelect;

/** Значения для вставки строки `character_production_profile_versions`. */
export type NewCharacterProductionProfileVersionRecord =
  typeof characterProductionProfileVersions.$inferInsert;

/** Строка таблицы `scene_character_profile_references`. */
export type SceneCharacterProfileReferenceRecord =
  typeof sceneCharacterProfileReferences.$inferSelect;

/** Значения для вставки строки `scene_character_profile_references`. */
export type NewSceneCharacterProfileReferenceRecord =
  typeof sceneCharacterProfileReferences.$inferInsert;

/** Порт производственного профиля персонажа. */
export interface CharacterProductionRepository {
  /** Создаёт профиль персонажа. */
  insertProfile(
    executor: TransactionClient,
    record: NewCharacterProductionProfileRecord,
  ): void;
  /** Возвращает профиль по идентификатору или `null`. */
  findProfileById(
    executor: TransactionClient,
    profileId: string,
  ): CharacterProductionProfileRecord | null;
  /**
   * Возвращает профиль персонажа проекта или `null`.
   *
   * Уникальный индекс `uq_character_production_profiles_character` допускает не
   * более одного профиля у персонажа проекта.
   */
  findProfileByCharacter(
    executor: TransactionClient,
    projectId: string,
    characterId: string,
  ): CharacterProductionProfileRecord | null;
  /** Обновляет отметку времени профиля. */
  touchProfile(executor: TransactionClient, profileId: string, updatedAt: number): void;

  /** Создаёт версию профиля. */
  insertVersion(
    executor: TransactionClient,
    record: NewCharacterProductionProfileVersionRecord,
  ): void;
  /** Возвращает версию или `null`. */
  findVersionById(
    executor: TransactionClient,
    versionId: string,
  ): CharacterProductionProfileVersionRecord | null;
  /** Возвращает версии профиля от новых к старым. */
  listVersionsByProfile(
    executor: TransactionClient,
    profileId: string,
  ): CharacterProductionProfileVersionRecord[];
  /** Возвращает утверждённую версию профиля или `null`. */
  findApprovedVersion(
    executor: TransactionClient,
    profileId: string,
  ): CharacterProductionProfileVersionRecord | null;
  /** Возвращает следующий порядковый номер версии. */
  nextVersionNumber(executor: TransactionClient, profileId: string): number;
  /**
   * Записывает документ версии.
   *
   * Документ меняется только у черновика: условный UPDATE по статусу не даёт
   * изменить версию, которая уже ушла на утверждение.
   */
  updateVersionDocument(
    executor: TransactionClient,
    versionId: string,
    documentJson: string,
  ): boolean;
  /** Переводит версию в новый статус. */
  updateVersionStatus(
    executor: TransactionClient,
    versionId: string,
    expectedStatus: ApprovalStatus,
    nextStatus: ApprovalStatus,
    timestamps: {
      readonly submittedAt?: number | null;
      readonly approvedAt?: number | null;
      readonly archivedAt?: number | null;
    },
  ): boolean;

  /** Возвращает привязки персонажей сцены к версиям профиля. */
  listReferencesByScene(
    executor: TransactionClient,
    sceneId: string,
  ): SceneCharacterProfileReferenceRecord[];
  /** Возвращает привязку по ключу `(sceneId, characterId)` или `null`. */
  findReference(
    executor: TransactionClient,
    sceneId: string,
    characterId: string,
  ): SceneCharacterProfileReferenceRecord | null;
  /** Создаёт привязку. */
  insertReference(
    executor: TransactionClient,
    record: NewSceneCharacterProfileReferenceRecord,
  ): void;
  /** Удаляет привязку по ключу `(sceneId, characterId)`. */
  deleteReference(executor: TransactionClient, sceneId: string, characterId: string): void;
  /** Считает привязки к версии: версия в работе не архивируется. */
  countReferencesByVersion(executor: TransactionClient, versionId: string): number;
}
