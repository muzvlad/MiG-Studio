/**
 * Математика раскадровки.
 *
 * Раскадровка — производная модель: сервер и интерфейс считают тайминг кадров
 * и оценку длительности речи одним кодом, поэтому лист кадров на экране и
 * ответ API не расходятся.
 *
 * Оценка длительности речи — эвристика, а не измерение: точные длительности
 * появляются после синтеза голоса, когда аудиофайл измерен по факту.
 */

/** Скорость речи для оценки: знаков в секунду. */
export const SPEECH_CHARS_PER_SECOND = 10;

/** Пауза после реплики, миллисекунды. */
export const SPEECH_LINE_PAUSE_MS = 400;

/** Минимальная длительность реплики, миллисекунды. */
export const SPEECH_MIN_LINE_MS = 600;

/** Строка сценария для оценки длительности речи. */
export interface ScriptLineTimingInput {
  /** Вид строки: `action` не произносится. */
  readonly kind: 'action' | 'dialogue';
  /** Текст строки. */
  readonly text: string;
}

/**
 * Оценивает длительность произнесения строки.
 *
 * Оценка намеренно простая и одинаковая для всех строк: постановщику нужен
 * порядок величины, чтобы увидеть перебор хронометража кадра, а не точное
 * время — точное время даёт измерение синтезированного аудио.
 */
export function estimateSpeechDurationMs(line: ScriptLineTimingInput): number {
  if (line.kind !== 'dialogue') {
    return 0;
  }
  const characters = line.text.trim().length;
  if (characters === 0) {
    return 0;
  }
  const spoken = Math.round((characters / SPEECH_CHARS_PER_SECOND) * 1000);
  return Math.max(SPEECH_MIN_LINE_MS, spoken + SPEECH_LINE_PAUSE_MS);
}

/** Суммирует оценку длительности речи по строкам сценария. */
export function estimateDialogueDurationMs(
  lines: readonly ScriptLineTimingInput[],
): number {
  return lines.reduce((total, line) => total + estimateSpeechDurationMs(line), 0);
}

/** Кадр раскадровки для расчёта тайминга. */
export interface StoryboardShotTimingInput {
  /** Длительность кадра, миллисекунды. */
  readonly durationMs: number;
}

/** Кадр раскадровки с рассчитанным таймингом. */
export interface StoryboardShotTiming {
  /** Накопленное начало кадра в эпизоде, миллисекунды. */
  readonly startMs: number;
  /** Длительность кадра, миллисекунды. */
  readonly durationMs: number;
}

/**
 * Раскладывает кадры по времени эпизода.
 *
 * Начало кадра — сумма длительностей предыдущих: это основа листа кадров и
 * будущего таймлайна монтажа (этап 17).
 */
export function computeStoryboardTiming(
  shots: readonly StoryboardShotTimingInput[],
): StoryboardShotTiming[] {
  let cursor = 0;
  return shots.map((shot) => {
    const durationMs = Math.max(0, Math.round(shot.durationMs));
    const timing: StoryboardShotTiming = { startMs: cursor, durationMs };
    cursor += durationMs;
    return timing;
  });
}

/** Суммарная длительность кадров, миллисекунды. */
export function sumShotDurationMs(
  shots: readonly StoryboardShotTimingInput[],
): number {
  return shots.reduce((total, shot) => total + Math.max(0, Math.round(shot.durationMs)), 0);
}

/**
 * Перебор хронометража кадра.
 *
 * Положительное значение означает, что оценка речи не помещается в кадр:
 * постановщику нужно либо сократить реплику, либо увеличить длительность.
 */
export function computeShotOverflowMs(
  durationMs: number,
  estimatedDialogueMs: number,
): number {
  return Math.max(0, estimatedDialogueMs - Math.max(0, Math.round(durationMs)));
}
