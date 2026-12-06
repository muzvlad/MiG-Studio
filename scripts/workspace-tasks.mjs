#!/usr/bin/env node
/**
 * Оркестратор workspace-задач.
 *
 * npm выполняет `npm run --workspaces` в порядке, который не гарантирует
 * топологию зависимостей. Здесь порядок зафиксирован явно: пакеты собираются
 * раньше приложений и worker'ов, потому что backend и frontend используют
 * `.d.ts` из `dist` соседних пакетов.
 */
import { spawn } from 'node:child_process';

/** Порядок соответствует зависимостям из ADR-002 и плану §7.3. */
const WORKSPACES = [
  '@mig-studio/shared',
  '@mig-studio/contracts',
  '@mig-studio/database',
  '@mig-studio/media-core',
  '@mig-studio/integrations',
  '@mig-studio/backend',
  '@mig-studio/media-worker',
  '@mig-studio/python-worker',
  '@mig-studio/frontend',
];

function resolveNpmInvocation() {
  const npmExecPath = process.env['npm_execpath'];
  if (npmExecPath !== undefined && npmExecPath !== '') {
    return { command: process.execPath, args: [npmExecPath], shell: false };
  }
  return { command: process.platform === 'win32' ? 'npm.cmd' : 'npm', args: [], shell: true };
}

function runNpm(args) {
  const { command, args: prefix, shell } = resolveNpmInvocation();
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...prefix, ...args], { stdio: 'inherit', shell });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`команда завершилась с кодом ${code ?? 'null'}: npm ${args.join(' ')}`));
    });
  });
}

async function main() {
  const task = process.argv[2];
  if (task === undefined || task === '') {
    process.stderr.write('usage: node scripts/workspace-tasks.mjs <task>\n');
    process.exitCode = 1;
    return;
  }

  const startedAt = Date.now();
  for (const workspace of WORKSPACES) {
    process.stdout.write(`\n[${task}] ${workspace}\n`);
    await runNpm(['run', task, '--workspace', workspace]);
  }

  process.stdout.write(`\n[${task}] завершено для ${WORKSPACES.length} workspace за ${Date.now() - startedAt} мс\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
