/**
 * Тесты математики монтажного таймлайна.
 *
 * Математика таймлайна — общий код сервера, интерфейса и worker'а, поэтому
 * проверяется именно он: урезание длительности перехода, раскладка кадров по
 * времени с наложением перехода и суммарная длительность эпизода
 * (TC-26-01…TC-26-03, `docs/TEST_SPECIFICATION.md`).
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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

test('монтаж: длительность перехода урезается до меньшего из соседних кадров', () => {
  assert.equal(shared.clampTransitionDurationMs(800, 5000, 4000), 800);
  assert.equal(shared.clampTransitionDurationMs(800, 5000, 300), 300);
  assert.equal(shared.clampTransitionDurationMs(800, 200, 5000), 200);
  assert.equal(shared.clampTransitionDurationMs(-10, 5000, 5000), 0);
});

test('монтаж: кадры без переходов идут подряд', () => {
  const timing = shared.computeTimelineTiming([
    { durationMs: 2000, transition: null },
    { durationMs: 3000, transition: null },
    { durationMs: 1500, transition: null },
  ]);

  assert.deepEqual(timing, [
    { startMs: 0, durationMs: 2000, transitionDurationMs: 0, transitionStartMs: 2000 },
    { startMs: 2000, durationMs: 3000, transitionDurationMs: 0, transitionStartMs: 5000 },
    { startMs: 5000, durationMs: 1500, transitionDurationMs: 0, transitionStartMs: 6500 },
  ]);
});

test('монтаж: переход накладывает конец кадра на начало следующего', () => {
  const timing = shared.computeTimelineTiming([
    { durationMs: 2000, transition: { durationMs: 500 } },
    { durationMs: 3000, transition: { durationMs: 500 } },
    { durationMs: 1500, transition: null },
  ]);

  // Начало перехода — момент, когда картинка следующего кадра уже появляется.
  assert.equal(timing[0].startMs, 0);
  assert.equal(timing[0].transitionStartMs, 1500);
  assert.equal(timing[1].startMs, 1500);
  assert.equal(timing[1].transitionStartMs, 4000);
  assert.equal(timing[2].startMs, 4000);
});

test('монтаж: переход после последнего кадра не учитывается', () => {
  const timing = shared.computeTimelineTiming([
    { durationMs: 2000, transition: { durationMs: 500 } },
    { durationMs: 3000, transition: { durationMs: 500 } },
  ]);

  assert.equal(timing[1].transitionDurationMs, 0);
  assert.equal(timing[1].transitionStartMs, 4500);
});

test('монтаж: длительность эпизода равна сумме кадров минус переходы', () => {
  const shots = [
    { durationMs: 2000, transition: { durationMs: 500 } },
    { durationMs: 3000, transition: { durationMs: 500 } },
    { durationMs: 1500, transition: null },
  ];

  assert.equal(shared.sumTimelineDurationMs(shots), 5500);
  assert.equal(shared.sumTimelineDurationMs(shots), 2000 + 3000 + 1500 - 500 - 500);
});

test('монтаж: пустой эпизод не даёт кадров и нулевого хронометража', () => {
  assert.deepEqual(shared.computeTimelineTiming([]), []);
  assert.equal(shared.sumTimelineDurationMs([]), 0);
});

test('монтаж: переходы ограничены списком типов', () => {
  assert.deepEqual(shared.TIMELINE_TRANSITION_VALUES, [
    'dissolve',
    'fade_to_black',
    'wipe_left',
    'wipe_right',
  ]);
});
