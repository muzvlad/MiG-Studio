/**
 * Автоматические проверки границ зависимостей workspace.
 *
 * Соответствуют TC-03-01…TC-03-04 (docs/TEST_SPECIFICATION.md) и правилам
 * ADR-002 / ADR-031. Запускаются без внешнего тестового фреймворка:
 * встроенный runner `node --test`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runDependencyBoundaryChecks } from '../scripts/lib/dependency-boundaries.mjs';

const results = await runDependencyBoundaryChecks();
const byId = new Map(results.map((result) => [result.id, result]));

for (const result of results) {
  test(`${result.id}: ${result.title}`, () => {
    assert.equal(result.ok, true, result.detail);
  });
}

test('набор проверок не пуст', () => {
  assert.ok(results.length >= 11, `ожидалось не менее 11 проверок, получено ${results.length}`);
});

test('проверка root workspaces присутствует в наборе', () => {
  assert.ok(byId.has('TC-03-02'));
});
