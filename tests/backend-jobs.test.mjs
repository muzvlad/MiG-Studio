/**
 * Тесты домена задач: постановка, snapshot профиля, идемпотентность, отмена.
 *
 * Покрывают TC-04-05…TC-04-08, TC-10-05, а также правила постановки из
 * `docs/ARCHITECTURE.md` §10.1 и §6.8.
 *
 * Тесты выполняются против собранного backend и реальной временной SQLite.
 * Job Manager в этих сценариях не запускается: проверяются правила
 * постановки, а не выполнение.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  countRows,
  inject,
  MUTATION_HEADERS,
  parseError,
  selectRow,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t, options) {
  const harness = await createHarness(options);
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Ставит задачу в очередь. */
async function enqueue(harness, body) {
  return inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: body,
  });
}

/** Возвращает мастер-профиль проекта. */
function masterProfile(harness, projectId) {
  return selectRow(
    harness,
    "SELECT * FROM output_profiles WHERE project_id = ? AND role = 'master' AND status = 'active'",
    projectId,
  );
}

test('TC-04-05: постановка render-задачи фиксирует snapshot профиля', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const profile = masterProfile(harness, project.id);

  const response = await enqueue(harness, { type: 'render_scene', projectId: project.id });
  assert.equal(response.statusCode, 201, response.body);

  const job = response.json();
  assert.equal(job.status, 'queued');
  assert.equal(job.type, 'render_scene');
  assert.equal(job.attempts, 0);
  assert.equal(job.output, null);

  assert.equal(job.input.outputProfileId, profile.id);
  assert.equal(job.input.outputProfileRevision, profile.revision);
  const snapshot = job.input.outputProfileSnapshot;
  assert.equal(snapshot.id, profile.id);
  assert.equal(snapshot.projectId, project.id);
  assert.equal(snapshot.role, 'master');
  assert.equal(snapshot.name, profile.name);
  assert.equal(snapshot.revision, profile.revision);

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  const stored = JSON.parse(row.input_json);
  assert.equal(stored.outputProfileSnapshot.id, profile.id);
  assert.equal(stored.outputProfileRevision, profile.revision);
});

test('TC-04-06: изменение профиля не влияет на существующую задачу', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const profile = masterProfile(harness, project.id);

  const created = await enqueue(harness, { type: 'render_scene', projectId: project.id });
  assert.equal(created.statusCode, 201, created.body);
  const job = created.json();

  const updated = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/projects/${project.id}/output-profiles/${profile.id}`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Master после постановки' },
  });
  assert.equal(updated.statusCode, 200, updated.body);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${job.id}`,
  });
  assert.equal(response.statusCode, 200);

  const reread = response.json();
  assert.equal(reread.input.outputProfileSnapshot.name, profile.name);
  assert.equal(reread.input.outputProfileRevision, profile.revision);

  const stored = JSON.parse(
    selectRow(harness, 'SELECT input_json FROM jobs WHERE id = ?', job.id).input_json,
  );
  assert.equal(stored.outputProfileSnapshot.name, profile.name);
});

test('TC-04-07: изменение профиля не меняет результат завершённой задачи', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const profile = masterProfile(harness, project.id);

  const created = await enqueue(harness, { type: 'render_scene', projectId: project.id });
  const job = created.json();

  harness.temporary.connection.sqlite
    .prepare(
      "UPDATE jobs SET status = 'completed', output_json = ?, finished_at = 2 WHERE id = ?",
    )
    .run(JSON.stringify({ files: [{ path: 'renders/x/result.mp4', sha256: 'a'.repeat(64) }] }), job.id);

  const updated = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/projects/${project.id}/output-profiles/${profile.id}`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Master после завершения' },
  });
  assert.equal(updated.statusCode, 200, updated.body);

  const response = await inject(harness, { method: 'GET', url: `/api/v1/jobs/${job.id}` });
  const reread = response.json();
  assert.equal(reread.status, 'completed');
  assert.equal(reread.output.files[0].path, 'renders/x/result.mp4');
  assert.equal(reread.input.outputProfileSnapshot.name, profile.name);
});

test('TC-04-08: отсутствие активного профиля требуемой роли блокирует постановку', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const profile = masterProfile(harness, project.id);

  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/output-profiles/${profile.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archived.statusCode, 200, archived.body);

  const response = await enqueue(harness, { type: 'render_scene', projectId: project.id });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'OUTPUT_PROFILE_ROLE_MISSING');
  assert.equal(countRows(harness, 'jobs'), 0);
});

test('TC-10-05: постановка задачи для архивного проекта запрещена', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archived.statusCode, 200, archived.body);

  const response = await enqueue(harness, { type: 'render_scene', projectId: project.id });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'PROJECT_ARCHIVED');
  assert.equal(countRows(harness, 'jobs'), 0);
});

test('повторная постановка с тем же ключом идемпотентности не создаёт вторую задачу', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const first = await enqueue(harness, {
    type: 'render_scene',
    projectId: project.id,
    idempotencyKey: 'render-episode-1',
  });
  assert.equal(first.statusCode, 201, first.body);

  const second = await enqueue(harness, {
    type: 'render_scene',
    projectId: project.id,
    idempotencyKey: 'render-episode-1',
  });
  assert.equal(second.statusCode, 200, second.body);
  assert.equal(second.json().id, first.json().id);
  assert.equal(countRows(harness, 'jobs'), 1);
});

test('неизвестный тип задачи отклоняется', async (t) => {
  const harness = await harnessFor(t);

  const response = await enqueue(harness, { type: 'unknown.type' });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');
  assert.equal(countRows(harness, 'jobs'), 0);
});

test('тип задачи без исполнителя отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  // `export_video` в реестре worker'ов отсутствует: исполнителя у типа нет.
  const response = await enqueue(harness, { type: 'export_video', projectId: project.id });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'RENDER_ADAPTER_UNAVAILABLE');
  assert.equal(countRows(harness, 'jobs'), 0);
});

test('отмена задачи в очереди выполняется сразу и пишется в audit', async (t) => {
  const harness = await harnessFor(t);

  const created = await enqueue(harness, { type: 'diagnostic.demo' });
  assert.equal(created.statusCode, 201, created.body);
  const job = created.json();

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/jobs/${job.id}/cancel`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200, response.body);

  const cancelled = response.json();
  assert.equal(cancelled.status, 'cancelled');
  assert.notEqual(cancelled.cancelRequestedAt, null);
  assert.notEqual(cancelled.finishedAt, null);

  const audit = selectRow(
    harness,
    "SELECT * FROM audit_logs WHERE entity_type = 'job' AND entity_id = ? AND action = 'job.cancelled'",
    job.id,
  );
  assert.ok(audit, 'в audit_logs нет записи об отмене задачи');

  const logs = await inject(harness, { method: 'GET', url: `/api/v1/jobs/${job.id}/logs` });
  assert.equal(logs.statusCode, 200);
  assert.ok(logs.json().items.some((entry) => entry.message.includes('отмена')));
});

test('повторная отмена терминальной задачи идемпотентна', async (t) => {
  const harness = await harnessFor(t);

  const created = await enqueue(harness, { type: 'diagnostic.demo' });
  const job = created.json();

  const first = await inject(harness, {
    method: 'POST',
    url: `/api/v1/jobs/${job.id}/cancel`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(first.statusCode, 200, first.body);

  const second = await inject(harness, {
    method: 'POST',
    url: `/api/v1/jobs/${job.id}/cancel`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(second.statusCode, 200, second.body);
  assert.equal(second.json().status, 'cancelled');
  assert.equal(second.json().finishedAt, first.json().finishedAt);
});

test('чтение задачи, попыток и журнала', async (t) => {
  const harness = await harnessFor(t);

  const created = await enqueue(harness, { type: 'diagnostic.demo' });
  const job = created.json();

  const response = await inject(harness, { method: 'GET', url: `/api/v1/jobs/${job.id}` });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().id, job.id);

  const attempts = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${job.id}/attempts`,
  });
  assert.equal(attempts.statusCode, 200);
  assert.deepEqual(attempts.json().items, []);

  const logs = await inject(harness, { method: 'GET', url: `/api/v1/jobs/${job.id}/logs` });
  assert.equal(logs.statusCode, 200);
  assert.ok(logs.json().items.length >= 1);

  const missing = await inject(harness, {
    method: 'GET',
    url: '/api/v1/jobs/00000000-0000-4000-8000-000000000000',
  });
  assert.equal(missing.statusCode, 404);
  assert.equal(parseError(missing).code, 'NOT_FOUND');
});

test('список задач фильтруется по проекту и статусу', async (t) => {
  const harness = await harnessFor(t);
  const first = await createProject(harness, { name: 'Первый' });
  const second = await createProject(harness, { name: 'Второй' });

  await enqueue(harness, { type: 'render_scene', projectId: first.id });
  await enqueue(harness, { type: 'render_scene', projectId: second.id });

  const all = await inject(harness, { method: 'GET', url: '/api/v1/jobs' });
  assert.equal(all.statusCode, 200);
  assert.equal(all.json().items.length, 2);

  const filtered = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs?projectId=${first.id}`,
  });
  assert.equal(filtered.statusCode, 200);
  assert.equal(filtered.json().items.length, 1);
  assert.equal(filtered.json().items[0].projectId, first.id);

  const byStatus = await inject(harness, { method: 'GET', url: '/api/v1/jobs?status=queued' });
  assert.equal(byStatus.statusCode, 200);
  assert.equal(byStatus.json().items.length, 2);

  const invalid = await inject(harness, { method: 'GET', url: '/api/v1/jobs?status=unknown' });
  assert.equal(invalid.statusCode, 422);
  assert.equal(parseError(invalid).code, 'DOMAIN_VALIDATION_FAILED');
});

test('ссылка на чужой проект отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const first = await createProject(harness, { name: 'Первый' });
  const second = await createProject(harness, { name: 'Второй' });

  const episode = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${second.id}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Эпизод второго проекта' },
  });
  assert.equal(episode.statusCode, 201, episode.body);

  const response = await enqueue(harness, {
    type: 'render_scene',
    projectId: first.id,
    episodeId: episode.json().id,
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CROSS_PROJECT_REFERENCE');
  assert.equal(countRows(harness, 'jobs'), 0);
});
