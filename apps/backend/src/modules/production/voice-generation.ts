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
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { findPiper, findWorkspaceRoot } from '@mig-studio/media-core';

import type { Clock } from '../../infrastructure/clock.js';
import { measureAudioDurationMs } from '../../infrastructure/media-duration.js';
import { createProcessRunner, type ProcessRunner } from '../../infrastructure/process-runner.js';
import { DomainError } from '../domain-error.js';

/** Провайдер локального синтеза речи. */
export type TtsProvider = 'piper-python' | 'piper-cli' | 'sapi';

/** Описание доступного движка. */
export interface TtsEngineStatus {
  readonly provider: TtsProvider;
  readonly available: boolean;
  /** Причина недоступности: безопасное машинное описание без путей. */
  readonly reason: string | null;
  /** Момент последней проверки движка; `null` — движок не проверяли. */
  readonly checkedAt: number | null;
}

/** Параметры генерации речи. */
export interface VoiceGenerationRequest {
  /** Текст реплики. */
  readonly text: string;
  /** Язык голоса: `ru_RU`, `en_US` и подобные. */
  readonly language: string;
  /**
   * Выбрана ли голосовая модель явно.
   *
   * Выбранная модель не подменяется системным голосом: если Piper недоступен,
   * синтез отказывает с понятным кодом (ADR-055).
   */
  readonly modelSelected: boolean;
  /** Путь к файлу модели Piper внутри storage; `null` — файл не найден. */
  readonly modelPath: string | null;
  /** Абсолютный путь файла результата. */
  readonly outputPath: string;
  /**
   * Скорость речи.
   *
   * Значение `1` — исходная скорость модели, `1.2` — на 20 % быстрее.
   * Для Piper переводится в обратный `length_scale`; для SAPI — в шкалу
   * `SpeechSynthesizer.Rate`.
   */
  readonly speed?: number;
  /**
   * Запрошенный сдвиг тона в полутонах.
   *
   * Piper и `System.Speech` не дают нативного управления высотой тона для
   * выбранной одноязычной модели. Поле сохраняет намерение профиля, но не
   * подменяет его имитацией: выбранный голос и его тембр не меняются.
   */
  readonly pitch?: number;
  /** Пауза перед началом реплики, миллисекунды. */
  readonly pauseMs?: number;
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
  /** Часы: используются для отметки времени проверки движков. */
  readonly clock?: Clock;
  /** Подменяемый запускатель процесса: используется в тестах. */
  readonly runner?: ProcessRunner;
  /** Подменяемый поиск команды Python: используется в тестах. */
  readonly pythonCommandResolver?: () => string | null;
}

/** Таймаут одной генерации, миллисекунды. */
const GENERATION_TIMEOUT_MS = 120_000;

/** Таймаут проверки инструмента, миллисекунды. */
const PROBE_TIMEOUT_MS = 15_000;

/** Время жизни кэша проверки движков, миллисекунды. */
export const TTS_STATUS_TTL_MS = 30_000;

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

/** Результат запуска внешнего процесса. */
interface ProcessResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

/**
 * Создаёт сервис генерации голоса.
 *
 * Проверка движков кэшируется на короткое время (`TTS_STATUS_TTL_MS`) и
 * сбрасывается явным `refresh()`: установка Piper не должна требовать перезапуска
 * студии, но и статус инструментов не должен зависать навсегда.
 */
export function createVoiceGenerationService(options: VoiceGenerationOptions = {}) {
  const workspaceRoot = options.repoRoot ?? findWorkspaceRoot();
  const runner = options.runner ?? createProcessRunner();
  const clock = options.clock ?? { now: () => Date.now() };
  let statusCache: {
    readonly statuses: readonly TtsEngineStatus[];
    readonly checkedAt: number;
  } | null = null;
  let pythonCommandCache: string | null | undefined;
  let piperPackageCache: boolean | undefined;

  /** Определяет команду Python для запуска Piper. */
  function resolvePythonCommand(): string | null {
    if (pythonCommandCache !== undefined) {
      return pythonCommandCache;
    }

    if (options.pythonCommandResolver !== undefined) {
      pythonCommandCache = options.pythonCommandResolver();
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
    const result = await runProcessSafely(runner, python, ['-c', 'import piper'], PROBE_TIMEOUT_MS);
    piperPackageCache = result !== null && result.code === 0;
    return piperPackageCache;
  }

  /** Проверяет движки и возвращает их фактический статус. */
  async function probe(): Promise<readonly TtsEngineStatus[]> {
    const now = clock.now();
    if (statusCache !== null && now - statusCache.checkedAt < TTS_STATUS_TTL_MS) {
      return statusCache.statuses;
    }

    const statuses = await probeEngines();

    statusCache = { statuses, checkedAt: clock.now() };
    return statuses;
  }

  /**
   * Возвращает последний известный статус движков без запуска процессов.
   *
   * Чтение статуса не должно поднимать процессы: иначе страница настроек
   * превращается в источник фоновых проверок. Если движки ещё не проверяли,
   * статус честно сообщает `not_checked`.
   */
  function status(): readonly TtsEngineStatus[] {
    if (statusCache !== null) {
      return statusCache.statuses;
    }
    return (['piper-python', 'piper-cli', 'sapi'] as const).map((provider) => ({
      provider,
      available: false,
      reason: 'not_checked',
      checkedAt: null,
    }));
  }

  /** Выполняет проверку движков заново, сбрасывая кэши. */
  async function refresh(): Promise<readonly TtsEngineStatus[]> {
    pythonCommandCache = undefined;
    piperPackageCache = undefined;
    statusCache = null;
    return probe();
  }

  /** Момент последней проверки движков; `null` — движки ещё не проверялись. */
  function lastCheckedAt(): number | null {
    return statusCache?.checkedAt ?? null;
  }

  /** Проверяет все движки и собирает их статусы. */
  async function probeEngines(): Promise<readonly TtsEngineStatus[]> {
    const statuses: TtsEngineStatus[] = [];
    const checkedAt = clock.now();

    const python = resolvePythonCommand();
    if (python === null) {
      statuses.push({
        provider: 'piper-python',
        available: false,
        reason: 'python_not_found',
        checkedAt,
      });
    } else if (await hasPiperPackage(python)) {
      statuses.push({ provider: 'piper-python', available: true, reason: null, checkedAt });
    } else {
      statuses.push({
        provider: 'piper-python',
        available: false,
        reason: 'piper_package_missing',
        checkedAt,
      });
    }

    const piper = findPiper(workspaceRoot);
    if (piper === null) {
      statuses.push({
        provider: 'piper-cli',
        available: false,
        reason: 'piper_not_found',
        checkedAt,
      });
    } else {
      // Проверка не должна ронять запрос: неотвечающий инструмент — это
      // «недоступен», а не внутренняя ошибка студии.
      const probeResult = await runProcessSafely(runner, piper.path, ['--help'], PROBE_TIMEOUT_MS);
      statuses.push(
        probeResult !== null && probeResult.code === 0
          ? { provider: 'piper-cli', available: true, reason: null, checkedAt }
          : {
              provider: 'piper-cli',
              available: false,
              reason: 'piper_not_responding',
              checkedAt,
            },
      );
    }

    if (process.platform !== 'win32') {
      statuses.push({
        provider: 'sapi',
        available: false,
        reason: 'platform_not_supported',
        checkedAt,
      });
    } else {
      const sapi = await runProcessSafely(
        runner,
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
          ? { provider: 'sapi', available: true, reason: null, checkedAt }
          : {
              provider: 'sapi',
              available: false,
              reason: 'no_system_voices',
              checkedAt,
            },
      );
    }

    return statuses;
  }

  /** Запускает процесс проверки и возвращает `null`, если он не запустился. */
  async function runProcessSafely(
    processRunner: ProcessRunner,
    command: string,
    args: readonly string[],
    timeoutMs: number,
  ): Promise<ProcessResult | null> {
    try {
      return await runProcess(processRunner, command, args, timeoutMs);
    } catch {
      return null;
    }
  }

  /**
   * Выбирает движок для генерации.
   *
   * Выбранная пользователем модель не подменяется: если Piper недоступен или
   * файл модели не найден, синтез отказывает с кодом `TTS_ENGINE_UNAVAILABLE`.
   * Системный голос используется только тогда, когда модель не выбирали.
   */
  async function selectProvider(
    modelSelected: boolean,
    modelPath: string | null,
  ): Promise<TtsProvider> {
    const statuses = await probe();

    if (modelSelected) {
      if (modelPath === null) {
        throw new DomainError('TTS_ENGINE_UNAVAILABLE', {
          message:
            'Файл выбранной голосовой модели не найден: импортируйте модель или укажите другой голос.',
          details: {
            reason: 'model_file_missing',
            engines: statuses.map((status) => ({
              provider: status.provider,
              available: status.available,
              reason: status.reason,
            })),
          },
        });
      }

      const python = resolvePythonCommand();
      if (python !== null && (await hasPiperPackage(python))) {
        return 'piper-python';
      }
      if (statuses.find((status) => status.provider === 'piper-cli')?.available === true) {
        return 'piper-cli';
      }

      // Выбранная модель недоступна: подменять её системным голосом нельзя —
      // для детского мультсериала другой голос персонажа означает брак.
      throw new DomainError('TTS_ENGINE_UNAVAILABLE', {
        message:
          'Выбранная модель голоса недоступна: установите Piper или импортируйте аудио вручную.',
        details: {
          requestedModel: modelName(modelPath),
          engines: statuses.map((status) => ({
            provider: status.provider,
            available: status.available,
            reason: status.reason,
          })),
        },
      });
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
    const provider = await selectProvider(request.modelSelected, request.modelPath);
    const speed = clamp(request.speed ?? 1, 0.5, 2);
    const pauseMs = Math.round(clamp(request.pauseMs ?? 0, 0, 10_000));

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
          runner,
          python,
          [
            '-m',
            'piper',
            '--model',
            request.modelPath ?? '',
            '--output_file',
            request.outputPath,
            '--length_scale',
            String(1 / speed),
            '--sentence_silence',
            '0',
          ],
          GENERATION_TIMEOUT_MS,
          `${request.text}\n`,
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
          runner,
          piper.path,
          [
            '--model',
            request.modelPath ?? '',
            '--output_file',
            request.outputPath,
            '--length_scale',
            String(1 / speed),
            '--sentence_silence',
            '0',
          ],
          GENERATION_TIMEOUT_MS,
          `${request.text}\n`,
        ),
        provider,
      );
    } else {
      await runSapi(request, speed);
    }

    if (!existsSync(request.outputPath)) {
      throw new DomainError('TTS_GENERATION_FAILED', {
        message: 'Синтезатор не создал аудиофайл.',
        details: { provider },
      });
    }

    prependSilenceToWav(request.outputPath, pauseMs);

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
    if (result.timedOut) {
      throw new DomainError('TTS_GENERATION_FAILED', {
        message: 'Синтезатор речи не завершился вовремя.',
        details: { provider, reason: 'timeout' },
      });
    }
    if (result.code === 0) {
      return;
    }
    throw new DomainError('TTS_GENERATION_FAILED', {
      message: 'Синтезатор речи завершился с ошибкой.',
      details: { provider, exitCode: result.code },
    });
  }

  /** Запускает системный синтезатор Windows. */
  async function runSapi(request: VoiceGenerationRequest, speed: number): Promise<void> {
    const script = [
      'Add-Type -AssemblyName System.Speech',
      // Текст приходит по stdin в UTF-8: без явной кодировки PowerShell
      // прочитал бы русскую реплику в кодировке консоли и исказил её.
      '[Console]::InputEncoding = [System.Text.Encoding]::UTF8',
      '$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      '$name = $env:MIG_SAPI_VOICE',
      'if ($name) { $voice.SelectVoice($name) }',
      '$voice.Rate = [int]$env:MIG_SAPI_RATE',
      '$voice.SetOutputToWaveFile($env:MIG_SAPI_OUTPUT)',
      '$text = [Console]::In.ReadToEnd()',
      '$voice.Speak($text)',
      '$voice.Dispose()',
    ].join('; ');

    const voiceName = selectSapiVoice(request.language);
    const sapiRate = Math.round(clamp((speed - 1) * 10, -10, 10));
    const result = await runProcess(
      runner,
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      GENERATION_TIMEOUT_MS,
      request.text,
      {
        MIG_SAPI_OUTPUT: request.outputPath,
        MIG_SAPI_RATE: String(sapiRate),
        ...(voiceName === null ? {} : { MIG_SAPI_VOICE: voiceName }),
      },
    );

    if (result.timedOut) {
      throw new DomainError('TTS_GENERATION_FAILED', {
        message: 'Системный синтезатор речи не завершился вовремя.',
        details: { provider: 'sapi', reason: 'timeout' },
      });
    }

    if (result.code !== 0) {
      throw new DomainError('TTS_GENERATION_FAILED', {
        message: 'Системный синтезатор речи завершился с ошибкой.',
        details: { provider: 'sapi', exitCode: result.code },
      });
    }
  }

  /** Измеряет длительность аудиофайла. */
  async function measureDurationMs(path: string): Promise<number> {
    const durationMs = await measureAudioDurationMs(path, null, {
      runner,
      workspaceRoot,
    });
    if (durationMs <= 0) {
      throw new DomainError('TTS_GENERATION_FAILED', {
        message: 'Не удалось измерить длительность сгенерированного аудио.',
        details: { provider: 'unknown' },
      });
    }
    return durationMs;
  }

  return {
    probe,
    status,
    refresh,
    lastCheckedAt,
    generate,
  };
}

/** Тип сервиса генерации голоса. */
export type VoiceGenerationService = ReturnType<typeof createVoiceGenerationService>;

/** Запускает процесс без shell и собирает вывод. */
async function runProcess(
  runner: ProcessRunner,
  command: string,
  args: readonly string[],
  timeoutMs: number,
  stdin: string | null = null,
  extraEnv: Readonly<Record<string, string>> = {},
): Promise<ProcessResult> {
  const result = await runner.run(command, args, {
    timeoutMs,
    stdin,
    env: { ...process.env, ...extraEnv },
  });

  return {
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
    timedOut: result.timedOut,
  };
}

/**
 * Имя файла модели без пути.
 *
 * Абсолютный путь не попадает в ответ API: наружу уходит только имя файла.
 */
function modelName(modelPath: string): string {
  const normalized = modelPath.replace(/\\/g, '/');
  const name = normalized.split('/').pop();
  return name !== undefined && name !== '' ? name : 'model';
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

/** Ограничивает число закрытым диапазоном. */
function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Добавляет тишину перед репликой в PCM-WAV.
 *
 * Piper и SAPI пишут обычный PCM-WAV. Пауза добавляется в тот же контейнер,
 * поэтому измеряемая backend'ом длительность включает её, а начало речи в
 * сцене совпадает с началом фактической речи.
 */
function prependSilenceToWav(path: string, pauseMs: number): void {
  if (pauseMs <= 0) {
    return;
  }

  const buffer = readFileSync(path);
  if (
    buffer.length < 44 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    throw new DomainError('TTS_GENERATION_FAILED', {
      message: 'Синтезатор создал некорректный WAV-файл.',
      details: { reason: 'invalid_wav' },
    });
  }

  let formatOffset = -1;
  let formatSize = 0;
  let dataOffset = -1;
  let dataSize = 0;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkDataOffset = offset + 8;
    if (chunkId === 'fmt ') {
      formatOffset = chunkDataOffset;
      formatSize = chunkSize;
    } else if (chunkId === 'data') {
      dataOffset = chunkDataOffset;
      dataSize = chunkSize;
      break;
    }
    offset = chunkDataOffset + chunkSize + (chunkSize % 2);
  }

  if (formatOffset < 0 || formatSize < 16 || dataOffset < 0) {
    throw new DomainError('TTS_GENERATION_FAILED', {
      message: 'В WAV-файле отсутствуют обязательные блоки формата и данных.',
      details: { reason: 'invalid_wav' },
    });
  }

  const audioFormat = buffer.readUInt16LE(formatOffset);
  const channels = buffer.readUInt16LE(formatOffset + 2);
  const sampleRate = buffer.readUInt32LE(formatOffset + 4);
  const bitsPerSample = buffer.readUInt16LE(formatOffset + 14);
  if (audioFormat !== 1 || channels <= 0 || sampleRate <= 0 || bitsPerSample % 8 !== 0) {
    throw new DomainError('TTS_GENERATION_FAILED', {
      message: 'Пауза поддерживается только для PCM-WAV без сжатия.',
      details: { reason: 'unsupported_wav_format' },
    });
  }

  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = channels * bytesPerSample;
  const silenceFrames = Math.round((sampleRate * pauseMs) / 1_000);
  const silenceBytes = silenceFrames * blockAlign;
  if (silenceBytes <= 0) {
    return;
  }

  const output = Buffer.alloc(buffer.length + silenceBytes);
  output.set(buffer.subarray(0, dataOffset), 0);
  output.set(buffer.subarray(dataOffset, dataOffset + dataSize), dataOffset + silenceBytes);
  output.set(buffer.subarray(dataOffset + dataSize), dataOffset + silenceBytes + dataSize);
  output.writeUInt32LE(dataSize + silenceBytes, dataOffset - 4);
  output.writeUInt32LE(output.length - 8, 4);
  writeFileSync(path, output);
}
