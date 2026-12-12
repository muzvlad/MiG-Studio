/**
 * Тесты математики раскадровки.
 *
 * Математика раскадровки — общий код сервера и интерфейса, поэтому проверяется
 * именно он: оценка длительности речи, накопленный тайминг кадров и перебор
 * хронометража (TC-25-01…TC-25-02, `docs/TEST_SPECIFICATION.md`).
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

test('раскадровка: описание действия не занимает времени', () => {
  assert.equal(
    shared.estimateSpeechDurationMs({ kind: 'action', text: 'Гера входит в комнату.' }),
    0,
  );
});

test('раскадровка: короткая реплика получает минимальную длительность', () => {
  const duration = shared.estimateSpeechDurationMs({ kind: 'dialogue', text: 'А' });

  assert.equal(duration, shared.SPEECH_MIN_LINE_MS);
  assert.equal(shared.SPEECH_MIN_LINE_MS, 600);
});

test('раскадровка: длительность речи считается по формуле «знаки в секунду + пауза»', () => {
  const text = 'Привет, Мирон!';
  const expected =
    Math.round((text.length / shared.SPEECH_CHARS_PER_SECOND) * 1000) +
    shared.SPEECH_LINE_PAUSE_MS;

  assert.equal(shared.estimateSpeechDurationMs({ kind: 'dialogue', text }), expected);
  assert.equal(shared.SPEECH_CHARS_PER_SECOND, 10);
  assert.equal(shared.SPEECH_LINE_PAUSE_MS, 400);
});

test('раскадровка: длительность речи растёт от длины текста', () => {
  const short = shared.estimateSpeechDurationMs({ kind: 'dialogue', text: 'Привет, Мирон!' });
  const long = shared.estimateSpeechDurationMs({
    kind: 'dialogue',
    text: 'Привет, Мирон! Сегодня мы соберёмся в комнате и посчитаем звёзды до самого утра.',
  });

  assert.ok(long > short, 'длинная реплика звучит дольше');
  const expected =
    Math.round((longTextLength() / shared.SPEECH_CHARS_PER_SECOND) * 1000) +
    shared.SPEECH_LINE_PAUSE_MS;
  assert.equal(
    shared.estimateSpeechDurationMs({ kind: 'dialogue', text: longText() }),
    Math.max(shared.SPEECH_MIN_LINE_MS, expected),
  );
});

test('раскадровка: пустая реплика не оценивается', () => {
  assert.equal(shared.estimateSpeechDurationMs({ kind: 'dialogue', text: '   ' }), 0);
});

test('раскадровка: суммарная оценка складывает строки сцены', () => {
  const lines = [
    { kind: 'dialogue', text: 'Привет!' },
    { kind: 'action', text: 'Гера машет рукой.' },
    { kind: 'dialogue', text: 'Поехали!' },
  ];

  const total = shared.estimateDialogueDurationMs(lines);
  const expected =
    shared.estimateSpeechDurationMs(lines[0]) + shared.estimateSpeechDurationMs(lines[2]);

  assert.equal(total, expected);
});

test('раскадровка: кадры раскладываются по времени эпизода', () => {
  const timing = shared.computeStoryboardTiming([
    { durationMs: 2000 },
    { durationMs: 3000 },
    { durationMs: 1500 },
  ]);

  assert.deepEqual(timing, [
    { startMs: 0, durationMs: 2000 },
    { startMs: 2000, durationMs: 3000 },
    { startMs: 5000, durationMs: 1500 },
  ]);
});

test('раскадровка: сумма длительностей кадров равна их хронометражу', () => {
  const shots = [{ durationMs: 2000 }, { durationMs: 3000 }, { durationMs: 1500 }];

  assert.equal(shared.sumShotDurationMs(shots), 6500);
  assert.equal(
    shared.sumShotDurationMs(shots),
    shared.computeStoryboardTiming(shots).at(-1).startMs +
      shared.computeStoryboardTiming(shots).at(-1).durationMs,
  );
});

test('раскадровка: перебор хронометража измеряется только превышением', () => {
  assert.equal(shared.computeShotOverflowMs(5000, 3000), 0);
  assert.equal(shared.computeShotOverflowMs(5000, 7000), 2000);
  assert.equal(shared.computeShotOverflowMs(5000, 5000), 0);
});

test('раскадровка: пустой эпизод не даёт кадров и нулевого хронометража', () => {
  assert.deepEqual(shared.computeStoryboardTiming([]), []);
  assert.equal(shared.sumShotDurationMs([]), 0);
});

/** Текст реплики для проверки формулы. */
function longText() {
  return 'Привет, Мирон! Сегодня мы соберёмся в комнате и посчитаем звёзды до самого утра.';
}

/** Длина текста реплики. */
function longTextLength() {
  return longText().trim().length;
}
