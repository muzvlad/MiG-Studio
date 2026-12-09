/**
 * Чтение проекта эпизода и сцены для модуля ассетов.
 *
 * Модуль ассетов не знает структуру эпизодов и сцен: ему достаточно знать,
 * какому проекту принадлежит сущность, чтобы не допустить пересечения границ
 * проектов (ADR-033). Порт объявлен в модуле ассетов, реализация — здесь.
 */
import type { TransactionClient } from '@mig-studio/database';

import type { AssetScopeReader } from '../assets/asset-service.js';
import type { EpisodeRepository } from './episode-repository.js';
import type { SceneRepository } from './scene-repository.js';

/** Зависимости reader'а проекта эпизода и сцены. */
export interface AssetScopeReaderOptions {
  readonly episodes: EpisodeRepository;
  readonly scenes: SceneRepository;
}

/** Создаёт reader'а проекта эпизода и сцены. */
export function createAssetScopeReader(options: AssetScopeReaderOptions): AssetScopeReader {
  return {
    findEpisodeProjectId(executor: TransactionClient, episodeId: string): string | null {
      const episode = options.episodes.findById(executor, episodeId);
      return episode === null ? null : episode.projectId;
    },

    findSceneProjectId(executor: TransactionClient, sceneId: string): string | null {
      const scene = options.scenes.findById(executor, sceneId);
      return scene === null ? null : scene.projectId;
    },
  };
}
