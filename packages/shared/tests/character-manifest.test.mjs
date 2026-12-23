/**
 * Тесты чтения манифеста персонажа.
 *
 * Манифест — источник геометрии персонажа, профиль — способ её прочитать
 * каноническим ригом. Проверяется перенос полей без потерь: pivot, offset,
 * scale, zIndex, прозрачность, роли костей и путь к файлу части.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const packageDistEntry = fileURLToPath(new URL('../dist/index.js', import.meta.url));

if (!existsSync(packageDistEntry)) {
  throw new Error(
    `пакет @mig-studio/shared не собран: отсутствует ${packageDistEntry}. ` +
      'Выполните `npm run build --workspace @mig-studio/shared`.',
  );
}

const shared = await import(pathToFileURL(packageDistEntry).href);

/** Персонаж в формате манифеста v2. */
function createManifestCharacter() {
  return {
    characterId: 'miron',
    displayName: 'Мирон',
    canvas: { width: 330, height: 750 },
    bones: [
      {
        id: 'body',
        name: 'Корпус',
        parentId: null,
        offsetX: 0.5,
        offsetY: 0.52,
        rotation: 0,
      },
      {
        id: 'shoulder-l',
        name: 'Левое плечо',
        parentId: 'body',
        offsetX: -0.264,
        offsetY: -0.247,
        rotation: 0,
      },
    ],
    boneRoles: {
      body: 'body',
      arm_l: 'shoulder-l',
      arm_missing: 'shoulder-missing',
    },
    parts: [
      {
        id: 'torso',
        name: 'miron-torso.png',
        boneId: 'body',
        pivotX: 0.52,
        pivotY: 0.557,
        offsetX: 0,
        offsetY: -0.011,
        scale: 1.414,
        zIndex: 20,
        opacity: 1,
      },
    ],
    overlays: [
      {
        id: 'mouth-open',
        name: 'miron-mouth-open.png',
        boneId: 'body',
        pivotX: 0.375,
        pivotY: 0.972,
        offsetX: 0,
        offsetY: 0,
        scale: 1.097,
        zIndex: 53,
        opacity: 0,
      },
    ],
  };
}

test('профиль из манифеста переносит геометрию частей без изменений', () => {
  const document = shared.buildCharacterProfileDocument(createManifestCharacter(), {
    assetIdOf: (part) => `asset:${part.id}`,
  });

  assert.equal(document.version, 1);
  assert.deepEqual(document.canvas, { width: 330, height: 750 });
  assert.equal(document.bones.length, 2);
  assert.equal(document.bones[0].id, 'body');
  assert.equal(document.bones[1].parentId, 'body');

  const torso = document.parts.find((part) => part.id === 'torso');
  assert.ok(torso !== undefined);
  assert.equal(torso.assetId, 'asset:torso');
  assert.equal(torso.boneId, 'body');
  assert.equal(torso.pivotX, 0.52);
  assert.equal(torso.pivotY, 0.557);
  assert.equal(torso.offsetY, -0.011);
  assert.equal(torso.scale, 1.414);
  assert.equal(torso.zIndex, 20);
  assert.equal(torso.rotation, 0);
  assert.equal(torso.opacity, 1);
});

test('лицевые оверлеи попадают в профиль скрытыми и отключаются флагом', () => {
  const character = createManifestCharacter();

  const withOverlays = shared.buildCharacterProfileDocument(character, {
    assetIdOf: (part) => part.id,
  });
  const overlay = withOverlays.parts.find((part) => part.id === 'mouth-open');
  assert.ok(overlay !== undefined);
  assert.equal(overlay.opacity, 0);
  assert.equal(overlay.zIndex, 53);

  const withoutOverlays = shared.buildCharacterProfileDocument(character, {
    assetIdOf: (part) => part.id,
    includeOverlays: false,
  });
  assert.equal(
    withoutOverlays.parts.some((part) => part.id === 'mouth-open'),
    false,
    'оверлеи исключены из профиля',
  );
});

test('роли костей сохраняют направление «роль → кость» и отбрасывают неизвестные', () => {
  const document = shared.buildCharacterProfileDocument(createManifestCharacter(), {
    assetIdOf: (part) => part.id,
  });

  assert.equal(document.boneRoles['body'], 'body');
  assert.equal(document.boneRoles['arm_l'], 'shoulder-l');
  assert.equal(
    document.boneRoles['arm_missing'],
    undefined,
    'роль без кости не попадает в профиль',
  );
});

test('манифест v1 без ролей получает роли по старым именам костей', () => {
  const character = createManifestCharacter();
  delete character.boneRoles;
  character.bones = [
    {
      id: 'body',
      name: 'Корпус',
      parentId: null,
      offsetX: 0.5,
      offsetY: 0.5,
      rotation: 0,
    },
    {
      id: 'arm-l-upper',
      name: 'Левое плечо',
      parentId: 'body',
      offsetX: -0.2,
      offsetY: -0.2,
      rotation: 0,
    },
    {
      id: 'arm-l-lower',
      name: 'Левый локоть',
      parentId: 'arm-l-upper',
      offsetX: 0,
      offsetY: 0.1,
      rotation: 0,
    },
  ];

  const roles = shared.collectCharacterManifestBoneRoles(character);

  assert.equal(roles['body'], 'body');
  assert.equal(roles['arm_l'], 'arm-l-upper');
  assert.equal(roles['arm_l_forearm'], 'arm-l-lower');
  assert.equal(roles['arm_r'], undefined, 'роли без кости не появляются');
});

test('путь к файлу части берётся из манифеста v1 или собирается из имени v2', () => {
  const v1Part = { id: 'head', name: 'miron-head.png', path: 'parts/miron-head.png' };
  const v2Part = { id: 'head', name: 'miron-head.png' };

  assert.equal(shared.characterManifestPartPath(v1Part), 'parts/miron-head.png');
  assert.equal(shared.characterManifestPartPath(v2Part), 'parts/miron-head.png');
  assert.equal(
    shared.characterManifestPartPath(v2Part, { partsDirectory: 'graphics' }),
    'graphics/miron-head.png',
  );
});

test('проверка манифеста находит неизвестные кости, дубли и повтор роли', () => {
  const character = createManifestCharacter();
  character.parts.push({ ...character.parts[0], id: 'torso' });
  character.parts.push({
    ...character.parts[0],
    id: 'ghost',
    boneId: 'no-such-bone',
    pivotX: 1.4,
    pivotY: 0.2,
  });

  const issues = shared.collectCharacterManifestIssues(character);

  assert.ok(issues.some((issue) => issue.includes('объявлена дважды')));
  assert.ok(issues.some((issue) => issue.includes('несуществующей кости')));
  assert.ok(issues.some((issue) => issue.includes('Роль «arm_missing»')));
});

test('pivot за пределами PNG сообщается как замечание, а не как поломка сборки', () => {
  const character = createManifestCharacter();
  character.parts[0].pivotX = 1.4;
  character.parts[0].pivotY = 0.2;

  const issues = shared.collectCharacterManifestIssues(character);
  const notices = shared.collectCharacterManifestNotices(character);

  assert.ok(!issues.some((issue) => issue.includes('pivot')));
  assert.ok(notices.some((notice) => notice.includes('pivot вне изображения')));
});

test('проверка манифеста находит цикл в дереве костей', () => {
  const character = createManifestCharacter();
  character.bones[0].parentId = 'shoulder-l';

  const issues = shared.collectCharacterManifestIssues(character);

  assert.ok(issues.some((issue) => issue.includes('Цикл в дереве костей')));
});

test('путь к дистрибутиву пакета существует', () => {
  assert.ok(existsSync(join(fileURLToPath(new URL('..', import.meta.url)), 'dist', 'index.js')));
});
