import type { AssetResponse } from '@mig-studio/contracts';
import type { CharacterManifestCharacter } from '@mig-studio/shared';
import { describe, expect, it } from 'vitest';

import { buildImportedProfileDocument, readManifestCharacter } from './character-manifest-import';

function asset(id: string, name: string): AssetResponse {
  return {
    id,
    projectId: 'project-1',
    episodeId: null,
    name,
    category: 'characters',
    description: '',
    storedPath: `assets/${name}`,
    mimeType: 'image/png',
    sizeBytes: 100,
    checksumSha256: 'a'.repeat(64),
    status: 'approved',
    isCanonical: false,
    canonicalVersionId: null,
    supersedesAssetId: null,
    supersededByAssetId: null,
    sceneIds: [],
    metadata: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

const manifest: CharacterManifestCharacter = {
  characterId: 'new-hero',
  displayName: 'Новый герой',
  canvas: { width: 300, height: 600 },
  bones: [{ id: 'body', name: 'Корпус', parentId: null, offsetX: 0.5, offsetY: 0.5, rotation: 0 }],
  boneRoles: { body: 'body' },
  parts: [
    {
      id: 'body-part',
      name: 'body.png',
      boneId: 'body',
      pivotX: 0.5,
      pivotY: 0.5,
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      zIndex: 0,
    },
  ],
};

describe('импорт манифеста персонажа', () => {
  it('выбирает персонажа из каталога и сопоставляет части с ассетами', () => {
    const character = readManifestCharacter({ characters: [manifest] }, 'new-hero');
    const document = buildImportedProfileDocument(character, [asset('asset-1', 'body.png')]);

    expect(document.canvas).toEqual({ width: 300, height: 600 });
    expect(document.parts[0]?.assetId).toBe('asset-1');
    expect(document.boneRoles).toEqual({ body: 'body' });
  });

  it('принимает одиночный манифест с другим id для выбранного персонажа', () => {
    const character = readManifestCharacter({ ...manifest, characterId: 'other-id' }, 'new-hero');
    expect(character.characterId).toBe('other-id');
  });

  it('отказывает, если часть не найдена в библиотеке проекта', () => {
    expect(() => buildImportedProfileDocument(manifest, [asset('asset-1', 'other.png')])).toThrow(
      'В библиотеке проекта нет материалов: body.png.',
    );
  });

  it('отказывает, если манифест ссылается на несуществующую кость', () => {
    const broken: CharacterManifestCharacter = {
      ...manifest,
      parts: [{ ...manifest.parts[0]!, boneId: 'missing' }],
    };

    expect(() => buildImportedProfileDocument(broken, [asset('asset-1', 'body.png')])).toThrow(
      'Манифест содержит ошибки:',
    );
  });
});
