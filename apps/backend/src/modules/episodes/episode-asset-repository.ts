/**
 * Порт снятия ссылки ассета на эпизод.
 *
 * При удалении эпизода обычные ассеты остаются в библиотеке проекта: у них
 * обнуляется только ссылка на эпизод (`docs/DATABASE_SCHEMA.md` §4.7). Полный
 * домен ассетов появляется на этапе 7, поэтому на этом этапе доступен узкий
 * порт, который меняет только поле `episode_id`.
 */
import type { TransactionClient } from '@mig-studio/database';

/** Порт снятия ссылки ассета на эпизод. */
export interface EpisodeAssetReferenceRepository {
  /** Обнуляет `episode_id` у ассетов эпизода. */
  clearEpisodeReference(executor: TransactionClient, episodeId: string): void;
  /** Возвращает идентификаторы ассетов, связанных с эпизодом. */
  listEpisodeAssetIds(executor: TransactionClient, episodeId: string): string[];
  /** Восстанавливает ссылку ассета на эпизод. */
  restoreEpisodeReference(
    executor: TransactionClient,
    assetId: string,
    episodeId: string,
  ): void;
}
