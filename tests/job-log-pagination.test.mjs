/**
 * Журнал задачи читается постранично.
 *
 * Журнал растёт построчно, а страница задачи опрашивает его постоянно. Чтение
 * всего журнала при каждом опросе съедает диск и раздувает ответ: предел
 * должен применяться в SQL, а страница — получать последние записи и курсор
 * истории.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  captureSql,
  createHarness,
  createProject,
  inject,
  insertJobFixture,
} from './lib/backend-harness.mjs';

const LOG_COUNT = 50;
const JOB_ID = '11111111-1111-4111-8111-111111111111';
const SHORT_JOB_ID = '22222222-2222-4222-8222-222222222222';

/** Создаёт harness с задачей и заполненным журналом. */
async function harnessWithLogs(t) {
  const harness = await createHarness();
  t.after(() => harness.cleanup());

  const project = await createProject(harness, { name: 'Проект журнала' });
  insertJobFixture(harness, {
    id: JOB_ID,
    projectId: project.id,
    status: 'completed',
    logs: Array.from({ length: LOG_COUNT }, (_unused, index) => ({
      message: `запись ${index + 1}`,
    })),
  });

  return { harness, project };
}

test('TC-22-05: журнал отдаёт последние записи и признак оставшейся истории', async (t) => {
  const { harness } = await harnessWithLogs(t);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${JOB_ID}/logs?limit=10`,
  });

  assert.equal(response.statusCode, 200, response.body);
  const page = response.json();
  assert.equal(page.items.length, 10, 'ответ ограничен запрошенным пределом');
  assert.equal(page.hasMore, true, 'в журнале осталась история');
  assert.equal(page.items[0].message, `запись ${LOG_COUNT - 9}`, 'отданы последние записи');
  assert.equal(page.items[9].message, `запись ${LOG_COUNT}`, 'последняя запись в конце страницы');
  assert.equal(
    page.nextBefore,
    page.items[0].id,
    'курсор указывает на самую старую запись страницы',
  );
});

test('TC-22-05: предел журнала применяется в SQL, а не в JavaScript', async (t) => {
  const { harness } = await harnessWithLogs(t);

  const capture = captureSql(harness);
  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${JOB_ID}/logs?limit=10`,
  });
  capture.stop();

  assert.equal(response.statusCode, 200, response.body);

  const logStatements = capture.statements.filter((statement) =>
    /from\s+["`]?job_logs["`]?/iu.test(statement),
  );
  assert.ok(logStatements.length >= 1, 'журнал прочитан запросом к таблице job_logs');
  assert.ok(
    logStatements.every((statement) => /limit/iu.test(statement)),
    `предел должен быть в SQL, а не в JavaScript: ${logStatements.join(' | ')}`,
  );
});

test('TC-22-05: курсор before отдаёт историю старше указанной записи', async (t) => {
  const { harness } = await harnessWithLogs(t);

  const first = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${JOB_ID}/logs?limit=10`,
  });
  assert.equal(first.statusCode, 200, first.body);
  const cursor = first.json().nextBefore;
  assert.ok(Number.isInteger(cursor), 'курсор журнала — целое число');

  const older = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${JOB_ID}/logs?limit=10&before=${cursor}`,
  });

  assert.equal(older.statusCode, 200, older.body);
  const page = older.json();
  assert.equal(page.items.length, 10, 'история отдаётся той же страницей');
  assert.equal(page.items[0].message, `запись ${LOG_COUNT - 19}`, 'страница старше курсора');
  assert.ok(
    page.items.every((entry) => entry.id < cursor),
    'записи страницы строго старше курсора',
  );
});

test('TC-22-05: короткий журнал не сообщает об оставшейся истории', async (t) => {
  const harness = await createHarness();
  t.after(() => harness.cleanup());

  const project = await createProject(harness, { name: 'Проект короткого журнала' });
  insertJobFixture(harness, {
    id: SHORT_JOB_ID,
    projectId: project.id,
    status: 'completed',
    logs: [{ message: 'единственная запись' }],
  });

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${SHORT_JOB_ID}/logs`,
  });

  assert.equal(response.statusCode, 200, response.body);
  const page = response.json();
  assert.equal(page.items.length, 1);
  assert.equal(page.hasMore, false, 'истории за пределами страницы нет');
  assert.equal(page.nextBefore, page.items[0].id, 'курсор совпадает с единственной записью');
});

test('TC-22-05: некорректный предел журнала отклоняется доменным отказом', async (t) => {
  const { harness } = await harnessWithLogs(t);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${JOB_ID}/logs?limit=0`,
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(response.json().error.code, 'DOMAIN_VALIDATION_FAILED');
});
