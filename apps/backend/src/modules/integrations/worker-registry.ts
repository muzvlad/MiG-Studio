/**
 * Минимальный registry worker-процессов.
 *
 * Registry — allowlist исполняемых процессов: backend запускает только
 * зарегистрированный worker и только через `spawn` с `shell: false` и массивом
 * аргументов (`docs/ARCHITECTURE.md` §10.5, ADR-034). Пользовательские данные
 * в строку команды не попадают: строка команды не формируется вовсе.
 *
 * Модуль не знает про задачи и не знает про SQLite: он отвечает на вопрос
 * «каким процессом выполнять этот тип задачи».
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DomainError } from '../domain-error.js';

/** Спецификация запуска процесса worker'а. */
export interface WorkerLaunchSpec {
  /** Исполняемый файл: путь к программе, а не shell-команда. */
  readonly command: string;
  /** Аргументы запуска; пользовательские данные сюда не попадают. */
  readonly args: readonly string[];
}

/** Описание worker-процесса. */
export interface WorkerDescriptor {
  /** Идентификатор worker'а: попадает в `jobs.worker_id` и в журнал. */
  readonly key: string;
  /** Типы задач, которые выполняет worker. */
  readonly jobTypes: readonly string[];
  /**
   * Спецификация запуска.
   *
   * Вычисляется при запуске, а не при регистрации: отсутствие собранного
   * worker'а не должно превращаться в невозможность открыть студию.
   */
  readonly launch: () => WorkerLaunchSpec;
  /** Возможности worker'а: объявляются в handshake. */
  readonly capabilities: readonly string[];
  /** Дополнительные переменные окружения процесса. */
  readonly env?: Readonly<Record<string, string>>;
}

/** Registry worker-процессов. */
export interface WorkerRegistry {
  /** Регистрирует worker'а; повторная регистрация ключа заменяет описание. */
  register(descriptor: WorkerDescriptor): void;
  /** Возвращает worker'а для типа задачи или `null`. */
  resolve(jobType: string): WorkerDescriptor | null;
  /** Возвращает зарегистрированных worker'ов. */
  list(): WorkerDescriptor[];
}

/** Ключ встроенного worker'а. */
export const MEDIA_WORKER_KEY = 'media-worker';

/** Переменная окружения с путём к worker'у. */
export const MEDIA_WORKER_PATH_ENV = 'MIG_MEDIA_WORKER_PATH';

/**
 * Создаёт registry worker-процессов.
 *
 * Registry пустой: зарегистрированные worker'ы добавляются в composition root.
 * Так тесты могут подменить исполнителя (например, worker'ом, который не
 * отправляет heartbeat), не меняя production-код.
 */
export function createWorkerRegistry(): WorkerRegistry {
  const descriptors = new Map<string, WorkerDescriptor>();

  return {
    register(descriptor: WorkerDescriptor): void {
      descriptors.set(descriptor.key, descriptor);
    },

    resolve(jobType: string): WorkerDescriptor | null {
      for (const descriptor of descriptors.values()) {
        if (descriptor.jobTypes.includes(jobType)) {
          return descriptor;
        }
      }
      return null;
    },

    list(): WorkerDescriptor[] {
      return [...descriptors.values()];
    },
  };
}

/**
 * Описание встроенного worker'а.
 *
 * Worker запускается тем же Node.js, которым запущен backend: путь к
 * исполняемому файлу не зависит от `PATH` пользователя. Путь к entrypoint'у
 * worker'а определяется по корню workspace, поэтому перенос каталога
 * установки не ломает запуск.
 */
export function createMediaWorkerDescriptor(): WorkerDescriptor {
  return {
    key: MEDIA_WORKER_KEY,
    jobTypes: [
      'diagnostic.demo',
      'diagnostic.publish',
      'render_scene',
      'assemble_episode',
      'generate_image',
      'generate_video',
    ],
    launch: () => ({
      command: process.execPath,
      args: [resolveMediaWorkerEntry()],
    }),
    capabilities: [
      'diagnostic.demo',
      'diagnostic.publish',
      'render_scene',
      'assemble_episode',
      'generate_image',
      'generate_video',
    ],
  };
}

/**
 * Определяет entrypoint встроенного worker'а.
 *
 * `MIG_MEDIA_WORKER_PATH` имеет приоритет: пользователь может указать
 * собранный worker'а в другом месте. Иначе entrypoint ищется в корне
 * workspace по соседнему каталогу `workers/media-worker`.
 *
 * Отсутствие worker'а — доменный отказ с известным кодом: причина попадает в
 * журнал как доменная ошибка, а не как «неизвестная» (ADR-058).
 */
export function resolveMediaWorkerEntry(): string {
  const override = process.env[MEDIA_WORKER_PATH_ENV];
  if (override !== undefined && override !== '' && existsSync(override)) {
    return override;
  }

  const workspaceRoot = findWorkspaceRoot();
  if (workspaceRoot === null) {
    throw new DomainError('RENDER_ADAPTER_UNAVAILABLE', {
      message: 'Не удалось определить корень workspace для запуска worker\'а.',
    });
  }

  const entry = join(workspaceRoot, 'workers', 'media-worker', 'dist', 'index.js');
  if (!existsSync(entry)) {
    throw new DomainError('RENDER_ADAPTER_UNAVAILABLE', {
      message: 'worker не собран: выполните `npm run build --workspace @mig-studio/media-worker`',
    });
  }
  return entry;
}

/**
 * Ищет корень workspace по `package.json` с объявленными workspaces.
 *
 * Поиск идёт вверх от расположения модуля: собранный backend лежит в
 * `apps/backend/dist`, а worker'а искать нужно в `workers/media-worker`.
 */
function findWorkspaceRoot(): string | null {
  let current = dirname(fileURLToPath(import.meta.url));

  while (true) {
    const manifestPath = join(current, 'package.json');
    if (existsSync(manifestPath)) {
      try {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
          readonly workspaces?: unknown;
        };
        const workspaces = manifest.workspaces;
        if (
          Array.isArray(workspaces) &&
          workspaces.some((entry) => String(entry).startsWith('workers/'))
        ) {
          return current;
        }
      } catch {
        // Повреждённый манифест не является причиной отказа: поиск продолжается.
      }
    }

    const parent = dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}
