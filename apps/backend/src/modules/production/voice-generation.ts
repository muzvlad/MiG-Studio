/**
 * Генерация локального голоса (Stage 12).
 *
 * Студия не подключает облачные TTS: голос синтезируется локально одним из
 * доступных движков. Доступность проверяется фактически — наличием программы и
 * модели, — а не записью в базе. Если ни один движок не готов, сервис сообщает
 * об этом доменной ошибкой: фиктивный звук не создаётся никогда.
 *
 * Поддерживаемые движки:
 *
 * | Движок | Когда применяется |
 * |---|---|
 * | `piper-python` | Python с пакетом `piper-tts` и локальная модель `.onnx` |
 * | `piper-cli` | отдельная программа `piper` и совместимая с ней модель |
 * | `sapi` | Windows и системный синтезатор речи (`System.Speech`) |
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { findFfprobe, findPiper, findWorkspaceRoot } from '@mig-studio/media-core';

import { DomainError } from '../domain-error.js';

/** Провайдер локального синтеза речи. */
export type TtsProvider = 'piper-python' | 'piper-cli' | 'sapi';

/** Описание доступного движка. */
export interface TtsEngineStatus {
  readonly provider: TtsProvider;
  readonly available: boolean;
  /** Причина недоступности: безопасное машинное описание без путей. */
  readonly reason: string | null;
}

/** Параметры генерации речи. */
export interface VoiceGenerationRequest {
  /** Текст реплики. */
  readonly text: string;
  /** Язык голоса: `ru_RU`, `en_US` и подобные. */
  readonly language: string;
  /** Путь к файлу модели Piper внутри storage; `null` — для системного голоса. */
  readonly modelPath: string | null;
  /** Абсолютный путь файла результата. */
  readonly outputPath: string;
}

/** Результат генерации речи. */
export interface VoiceGenerationResult {
  readonly provider: TtsProvider;
  /** Длительность аудио, миллисекунды. */
  readonly durationMs: number;
}

/** Зависимости сервиса генерации голоса. */
export interface VoiceGenerationOptions {
  /** Корень workspace: используется для поиска локальных инструментов. */
  readonly repoRoot?: string;
}

/** Таймаут одной генерации, миллисекунды. */
const GENERATION_TIMEOUT_MS = 120_000;

/** Таймаут проверки инструмента, миллисекунды. */
const PROBE_TIMEOUT_MS = 15_000;

/**
 * Окружение Python для Piper.
 *
 * Без `PYTHONUTF8` Windows читает stdin в кодировке консоли: русская реплика
 * превращалась бы в набор нечитаемых символов, а синтез — в пустой файл.
 */
const PYTHON_UTF8_ENV: Readonly<Record<string, string>> = {
  PYTHONUTF8: '1',
  PYTHONIOENCODING: 'utf-8',
};

/**
 * Создаёт сервис генерации голоса.
 *
 * Проверка движков кэшируется: каждый запуск нового процесса Python стоит
 * времени, а состав инструментов в рамках сеанса не меняется.
 */
export function createVoiceGenerationService(options: VoiceGenerationOptions = {}) {
  const workspaceRoot = options.repoRoot ?? findWorkspaceRoot();
  let statusCache: readonly TtsEngineStatus[] | null = null;
  let pythonCommandCache: string | null | undefined;
  let piperPackageCache: boolean | undefined;

  /** Определяет команду Python для запуска Piper. */
  function resolvePythonCommand(): string | null {
    if (pythonCommandCache !== undefined) {
      return pythonCommandCache;
    }

    const candidates: string[] = [];
    const override = process.env['MIG_PYTHON_PATH'];
    if (override !== undefined && override !== '') {
      candidates.push(override);
    }
    if (workspaceRoot !== null) {
      candidates.push(
        process.platform === 'win32'
          ? join(workspaceRoot, 'tools', 'piper-venv', 'Scripts', 'python.exe')
          : join(workspaceRoot, 'tools', 'piper-venv', 'bin', 'python'),
      );
    }

    pythonCommandCache = candidates.find((candidate) => existsSync(candidate)) ?? null;
    return pythonCommandCache;
  }

  /** Проверяет, импортируется ли пакет `piper` выбранным Python. */
  async function hasPiperPackage(python: string): Promise<boolean> {
    if (piperPackageCache !== undefined) {
      return piperPackageCache;
    }
    const result = await runProcessSafely(python, ['-c', 'import piper'], PROBE_TIMEOUT_MS);
    piperPackageCache = result !== null && result.code === 0;
    return piperPackageCache;
  }

  /** Проверяет движки и возвращает их фактический статус. */
  async function probe(): Promise<readonly TtsEngineStatus[]> {
    if (statusCache !== null) {
      return statusCache;
    }

    const statuses: TtsEngineStatus[] = [];

    const python = resolvePythonCommand();
    if (python === null) {
      statuses.push({ provider: 'piper-python', available: false, reason: 'python_not_found' });
    } else if (await hasPiperPackage(python)) {
      statuses.push({ provider: 'piper-python', available: true, reason: null });
    } else {
      statuses.push({ provider: 'piper-python', available: false, reason: 'piper_package_missing' });
    }

    const piper = findPiper(workspaceRoot);
    if (piper === null) {
      statuses.push({ provider: 'piper-cli', available: false, reason: 'piper_not_found' });
    } else {
      // Проверка не должна ронять запрос: неотвечающий инструмент — это
      // «недоступен», а не внутренняя ошибка студии.
      const probeResult = await runProcessSafely(piper.path, ['--help'], PROBE_TIMEOUT_MS);
      statuses.push(
        probeResult !== null && probeResult.code === 0
          ? { provider: 'piper-cli', available: true, reason: null }
          : { provider: 'piper-cli', available: false, reason: 'piper_not_responding' },
      );
    }

    if (process.platform !== 'win32') {
      statuses.push({ provider: 'sapi', available: false, reason: 'platform_not_supported' });
    } else {
      const sapi = await runProcessSafely(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices().Count',
        ],
        PROBE_TIMEOUT_MS,
      );
      statuses.push(
        sapi !== null && sapi.code === 0 && Number.parseInt(sapi.stdout.trim(), 10) > 0
          ? { provider: 'sapi', available: true, reason: null }
          : { provider: 'sapi', available: false, reason: 'no_system_voices' },
      );
    }

    statusCache = statuses;
    return statuses;
  }

  /** Запускает процесс проверки и возвращает `null`, если он не запустился. */
  async function runProcessSafely(
    command: string,
    args: readonly string[],
    timeoutMs: number,
  ): Promise<ProcessResult | null> {
    try {
      return await runProcess(command, args, null, timeoutMs);
    } catch {
      return null;
    }
  }

  /** Выбирает движок для генерации. */
  async function selectProvider(modelPath: string | null): Promise<TtsProvider> {
    const statuses = await probe();

    if (modelPath !== null) {
      const python = resolvePythonCommand();
      if (python !== null && (await hasPiperPackage(python))) {
        return 'piper-python';
      }
      if (statuses.find((status) => status.provider === 'piper-cli')?.available === true) {
        return 'piper-cli';
      }
    }

    if (statuses.find((status) => status.provider === 'sapi')?.available === true) {
      return 'sapi';
    }

    throw new DomainError('TTS_ENGINE_UNAVAILABLE', {
      message:
        'Локальный синтезатор речи недоступен: установите Piper или импортируйте аудио вручную.',
      details: {
        engines: statuses.map((status) => ({
          provider: status.provider,
          available: status.available,
          reason: status.reason,
        })),
      },
    });
  }

  /** Синтезирует речь и возвращает длительность результата. */
  async function generate(request: VoiceGenerationRequest): Promise<VoiceGenerationResult> {
    const provider = await selectProvider(request.modelPath);

    if (provider === 'piper-python') {
      const python = resolvePythonCommand();
      if (python === null) {
        throw new DomainError('TTS_ENGINE_UNAVAILABLE', {
          message: 'Python для Piper не найден.',
          details: { provider },
        });
      }
      await assertProcessSucceeded(
        await runProcess(
          python,
          ['-m', 'piper', '--model', request.modelPath ?? '', '--output_file', request.outputPath],
          `${request.text}\n`,
          GENERATION_TIMEOUT_MS,
          PYTHON_UTF8_ENV,
        ),
        provider,
      );
    } else if (provider === 'piper-cli') {
      const piper = findPiper(workspaceRoot);
      if (piper === null) {
        throw new DomainError('TTS_ENGINE_UNAVAILABLE', {
          message: 'Программа Piper не найдена.',
          details: { provider },
        });
      }
      await assertProcessSucceeded(
        await runProcess(
          piper.path,
          ['--model', request.modelPath ?? '', '--output_file', request.outputPath],
          `${request.text}\n`,
          GENERATION_TIMEOUT_MS,
        ),
        provider,
      );
    } else {
      await runSapi(request);
    }

    if (!existsSync(request.outputPath)) {
      throw new DomainError('TTS_GENERATION_FAILED', {
        message: 'Синтезатор не создал аудиофайл.',
        details: { provider },
      });
    }

    const durationMs = await measureDurationMs(request.outputPath);
    if (durationMs <= 0) {
      // Пустой WAV — не результат: иначе в сцену попал бы фантомный звук.
      throw new DomainError('TTS_GENERATION_FAILED', {
        message: 'Синтезатор создал пустой аудиофайл.',
        details: { provider },
      });
    }

    return { provider, durationMs };
  }

  /** Отказывает, если синтезатор завершился с ошибкой. */
  async function assertProcessSucceeded(
    result: ProcessResult,
    provider: TtsProvider,
  ): Promise<void> {
    if (result.code === 0) {
      return;
    }
    throw new DomainError('TTS_GENERATION_FAILED', {
      message: 'Синтезатор речи завершился с ошибкой.',
      details: { provider, exitCode: result.code },
    });
  }

  /** Запускает системный синтезатор Windows. */
  async function runSapi(request: VoiceGenerationRequest): Promise<void> {
    const script = [
      'Add-Type -AssemblyName System.Speech',
      // Текст приходит по stdin в UTF-8: без явной кодировки PowerShell
      // прочитал бы русскую реплику в кодировке консоли и исказил её.
      '[Console]::InputEncoding = [System.Text.Encoding]::UTF8',
      '$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      '$name = $env:MIG_SAPI_VOICE',
      'if ($name) { $voice.SelectVoice($name) }',
      '$voice.SetOutputToWaveFile($env:MIG_SAPI_OUTPUT)',
      '$text = [Console]::In.ReadToEnd()',
      '$voice.Speak($text)',
      '$voice.Dispose()',
    ].join('; ');

    const voiceName = selectSapiVoice(request.language);
    const result = await runProcess(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      request.text,
      GENERATION_TIMEOUT_MS,
      {
        MIG_SAPI_OUTPUT: request.outputPath,
        ...(voiceName === null ? {} : { MIG_SAPI_VOICE: voiceName }),
      },
    );

    if (result.code !== 0) {
      throw new DomainError('TTS_GENERATION_FAILED', {
        message: 'Системный синтезатор речи завершился с ошибкой.',
        details: { provider: 'sapi', exitCode: result.code },
      });
    }
  }

  /** Измеряет длительность аудиофайла. */
  async function measureDurationMs(path: string): Promise<number> {
    const wavDuration = readWavDurationMs(path);
    if (wavDuration !== null) {
      return wavDuration;
    }

    const ffprobe = findFfprobe(workspaceRoot);
    if (ffprobe !== null) {
      const result = await runProcess(
        ffprobe.path,
        [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'default=nw=1:nk=1',
          path,
        ],
        null,
        PROBE_TIMEOUT_MS,
      );
      const seconds = Number.parseFloat(result.stdout.trim());
      if (Number.isFinite(seconds) && seconds > 0) {
        return Math.round(seconds * 1000);
      }
    }

    throw new DomainError('TTS_GENERATION_FAILED', {
      message: 'Не удалось измерить длительность сгенерированного аудио.',
      details: { provider: 'unknown' },
    });
  }

  return {
    probe,
    generate,
  };
}

/** Тип сервиса генерации голоса. */
export type VoiceGenerationService = ReturnType<typeof createVoiceGenerationService>;

/** Результат запуска внешнего процесса. */
interface ProcessResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Запускает процесс без shell и собирает вывод. */
async function runProcess(
  command: string,
  args: readonly string[],
  stdin: string | null,
  timeoutMs: number,
  extraEnv: Readonly<Record<string, string>> = {},
): Promise<ProcessResult> {
  return new Promise<ProcessResult>((resolve, reject) => {
    const child = spawn(command, [...args], {
      shell: false,
      windowsHide: true,
      env: { ...process.env, ...extraEnv },
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill();
      reject(new Error(`процесс не завершился за ${timeoutMs} мс`));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });

    child.on('error', (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      reject(error);
    });

    child.on('close', (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });

    if (stdin !== null) {
      child.stdin.end(Buffer.from(stdin, 'utf8'));
    } else {
      child.stdin.end();
    }
  });
}

/**
 * Читает длительность WAV-файла по заголовку.
 *
 * Поддерживается PCM WAV: этого достаточно для вывода системного синтезатора и
 * Piper. Возвращает `null`, если формат не распознан.
 */
export function readWavDurationMs(path: string): number | null {
  let buffer: Buffer;
  try {
    buffer = readFileSync(path);
  } catch {
    return null;
  }

  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF') {
    return null;
  }

  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;

    if (chunkId === 'fmt ' && body + 16 <= buffer.length) {
      byteRate = buffer.readUInt32LE(body + 8);
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, buffer.length - body);
    }

    offset = body + chunkSize + (chunkSize % 2);
  }

  if (byteRate <= 0) {
    return null;
  }
  return Math.round((dataSize / byteRate) * 1000);
}

/**
 * Выбирает системный голос по языку.
 *
 * Имена системных голосов различаются между установками Windows, поэтому
 * выбор выполняется по префиксу языка с запасным вариантом.
 */
function selectSapiVoice(language: string): string | null {
  const prefix = language.split('_')[0]?.toLowerCase() ?? '';
  const known: Record<string, string> = {
    ru: 'Microsoft Irina Desktop',
    en: 'Microsoft Zira Desktop',
  };
  return known[prefix] ?? null;
}
