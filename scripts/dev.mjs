#!/usr/bin/env node
/**
 * Development-процессы студии: backend и frontend одновременно.
 *
 * Архитектура §10.7: корневая команда `npm run dev` поднимает оба процесса.
 * Скрипт не добавляет зависимостей: дочерние процессы запускаются через
 * npm-клиент текущего окружения.
 */
import { spawn } from 'node:child_process';

const PROCESSES = [
  { name: 'backend', workspace: '@mig-studio/backend' },
  { name: 'frontend', workspace: '@mig-studio/frontend' },
];

function resolveNpmInvocation() {
  const npmExecPath = process.env['npm_execpath'];
  if (npmExecPath !== undefined && npmExecPath !== '') {
    return { command: process.execPath, args: [npmExecPath], shell: false };
  }
  return { command: process.platform === 'win32' ? 'npm.cmd' : 'npm', args: [], shell: true };
}

const children = [];
let shuttingDown = false;

function stopAll(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill(signal);
    }
  }
}

process.on('SIGINT', () => {
  stopAll('SIGINT');
});
process.on('SIGTERM', () => {
  stopAll('SIGTERM');
});

const { command, args: prefix, shell } = resolveNpmInvocation();

for (const item of PROCESSES) {
  const child = spawn(command, [...prefix, 'run', 'dev', '--workspace', item.workspace], {
    stdio: 'inherit',
    shell,
  });

  child.on('exit', (code, signal) => {
    process.stdout.write(`[dev] ${item.name} завершён (code=${code ?? 'null'}, signal=${signal ?? 'null'})\n`);
    if (!shuttingDown) {
      stopAll('SIGTERM');
      process.exitCode = code ?? 0;
    }
  });

  children.push(child);
}
