/**
 * Тесты плана сборки сцены worker'а.
 *
 * Проверяется защита аудиодорожки от пиков выше уровня AAC: ограничитель
 * должен стоять после смешивания реплик, а итоговый поток — ссылаться на него.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildFfmpegPlan } from '../dist/render-scene.js';

test('план сцены ограничивает пики смешанной аудиодорожки', () => {
  const snapshot = {
    width: 1920,
    height: 1080,
    fps: 24,
    durationMs: 18_000,
    dialogue: [
      {
        id: 'line-1',
        characterId: 'character-1',
        sourcePath: 'C:\\storage\\voice.wav',
        startMs: 1000,
        durationMs: 1200,
      },
    ],
  };

  const plan = buildFfmpegPlan(snapshot, 'C:\\storage\\scene.mp4');
  const filterGraph = plan.args[plan.args.indexOf('-filter_complex') + 1];
  const mappedAudio = plan.args[plan.args.indexOf('-map', plan.args.indexOf('-map') + 1) + 1];

  assert.match(filterGraph, /amix=.*\[aout\]/, 'реплики смешиваются до ограничителя');
  assert.match(filterGraph, /\[aout\]alimiter=limit=0\.75/, 'после смешивания стоит ограничитель');
  assert.match(filterGraph, /level=false/, 'автоматическое усиление ограничителя отключено');
  assert.equal(mappedAudio, '[alimited]', 'на выход FFmpeg передаётся ограниченный звук');
});
