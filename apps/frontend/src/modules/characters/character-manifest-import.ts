/**
 * Импорт манифеста персонажа в черновик производственного профиля.
 *
 * Манифест задаёт геометрию персонажа, а библиотека проекта хранит файлы
 * частей. Преобразование сопоставляет их по имени файла и отдаёт готовый
 * документ профиля через существующий канонический адаптер.
 */
import type { AssetResponse, CharacterProfileDocument } from '@mig-studio/contracts';
import type { CharacterManifestCharacter, CharacterManifestPart } from '@mig-studio/shared';
import {
  buildCharacterProfileDocument,
  characterManifestPartPath,
  collectCharacterManifestIssues,
} from '@mig-studio/shared';

/** Проверяет, что значение похоже на персонажа манифеста. */
function isManifestCharacter(value: unknown): value is CharacterManifestCharacter {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const canvas = record.canvas;
  return (
    typeof record.characterId === 'string' &&
    typeof record.displayName === 'string' &&
    typeof canvas === 'object' &&
    canvas !== null &&
    typeof (canvas as Record<string, unknown>).width === 'number' &&
    typeof (canvas as Record<string, unknown>).height === 'number' &&
    Array.isArray(record.bones) &&
    Array.isArray(record.parts)
  );
}

/** Находит персонажа в манифесте или каталоге манифестов. */
export function readManifestCharacter(value: unknown, characterId: string): CharacterManifestCharacter {
  if (isManifestCharacter(value)) {
    if (value.characterId === characterId) {
      return value;
    }
    // ponytail: одиночный манифест без совпадения id — импортируем в выбранного персонажа.
    return value;
  }

  if (typeof value === 'object' && value !== null && Array.isArray((value as { characters?: unknown }).characters)) {
    const candidates = (value as { characters: unknown[] }).characters.filter(isManifestCharacter);
    const exact = candidates.find((character) => character.characterId === characterId);
    if (exact !== undefined) {
      return exact;
    }
    const [only] = candidates;
    if (candidates.length === 1 && only !== undefined) {
      return only;
    }
  }

  throw new Error('В манифесте нет персонажа с таким идентификатором и нет единственного кандидата.');
}

/** Имя файла части из manifest v1 или v2. */
function partFileName(part: CharacterManifestPart): string {
  const path = characterManifestPartPath(part);
  return path.split(/[\\/]/).at(-1) ?? path;
}

/**
 * Собирает документ профиля из манифеста и image-ассетов проекта.
 */
// ponytail: части сопоставляются по имени файла; при коллизиях добавить ручной выбор материала
export function buildImportedProfileDocument(
  character: CharacterManifestCharacter,
  assets: readonly AssetResponse[],
): CharacterProfileDocument {
  const issues = collectCharacterManifestIssues(character);
  if (issues.length > 0) {
    throw new Error(`Манифест содержит ошибки: ${issues.join(' ')}`);
  }

  const missing = new Set<string>();
  const document = buildCharacterProfileDocument(character, {
    assetIdOf: (part) => {
      const fileName = partFileName(part);
      const asset = assets.find(
        (entry) =>
          entry.mimeType.startsWith('image/') &&
          (entry.name === fileName ||
            entry.storedPath.endsWith(`/${fileName}`) ||
            entry.storedPath.endsWith(`\\${fileName}`)),
      );
      if (asset === undefined) {
        missing.add(fileName);
        return '';
      }
      return asset.id;
    },
  });

  if (missing.size > 0) {
    throw new Error(`В библиотеке проекта нет материалов: ${[...missing].join(', ')}.`);
  }
  return JSON.parse(JSON.stringify(document)) as CharacterProfileDocument;
}
