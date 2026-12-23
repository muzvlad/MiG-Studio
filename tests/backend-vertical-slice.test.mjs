/**
 * Тесты вертикального среза этапа 6.
 *
 * Сценарий повторяет путь, который проходит пользователь интерфейса:
 * проект → эпизод → сцена (создание и правка) → постановка фоновой задачи →
 * выполнение встроенным worker'ом → публикация результата → чтение результата
 * через API (`docs/IMPLEMENTATION_PLAN.md` §8.2).
 *
 * Тест работает с собранным backend и настоящим встроенным worker'ом: mock'ов
 * нет, проверяется фактический файл на диске и его SHA-256.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  inject,
  MUTATION_HEADERS,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { FAST_JOB_TIMEOUTS } from './lib/worker-fixtures.mjs';

/**
 * Таймауты Job Manager для настоящего встроенного worker'а.
 *
 * Worker запускается отдельным процессом: под нагрузкой полного прогона
 * подъём Node и handshake занимают больше 800 мс, и короткое окно ожидания
 * heartbeat превращало первую попытку в `WORKER_LOST`. Остальные тесты с
 * реальным worker'ом используют такие же окна.
 */
const REAL_WORKER_JOB_TIMEOUTS = {
  ...FAST_JOB_TIMEOUTS,
  workerTimeoutMs: 60_000,
};

/** Создаёт harness с настоящим встроенным worker'ом и запускает Job Manager. */
async function harnessFor(t) {
  const harness = await createHarness({ jobTimeouts: REAL_WORKER_JOB_TIMEOUTS });
  t.after(async () => {
    await harness.cleanup();
  });
  await harness.startManager();
  return harness;
}

/** Выполняет изменяющий запрос и проверяет код ответа. */
async function mutate(harness, method, url, payload, expectedStatus = 200) {
  const response = await inject(harness, {
    method,
    url,
    headers: MUTATION_HEADERS,
    ...(payload === undefined ? {} : { payload }),
  });
  assert.equal(response.statusCode, expectedStatus, response.body);
  return response.json();
}

/** Выполняет запрос чтения и проверяет код ответа. */
async function read(harness, url) {
  const response = await inject(harness, { method: 'GET', url });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

test('вертикальный срез: проект → эпизод → сцена → задача → опубликованный результат', async (t) => {
  const harness = await harnessFor(t);

  // Проект.
  const project = await mutate(
    harness,
    'POST',
    '/api/v1/projects',
    { name: 'Короли луны', description: 'Вертикальный срез' },
    201,
  );
  assert.equal(project.name, 'Короли луны');
  assert.equal(project.status, 'active');

  const projects = await read(harness, '/api/v1/projects');
  assert.equal(projects.length, 1);
  assert.equal(projects[0].id, project.id);

  // Эпизод.
  const episode = await mutate(
    harness,
    'POST',
    `/api/v1/projects/${project.id}/episodes`,
    { episodeNumber: 1, title: 'Первый луч', targetDurationSeconds: 90 },
    201,
  );
  assert.equal(episode.episodeNumber, 1);
  assert.equal(episode.projectId, project.id);

  const episodes = await read(harness, `/api/v1/projects/${project.id}/episodes`);
  assert.equal(episodes.length, 1);
  assert.equal(episodes[0].id, episode.id);

  // Сцена: создание и редактирование.
  const scene = await mutate(
    harness,
    'POST',
    `/api/v1/episodes/${episode.id}/scenes`,
    { title: 'Рассвет над крышами', durationSeconds: 12 },
    201,
  );
  assert.equal(scene.title, 'Рассвет над крышами');
  assert.equal(scene.readinessStatus, 'draft');

  const updatedScene = await mutate(harness, 'PATCH', `/api/v1/scenes/${scene.id}`, {
    scriptText: 'Луна поднимается над городом.',
    readinessStatus: 'ready_for_render',
  });
  assert.equal(updatedScene.scriptText, 'Луна поднимается над городом.');
  assert.equal(updatedScene.readinessStatus, 'ready_for_render');

  const scenes = await read(harness, `/api/v1/episodes/${episode.id}/scenes`);
  assert.equal(scenes.length, 1);
  assert.equal(scenes[0].id, scene.id);

  // Задача: постановка в очередь.
  const job = await mutate(
    harness,
    'POST',
    '/api/v1/jobs',
    {
      type: 'diagnostic.publish',
      projectId: project.id,
      episodeId: episode.id,
      sceneId: scene.id,
      payload: { label: 'Проверка публикации сцены', subjectId: scene.id },
      idempotencyKey: `scene-${scene.id}-publish`,
      maxAttempts: 2,
    },
    201,
  );
  assert.equal(job.type, 'diagnostic.publish');
  assert.equal(job.status, 'queued');
  assert.equal(job.projectId, project.id);
  assert.equal(job.sceneId, scene.id);

  // Выполнение и публикация.
  const completed = await waitForJobStatus(harness, job.id, 'completed');
  assert.equal(completed.workerId, 'media-worker');
  assert.equal(completed.attempts, 1);
  assert.equal(completed.progress, 100);
  assert.equal(completed.errorCode, null);

  const files = completed.output.files;
  assert.equal(files.length, 2);

  const report = files.find((file) => file.path.endsWith('infrastructure-report.json'));
  assert.ok(report !== undefined, 'отчёт о проверке инфраструктуры не опубликован');
  assert.equal(report.path, `renders/${job.id}/infrastructure-report.json`);

  // Финальный путь вычислен backend'ом, файл существует и совпадает по checksum.
  const reportPath = join(harness.temporary.storageRoot, ...report.path.split('/'));
  assert.ok(existsSync(reportPath), 'файл результата не найден на диске');

  const content = readFileSync(reportPath, 'utf8');
  assert.equal(createHash('sha256').update(content, 'utf8').digest('hex'), report.sha256);
  assert.equal(Buffer.byteLength(content, 'utf8'), report.size);

  const parsed = JSON.parse(content);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.jobId, job.id);
  assert.equal(parsed.label, 'Проверка публикации сцены');
  assert.equal(parsed.subjectId, scene.id);
  assert.equal(typeof parsed.payloadChecksum, 'string');
  assert.equal(parsed.payloadChecksum.length, 64);
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0].path, 'publish-payload.json');
  assert.equal(parsed.files[0].sha256.length, 64);

  // Отчёт доступен через API опубликованных результатов.
  const resultResponse = await inject(harness, {
    method: 'GET',
    url: `/renders/${job.id}/infrastructure-report.json`,
  });
  assert.equal(resultResponse.statusCode, 200, resultResponse.body);
  assert.equal(resultResponse.json().jobId, job.id);

  // Журнал и попытки задачи доступны через API.
  const logs = await read(harness, `/api/v1/jobs/${job.id}/logs`);
  assert.ok(logs.items.length > 0);

  const attempts = await read(harness, `/api/v1/jobs/${job.id}/attempts`);
  assert.equal(attempts.items.length, 1);
  assert.equal(attempts.items[0].status, 'succeeded');
  assert.equal(attempts.items[0].attemptNumber, 1);
});

test('повторная постановка с тем же ключом идемпотентности не создаёт вторую задачу', async (t) => {
  const harness = await harnessFor(t);

  const project = await mutate(harness, 'POST', '/api/v1/projects', { name: 'Идемпотентность' }, 201);
  const episode = await mutate(
    harness,
    'POST',
    `/api/v1/projects/${project.id}/episodes`,
    { episodeNumber: 1, title: 'Эпизод' },
    201,
  );
  const scene = await mutate(
    harness,
    'POST',
    `/api/v1/episodes/${episode.id}/scenes`,
    { title: 'Сцена' },
    201,
  );

  const body = {
    type: 'diagnostic.publish',
    projectId: project.id,
    episodeId: episode.id,
    sceneId: scene.id,
    payload: { label: 'Проверка' },
    idempotencyKey: `scene-${scene.id}-publish`,
  };

  const first = await mutate(harness, 'POST', '/api/v1/jobs', body, 201);
  const second = await mutate(harness, 'POST', '/api/v1/jobs', body, 200);
  assert.equal(second.id, first.id);

  const jobs = await read(harness, '/api/v1/jobs');
  assert.equal(jobs.items.length, 1);
});

test('полезная нагрузка задачи проверяется схемой типа', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: { type: 'diagnostic.publish', payload: { unexpected: true } },
  });
  assert.equal(response.statusCode, 422, response.body);

  const error = response.json().error;
  assert.equal(error.code, 'DOMAIN_VALIDATION_FAILED');
  assert.equal(typeof error.requestId, 'string');
});
