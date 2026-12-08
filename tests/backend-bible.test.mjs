/**
 * Тесты границы Project Bible (ADR-035).
 *
 * Покрывают TC-07-01…TC-07-07.
 *
 * Граница проверяется Zod-схемой секции: отклонённое тело не изменяет ни одну
 * секцию, а запись в журнал действий не появляется.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
  repoRoot,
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

/** Обновляет секции Bible через API. */
async function updateBible(harness, projectId, body) {
  return inject(harness, {
    method: 'PUT',
    url: `/api/v1/projects/${projectId}/bible`,
    headers: MUTATION_HEADERS,
    payload: body,
  });
}

/** Читает строку Bible проекта. */
function bibleRow(harness, projectId) {
  return selectRow(harness, 'SELECT * FROM project_bible WHERE project_id = ?', projectId);
}

test('TC-07-01: Bible не содержит структурированных данных персонажей', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const before = bibleRow(harness, project.id);

  const response = await updateBible(harness, project.id, {
    visualStyle: { characters: [{ name: 'Мирон', age: 12 }] },
  });

  assert.equal(response.statusCode, 422);
  const error = parseError(response);
  assert.equal(error.code, 'DOMAIN_VALIDATION_FAILED');
  assert.ok(Array.isArray(error.details.issues));
  assert.ok(error.details.issues.length > 0);
  assert.ok(
    error.details.issues.some((issue) => issue.path.includes('characters')),
    'в ответе указан отклонённый путь',
  );

  const after = bibleRow(harness, project.id);
  assert.equal(after.visual_style_json, before.visual_style_json);
  assert.equal(after.updated_at, before.updated_at);
});

test('TC-07-02: Bible не содержит технических параметров производства', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const before = bibleRow(harness, project.id);

  const response = await updateBible(harness, project.id, {
    scriptRules: { fps: 30, width: 1920 },
  });

  assert.equal(response.statusCode, 422);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');

  const after = bibleRow(harness, project.id);
  assert.equal(after.script_rules_json, before.script_rules_json);
  assert.equal(after.updated_at, before.updated_at);

  // Технические параметры остаются только в production_settings.
  const settings = selectRow(
    harness,
    'SELECT * FROM production_settings WHERE project_id = ?',
    project.id,
  );
  assert.equal(settings.fps, 24);
  assert.equal(settings.master_width, 1920);
});

test('TC-07-03: Bible не содержит списков canonical versions и ассетов', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const before = bibleRow(harness, project.id);

  const response = await updateBible(harness, project.id, {
    metadata: { canonicalVersions: [{ id: 'v1' }], assets: [{ id: 'a1' }] },
  });

  assert.equal(response.statusCode, 422);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');

  const after = bibleRow(harness, project.id);
  assert.equal(after.metadata_json, before.metadata_json);
  assert.equal(after.updated_at, before.updated_at);
});

test('TC-07-04: Bible может содержать правила работы с персонажами', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await updateBible(harness, project.id, {
    visualStyle: {
      characterRenderingRules: { eyeStyle: 'упрощённый', lineWeight: 'medium' },
    },
  });

  assert.equal(response.statusCode, 200);

  const body = response.json();
  assert.equal(body.visualStyle.characterRenderingRules.eyeStyle, 'упрощённый');

  const row = bibleRow(harness, project.id);
  assert.ok(row.visual_style_json.includes('упрощённый'));

  const audits = selectRow(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'project_bible.updated' AND entity_id = ?",
    project.id,
  );
  assert.ok(audits, 'запись в журнале действий создана');
});

test('TC-07-05: персонажи остаются нормализованными сущностями', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const characterResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Мирон' },
  });
  assert.equal(characterResponse.statusCode, 201);

  const bibleResponse = await inject(harness, {
    url: `/api/v1/projects/${project.id}/bible`,
  });
  assert.equal(bibleResponse.statusCode, 200);

  const bible = bibleResponse.json();
  const serialized = JSON.stringify(bible);
  assert.equal(serialized.includes('Мирон'), false, 'в Bible нет записи о персонаже');
  assert.deepEqual(Object.keys(bible.visualStyle).sort(), [
    'characterRenderingRules',
    'colorPalette',
    'coreStyle',
    'forbiddenVisualSolutions',
    'lightingRules',
    'sceneConstructionRules',
  ]);

  const row = bibleRow(harness, project.id);
  assert.equal(row.visual_style_json.includes('Мирон'), false);
});

test('TC-07-06: формулировка домена согласована между документами', async (t) => {
  const files = [
    join(repoRoot, 'docs', 'ARCHITECTURE.md'),
    join(repoRoot, 'docs', 'DATABASE_SCHEMA.md'),
    join(repoRoot, 'docs', 'TECHNICAL_DECISIONS.md'),
    join(repoRoot, 'docs', 'ROADMAP.md'),
  ];

  for (const file of files) {
    const content = await readFile(file, 'utf8');
    assert.ok(content.includes('ADR-035'), `${file} ссылается на ADR-035`);
    assert.equal(
      /Bible[^\n]*содержит персонажей как структурированные данные/i.test(content),
      false,
      `${file} не утверждает, что Bible содержит персонажей как структурированные данные`,
    );
  }
});

test('TC-07-07: невалидная правка Bible откатывается целиком', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const before = bibleRow(harness, project.id);

  const response = await updateBible(harness, project.id, {
    visualStyle: { characterRenderingRules: { lineWeight: 'thin' } },
    scriptRules: { fps: 30 },
  });

  assert.equal(response.statusCode, 422);
  const error = parseError(response);
  assert.equal(error.code, 'DOMAIN_VALIDATION_FAILED');
  assert.ok(error.details.issues.length > 0, 'перечислены отклонённые поля');

  const after = bibleRow(harness, project.id);
  assert.equal(after.visual_style_json, before.visual_style_json);
  assert.equal(after.script_rules_json, before.script_rules_json);
  assert.equal(after.metadata_json, before.metadata_json);
  assert.equal(after.updated_at, before.updated_at);

  const audits = selectRow(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'project_bible.updated' AND entity_id = ?",
    project.id,
  );
  assert.equal(audits, undefined, 'записи в журнале действий нет');
});
