/**
 * Порты доступа к монтажным таблицам: `episode_transitions` и
 * `episode_audio_tracks`.
 *
 * Граница модуля (ADR-052): сервис монтажа знает только форму строк и операции
 * над ними; SQL и Drizzle живут в реализациях портов.
 */
import type {
  episodeAudioTracks,
  episodeTransitions,
  TransactionClient,
} from '@mig-studio/database';
import type { AudioTrackKind, TimelineTransition } from '@mig-studio/shared';

/** Строка таблицы `episode_transitions`. */
export type EpisodeTransitionRecord = typeof episodeTransitions.$inferSelect;

/** Значения для вставки строки `episode_transitions`. */
export type NewEpisodeTransitionRecord = typeof episodeTransitions.$inferInsert;

/** Строка таблицы `episode_audio_tracks`. */
export type EpisodeAudioTrackRecord = typeof episodeAudioTracks.$inferSelect;

/** Значения для вставки строки `episode_audio_tracks`. */
export type NewEpisodeAudioTrackRecord = typeof episodeAudioTracks.$inferInsert;

/** Порт переходов монтажа. */
export interface EpisodeTransitionRepository {
  /**
   * Создаёт или заменяет переход кадра.
   *
   * Переход один на кадр (`uq_episode_transitions_scene`), поэтому правка
   * выполняется upsert'ом, а не последовательными вставкой и удалением.
   */
  upsert(executor: TransactionClient, record: NewEpisodeTransitionRecord): void;
  /** Возвращает переход кадра или `null`. */
  findByScene(executor: TransactionClient, sceneId: string): EpisodeTransitionRecord | null;
  /** Возвращает переходы указанных кадров. */
  listBySceneIds(
    executor: TransactionClient,
    sceneIds: readonly string[],
  ): EpisodeTransitionRecord[];
  /** Удаляет переход кадра; отсутствие перехода означает обычную склейку. */
  delete(executor: TransactionClient, sceneId: string): void;
}

/** Порт аудиодорожек эпизода. */
export interface EpisodeAudioTrackRepository {
  /** Создаёт дорожку. */
  insert(executor: TransactionClient, record: NewEpisodeAudioTrackRecord): void;
  /** Возвращает дорожку или `null`. */
  findById(executor: TransactionClient, trackId: string): EpisodeAudioTrackRecord | null;
  /** Возвращает дорожки эпизода. */
  listByEpisode(executor: TransactionClient, episodeId: string): EpisodeAudioTrackRecord[];
  /** Обновляет дорожку. */
  update(
    executor: TransactionClient,
    trackId: string,
    patch: {
      readonly name?: string;
      readonly kind?: AudioTrackKind;
      readonly assetId?: string;
      readonly startMs?: number;
      readonly volume?: number;
      readonly muted?: boolean;
      readonly updatedAt: number;
    },
  ): void;
  /** Удаляет дорожку. */
  delete(executor: TransactionClient, trackId: string): void;
}

/** Тип перехода, сохранённый в БД. */
export type StoredTransitionType = TimelineTransition;
