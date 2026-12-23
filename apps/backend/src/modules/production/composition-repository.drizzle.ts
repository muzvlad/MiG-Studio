/**
 * Реализация порта композиции сцены поверх Drizzle.
 *
 * Документ композиции хранится в `scenes.metadata_json` под ключом
 * `composition`. Пользовательские метаданные сцены занимают остальные ключи и
 * не затираются: композиция и произвольные заметки — независимые ветви JSON.
 * Оптимистичная блокировка через `scenes.composition_version`: каждая запись
 * инкрементирует версию, конфликт возвращает 0 изменённых строк.
 */
import { and, eq } from 'drizzle-orm';

import { sceneCompositionSchema, type SceneComposition } from '@mig-studio/contracts';
import { scenes, type TransactionClient } from '@mig-studio/database';

import { COMPOSITION_METADATA_KEY, type CompositionRepository } from './composition-repository.js';

/** Создаёт repository композиции сцены. */
export function createCompositionRepository(): CompositionRepository {
  return {
    read(executor: TransactionClient, sceneId: string): SceneComposition | null {
      const row = executor
        .select({ metadataJson: scenes.metadataJson })
        .from(scenes)
        .where(eq(scenes.id, sceneId))
        .get();

      if (row === undefined) {
        return null;
      }

      const metadata = parseObject(row.metadataJson);
      const raw = metadata[COMPOSITION_METADATA_KEY];
      if (raw === undefined) {
        return null;
      }

      const parsed = sceneCompositionSchema.safeParse(raw);
      if (!parsed.success) {
        // Повреждённый документ не должен ломать чтение сцены: композиция
        // считается пустой, а исходные данные остаются в метаданных.
        return null;
      }
      return parsed.data;
    },

    write(executor: TransactionClient, sceneId: string, composition: SceneComposition, expectedVersion: number): number {
      const row = executor
        .select({ metadataJson: scenes.metadataJson, compositionVersion: scenes.compositionVersion })
        .from(scenes)
        .where(eq(scenes.id, sceneId))
        .get();

      if (row === undefined) {
        return 0;
      }

      if (row.compositionVersion !== expectedVersion) {
        return 0;
      }

      const metadata = parseObject(row.metadataJson);
      metadata[COMPOSITION_METADATA_KEY] = composition;

      const result = executor
        .update(scenes)
        .set({
          metadataJson: JSON.stringify(metadata),
          compositionVersion: row.compositionVersion + 1,
        })
        .where(
          and(
            eq(scenes.id, sceneId),
            eq(scenes.compositionVersion, expectedVersion),
          ),
        )
        .run();
      return result.changes ?? 0;
    },
  };
}

/** Разбирает JSON-объект из строки колонки. */
function parseObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Повреждённые метаданные не являются причиной отказа: composition
    // записывается в новый объект.
  }
  return {};
}
