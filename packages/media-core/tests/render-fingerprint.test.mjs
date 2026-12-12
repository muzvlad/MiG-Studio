/**
 * Тесты отпечатка кадра сцены.
 *
 * Отпечаток — производная величина: он вычисляется из снимка рендера и
 * отвечает на вопрос «готовый файл ещё соответствует сцене?». Проверяется
 * именно каноничность: порядок ключей не влияет на отпечаток, порядок слоёв
 * влияет (TC-27-01…TC-27-03, `docs/TEST_SPECIFICATION.md`, ISSUE-27).
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const packageDistEntry = fileURLToPath(new URL('../dist/index.js', import.meta.url));

if (!existsSync(packageDistEntry)) {
  throw new Error(
    `пакет @mig-studio/media-core не собран: отсутствует ${packageDistEntry}. ` +
      'Выполните `npm run build --workspace @mig-studio/media-core`.',
  );
}

const mediaCore = await import(pathToFileURL(packageDistEntry).href);

/** Минимальный снимок кадра для проверки отпечатка. */
function snapshot() {
  return {
    sceneId: 'scene-1',
    projectId: 'project-1',
    episodeId: 'episode-1',
    width: 1920,
    height: 1080,
    fps: 24,
    durationMs: 30_000,
    backgroundColor: '#101828',
    layers: [
      {
        id: 'layer-1',
        kind: 'background',
        name: 'Фон',
        characterId: null,
        sourcePath: 'D:\\storage\\assets\\background.png',
        positionX: 0.5,
        positionY: 0.5,
        scale: 1,
        zIndex: 0,
        animation: 'static',
        startMs: 0,
        endMs: null,
        character: null,
      },
    ],
    dialogue: [],
    composition: { keyObjects: [] },
  };
}

test('TC-27-01: канонический JSON не зависит от порядка ключей', () => {
  const source = { b: 2, a: 1, nested: { y: [1, 2], x: 'значение' } };
  const reordered = { nested: { x: 'значение', y: [1, 2] }, a: 1, b: 2 };

  assert.equal(mediaCore.canonicalJson(source), mediaCore.canonicalJson(reordered));
  assert.equal(mediaCore.canonicalJson(source), '{"a":1,"b":2,"nested":{"x":"значение","y":[1,2]}}');
});

test('TC-27-01: порядок элементов массива значим', () => {
  const first = { layers: [{ id: 'a' }, { id: 'b' }] };
  const second = { layers: [{ id: 'b' }, { id: 'a' }] };

  assert.notEqual(mediaCore.canonicalJson(first), mediaCore.canonicalJson(second));
  assert.notEqual(
    mediaCore.computeRenderFingerprint(first),
    mediaCore.computeRenderFingerprint(second),
  );
});

test('TC-27-02: отпечаток одинакового снимка стабилен', () => {
  const first = mediaCore.computeRenderFingerprint(snapshot());
  const second = mediaCore.computeRenderFingerprint(snapshot());

  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{64}$/, 'отпечаток — SHA-256 в шестнадцатеричном виде');
});

test('TC-27-02: отпечаток не зависит от порядка ключей снимка', () => {
  const source = snapshot();
  const reordered = Object.fromEntries(Object.entries(source).reverse());

  assert.equal(
    mediaCore.computeRenderFingerprint(source),
    mediaCore.computeRenderFingerprint(reordered),
  );
});

test('TC-27-03: изменение содержимого снимка меняет отпечаток', () => {
  const base = mediaCore.computeRenderFingerprint(snapshot());

  const changedColor = mediaCore.computeRenderFingerprint({
    ...snapshot(),
    backgroundColor: '#ffffff',
  });
  const changedDuration = mediaCore.computeRenderFingerprint({
    ...snapshot(),
    durationMs: 60_000,
  });
  const changedLayer = mediaCore.computeRenderFingerprint({
    ...snapshot(),
    layers: [{ ...snapshot().layers[0], scale: 0.5 }],
  });

  assert.notEqual(base, changedColor);
  assert.notEqual(base, changedDuration);
  assert.notEqual(base, changedLayer);
});
