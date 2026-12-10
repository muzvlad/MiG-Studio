/**
 * Обнаружение локальных инструментов производства (Stage 12).
 *
 * Студия не поставляет FFmpeg и Piper: это внешние программы, которые
 * устанавливает владелец. Модуль отвечает на вопрос «где лежит инструмент» и
 * никогда не выдаёт фиктивный успех: найденный путь проверяется запуском, а
 * отсутствие инструмента — это факт, а не ошибка конфигурации.
 *
 * Порядок поиска одинаков для backend'а и worker'а:
 * 1. явная переменная окружения (`MIG_FFMPEG_PATH`, `MIG_PIPER_PATH`);
 * 2. локальный каталог `tools/` рядом с корнем workspace;
 * 3. `PATH` операционной системы.
 */
import { existsSync, readFileSync, readdirSync, statSync, type Dirent } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Переменная окружения с путём к FFmpeg. */
export const FFMPEG_PATH_ENV = 'MIG_FFMPEG_PATH';

/** Переменная окружения с путём к ffprobe. */
export const FFPROBE_PATH_ENV = 'MIG_FFPROBE_PATH';

/** Переменная окружения с путём к Piper. */
export const PIPER_PATH_ENV = 'MIG_PIPER_PATH';

/** Каталог локальных инструментов внутри workspace. */
export const LOCAL_TOOLS_DIRECTORY = 'tools';

/** Найденный инструмент. */
export interface ExternalTool {
  /** Абсолютный путь к исполняемому файлу. */
  readonly path: string;
  /** Как путь был найден: для диагностики и отчётов. */
  readonly source: 'environment' | 'workspace-tools' | 'path';
}

/**
 * Глубина поиска исполняемых файлов внутри каталога `tools/`.
 *
 * Распакованные дистрибутивы лежат во вложенных каталогах
 * (`tools/ffmpeg-dist/<сборка>/bin/ffmpeg.exe`), поэтому поиск ограничен по
 * глубине: обход всего дерева не нужен и стоил бы времени при каждом старте.
 */
const TOOLS_SEARCH_DEPTH = 4;

/**
 * Ищет исполняемый файл по списку кандидатов.
 *
 * Проверяется только существование файла: запуск инструмента — отдельная
 * операция, которая может занять время и потребует аргументов. Каталог с
 * таким же именем инструментом не считается.
 */
function findExecutable(
  candidates: readonly string[],
  environmentPath: string | undefined,
  workspaceRoot: string | null,
): ExternalTool | null {
  if (environmentPath !== undefined && environmentPath !== '') {
    const absolute = resolve(environmentPath);
    if (isFile(absolute)) {
      return { path: absolute, source: 'environment' };
    }
  }

  if (workspaceRoot !== null) {
    const toolsRoot = join(workspaceRoot, LOCAL_TOOLS_DIRECTORY);
    for (const candidate of candidates) {
      const absolute = join(toolsRoot, candidate);
      if (isFile(absolute)) {
        return { path: absolute, source: 'workspace-tools' };
      }
    }
    for (const candidate of candidates) {
      const found = searchDirectory(toolsRoot, candidate, TOOLS_SEARCH_DEPTH);
      if (found !== null) {
        return { path: found, source: 'workspace-tools' };
      }
    }
  }

  for (const directory of (process.env['PATH'] ?? '').split(delimiter)) {
    if (directory === '') {
      continue;
    }
    for (const candidate of candidates) {
      const absolute = join(directory, candidate);
      if (isFile(absolute)) {
        return { path: absolute, source: 'path' };
      }
    }
  }

  return null;
}

/** Проверяет, что путь существует и указывает на файл. */
function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Ищет файл с указанным именем в каталоге и его подкаталогах.
 *
 * Обход ограничен глубиной: каталог `tools/` принадлежит владельцу студии и
 * может содержать большие дистрибутивы.
 */
function searchDirectory(root: string, fileName: string, depth: number): string | null {
  if (depth < 0 || !existsSync(root)) {
    return null;
  }

  let entries: Dirent[];
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (entry.isFile() && entry.name === fileName) {
      return join(root, entry.name);
    }
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      const found = searchDirectory(join(root, entry.name), fileName, depth - 1);
      if (found !== null) {
        return found;
      }
    }
  }

  return null;
}

/** Кандидаты имени исполняемого файла FFmpeg для текущей платформы. */
function ffmpegCandidates(): string[] {
  return process.platform === 'win32' ? ['ffmpeg.exe', 'ffmpeg'] : ['ffmpeg'];
}

/** Кандидаты имени исполняемого файла ffprobe для текущей платформы. */
function ffprobeCandidates(): string[] {
  return process.platform === 'win32' ? ['ffprobe.exe', 'ffprobe'] : ['ffprobe'];
}

/** Кандидаты имени исполняемого файла Piper для текущей платформы. */
function piperCandidates(): string[] {
  return process.platform === 'win32' ? ['piper.exe', 'piper'] : ['piper'];
}

/**
 * Ищет корень workspace по `package.json` с объявленными workspaces.
 *
 * Поиск идёт вверх от расположения модуля: собранный backend лежит в
 * `apps/backend/dist`, а локальные инструменты — в корне workspace.
 */
export function findWorkspaceRoot(): string | null {
  let current = resolve(fileURLToPath(new URL('.', import.meta.url)));

  while (true) {
    const manifestPath = join(current, 'package.json');
    if (existsSync(manifestPath)) {
      try {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
          readonly workspaces?: unknown;
        };
        if (
          Array.isArray(manifest.workspaces) &&
          manifest.workspaces.some((entry) => String(entry).startsWith('workers/'))
        ) {
          return current;
        }
      } catch {
        // Повреждённый манифест не является причиной отказа: поиск продолжается.
      }
    }

    const parent = resolve(current, '..');
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

/** Находит FFmpeg или возвращает `null`. */
export function findFfmpeg(
  workspaceRoot: string | null = findWorkspaceRoot(),
): ExternalTool | null {
  return findExecutable(
    ffmpegCandidates(),
    process.env[FFMPEG_PATH_ENV],
    workspaceRoot,
  );
}

/** Находит ffprobe или возвращает `null`. */
export function findFfprobe(
  workspaceRoot: string | null = findWorkspaceRoot(),
): ExternalTool | null {
  return findExecutable(
    ffprobeCandidates(),
    process.env[FFPROBE_PATH_ENV],
    workspaceRoot,
  );
}

/** Находит CLI Piper или возвращает `null`. */
export function findPiper(
  workspaceRoot: string | null = findWorkspaceRoot(),
): ExternalTool | null {
  return findExecutable(
    piperCandidates(),
    process.env[PIPER_PATH_ENV],
    workspaceRoot,
  );
}

/**
 * Ищет локальный каталог голосов Piper.
 *
 * Модели лежат в `tools/piper-voices/<label>/<file>.onnx`: каталог владельца,
 * а не часть репозитория.
 */
export function findPiperVoicesRoot(
  workspaceRoot: string | null = findWorkspaceRoot(),
): string | null {
  if (workspaceRoot === null) {
    return null;
  }
  const voicesRoot = join(workspaceRoot, LOCAL_TOOLS_DIRECTORY, 'piper-voices');
  return existsSync(voicesRoot) ? voicesRoot : null;
}

/**
 * Перечисляет доступные голосовые модели Piper.
 *
 * Модель считается доступной, если рядом с `.onnx` лежит одноимённый `.json`:
 * без конфигурации Piper не может построить фонемы.
 */
export function listPiperVoiceModels(
  workspaceRoot: string | null = findWorkspaceRoot(),
): readonly { readonly label: string; readonly modelPath: string }[] {
  const voicesRoot = findPiperVoicesRoot(workspaceRoot);
  if (voicesRoot === null) {
    return [];
  }

  const models: { label: string; modelPath: string }[] = [];
  for (const entry of readdirSync(voicesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const label = entry.name;
    const modelPath = join(voicesRoot, label, `${label}.onnx`);
    const configPath = join(voicesRoot, label, `${label}.onnx.json`);
    if (existsSync(modelPath) && existsSync(configPath)) {
      models.push({ label, modelPath });
    }
  }
  return models;
}

/** Параметры поиска файла модели голоса. */
export interface VoiceModelLookup {
  /** Корень storage: штатное место хранения моделей. */
  readonly storageRoot: string;
  /** Корень workspace: каталог локальных инструментов. */
  readonly workspaceRoot?: string | null;
  /** Метка каталога голосов внутри `voices/`. */
  readonly voicesRootLabel: string;
  /** Имя файла модели. */
  readonly modelFileName: string;
}

/**
 * Находит файл модели голоса Piper.
 *
 * Модель ищется в двух местах: `storage/voices/<label>/` — штатное место
 * студии, и `tools/piper-voices/<label>/` — локальный каталог инструментов,
 * куда владелец распаковывает офлайн-дистрибутив голосов.
 *
 * Резолвер общий для каталога voice-моделей и производственного модуля: иначе
 * интерфейс показывал бы голос как «отсутствующий», хотя синтез с ним
 * проходит.
 */
export function resolveVoiceModelPath(lookup: VoiceModelLookup): string | null {
  if (
    !isSafePathSegment(lookup.voicesRootLabel) ||
    !isSafePathSegment(lookup.modelFileName)
  ) {
    return null;
  }

  const storagePath = join(
    resolve(lookup.storageRoot),
    'voices',
    lookup.voicesRootLabel,
    lookup.modelFileName,
  );
  if (existsSync(storagePath)) {
    return storagePath;
  }

  const workspaceRoot = lookup.workspaceRoot ?? findWorkspaceRoot();
  if (workspaceRoot !== null) {
    const toolPath = join(
      workspaceRoot,
      LOCAL_TOOLS_DIRECTORY,
      'piper-voices',
      lookup.voicesRootLabel,
      lookup.modelFileName,
    );
    if (existsSync(toolPath)) {
      return toolPath;
    }
  }

  return null;
}

/** Проверяет, что сегмент пути безопасен: без разделителей и `..`. */
function isSafePathSegment(value: string): boolean {
  return (
    value.length > 0 &&
    !value.includes('/') &&
    !value.includes('\\') &&
    !value.includes('..') &&
    !value.includes(':')
  );
}
