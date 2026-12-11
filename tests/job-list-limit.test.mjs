/**
 * Предел выборки списка задач применяется в SQL.
 *
 * Таблица `jobs` растёт с каждой задачей студии. Чтение всей таблицы ради
 * нескольких строк — лишняя работа диска: предел должен ограничивать число
 * прочитанных строк, а не число строк в ответе.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { captureSql, createHarness, createProject, inject, insertJobFixture } from './lib/backend-harness.mjs';

const TASK_COUNT = 1000;

/** Создаёт harness с заполненной таблицей задач. */
async function harnessWithJobs(t) {
  const harness = await createHarness();
  t.after(() => harness.cleanup());

  const project = await createProject(harness, { name: 'Проект задач' });

  for (let index = 0; index < TASK_COUNT; index += 1) {
    insertJobFixture(harness, {
      id: `job-${String(index).padStart(4, '0')}`,
      projectId: project.id,
      status: 'queued',
      createdAt: 1_000 + index,
    });
  }

  return { harness, project };
}

test('TC-20-01: список задач отдаёт только запрошенное число строк', async (t) => {
  const { harness } = await harnessWithJobs(t);

  const response = await inject(harness, {
    method: 'GET',
    url: '/api/v1/jobs?limit=10',
  });

  assert.equal(response.statusCode, 200, response.body);
  const items = response.json().items;
  assert.equal(items.length, 10, 'ответ ограничен запрошенным пределом');

  // Сортировка по убыванию времени создания: свежие задачи первыми.
  assert.equal(items[0].id, `job-${String(TASK_COUNT - 1).padStart(4, '0')}`);
});

test('TC-20-01: предел списка задач применяется в SQL, а не в JavaScript', async (t) => {
  const { harness } = await harnessWithJobs(t);

  const capture = captureSql(harness);
  const response = await inject(harness, {
    method: 'GET',
    url: '/api/v1/jobs?limit=10',
  });
  capture.stop();

  assert.equal(response.statusCode, 200, response.body);

  const listStatements = capture.statements.filter((statement) =>
    /from\s+["`]?jobs["`]?/iu.test(statement),
  );
  assert.ok(listStatements.length >= 1, 'список задач прочитан запросом к таблице jobs');
  assert.ok(
    listStatements.every((statement) => /limit/iu.test(statement)),
    `предел должен быть в SQL, а не в JavaScript: ${listStatements.join(' | ')}`,
  );
});

test('TC-20-01: дашборд читает последние задачи ограниченной выборкой', async (t) => {
  const { harness, project } = await harnessWithJobs(t);

  const capture = captureSql(harness);
  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/dashboard?projectId=${project.id}`,
  });
  capture.stop();

  assert.equal(response.statusCode, 200, response.body);

  const listStatements = capture.statements.filter((statement) =>
    /from\s+["`]?jobs["`]?/iu.test(statement),
  );
  assert.ok(listStatements.length >= 1, 'дашборд прочитал задачи запросом к таблице jobs');
  assert.ok(
    listStatements.every((statement) => /limit/iu.test(statement)),
    `дашборд ограничивает выборку в SQL: ${listStatements.join(' | ')}`,
  );
});
