#!/usr/bin/env node
/**
 * Очистка артефактов сборки.
 *
 * Удаляются только результаты сборки (`dist`, `.tsbuildinfo`). Каталог
 * `node_modules` и lockfile сохраняются: переустановка зависимостей — отдельная
 * операция (`npm ci`).
 */
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

const WORKSPACE_ROOTS = ['packages', 'apps', 'workers'];

async function collectTargets() {
  const targets = [];

  for (const workspaceRoot of WORKSPACE_ROOTS) {
    const directory = join(root, workspaceRoot);
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      targets.push(join(directory, entry.name, 'dist'));
      targets.push(join(directory, entry.name, 'tsconfig.tsbuildinfo'));
    }
  }

  return targets;
}

async function main() {
  const targets = await collectTargets();
  let removed = 0;

  for (const target of targets) {
    await rm(target, { recursive: true, force: true });
    removed += 1;
  }

  process.stdout.write(`очищено целей: ${removed}\n`);
}

await main();
