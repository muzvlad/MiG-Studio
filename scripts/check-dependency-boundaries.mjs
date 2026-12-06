#!/usr/bin/env node
/**
 * CLI-обёртка над проверкой границ зависимостей.
 *
 * Печатает результат каждой проверки и завершает процесс с кодом `1`, если
 * хотя бы одна проверка не прошла.
 */
import { runDependencyBoundaryChecks } from './lib/dependency-boundaries.mjs';

const results = await runDependencyBoundaryChecks();
let failed = 0;

for (const result of results) {
  if (!result.ok) {
    failed += 1;
  }
  process.stdout.write(`[${result.ok ? 'PASS' : 'FAIL'}] ${result.id} ${result.title} :: ${result.detail}\n`);
}

process.stdout.write(`\nпроверок: ${results.length}, провалено: ${failed}\n`);
process.exitCode = failed === 0 ? 0 : 1;
