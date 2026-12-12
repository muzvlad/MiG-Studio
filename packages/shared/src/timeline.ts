/**
 * Математика монтажного таймлайна (Stage 17).
 *
 * Таймлайн — производная модель: сервер и интерфейс считают его одним кодом,
 * поэтому длина эпизода на экране и длина собранного файла не расходятся.
 *
 * Переход накладывает конец кадра на начало следующего: длительность эпизода
 * равна сумме длительностей кадров минус сумма длительностей переходов.
 */

/** Длительность перехода по умолчанию, миллисекунды. */
export const DEFAULT_TRANSITION_DURATION_MS = 500;

/** Предельная длительность перехода, миллисекунды. */
export const MAX_TRANSITION_DURATION_MS = 3_000;

/** Кадр таймлайна для расчёта времени. */
export interface TimelineShotInput {
  /** Длительность кадра, миллисекунды. */
  readonly durationMs: number;
  /**
   * Переход после кадра.
   *
   * `null` — обычная склейка: следующий кадр начинается сразу после конца
   * текущего.
   */
  readonly transition: {
    /** Длительность перехода, миллисекунды. */
    readonly durationMs: number;
  } | null;
}

/** Кадр таймлайна с рассчитанным временем. */
export interface TimelineShotTiming {
  /** Начало кадра в эпизоде, миллисекунды. */
  readonly startMs: number;
  /** Длительность кадра, миллисекунды. */
  readonly durationMs: number;
  /** Длительность перехода после кадра, миллисекунды; `0` — обычная склейка. */
  readonly transitionDurationMs: number;
  /** Начало перехода после кадра, миллисекунды. */
  readonly transitionStartMs: number;
}

/**
 * Урезает длительность перехода до длительности меньшего из соседних кадров.
 *
 * Переход длиннее кадра съел бы кадр целиком: такой монтаж невозможен, и
 * FFmpeg отказал бы на неверном смещении. Отрицательное и нечисловое значение
 * превращается в ноль.
 */
export function clampTransitionDurationMs(
  requestedMs: number,
  previousDurationMs: number,
  nextDurationMs: number,
): number {
  const requested = Number.isFinite(requestedMs) ? Math.round(requestedMs) : 0;
  if (requested <= 0) {
    return 0;
  }

  const limit = Math.min(
    Math.max(0, Math.round(previousDurationMs)),
    Math.max(0, Math.round(nextDurationMs)),
  );

  return Math.max(0, Math.min(requested, limit));
}

/**
 * Раскладывает кадры по времени эпизода.
 *
 * Начало кадра — конец предыдущего минус длительность перехода между ними:
 * переход накладывает кадры, поэтому следующий кадр начинается раньше.
 * Длительность перехода урезается до длительности меньшего из соседей.
 */
export function computeTimelineTiming(
  shots: readonly TimelineShotInput[],
): TimelineShotTiming[] {
  const durations = shots.map((shot) => Math.max(0, Math.round(shot.durationMs)));

  const transitions = shots.map((shot, index) => {
    if (shot.transition === null || shot.transition === undefined) {
      return 0;
    }
    const nextDurationMs = durations[index + 1];
    if (nextDurationMs === undefined) {
      // Перехода после последнего кадра нет: накладывать нечего.
      return 0;
    }
    return clampTransitionDurationMs(
      shot.transition.durationMs,
      durations[index] ?? 0,
      nextDurationMs,
    );
  });

  let cursor = 0;
  return shots.map((_shot, index) => {
    const durationMs = durations[index] ?? 0;
    const transitionDurationMs = transitions[index] ?? 0;
    // Переход накладывает конец кадра на начало следующего: следующий кадр
    // начинается на длительность перехода раньше, а переход начинается в тот
    // же момент — картинка следующего кадра уже появляется в кадре.
    const transitionStartMs = cursor + durationMs - transitionDurationMs;
    const timing: TimelineShotTiming = {
      startMs: cursor,
      durationMs,
      transitionDurationMs,
      transitionStartMs,
    };
    cursor = transitionStartMs;
    return timing;
  });
}

/** Суммарная длительность эпизода, миллисекунды. */
export function sumTimelineDurationMs(shots: readonly TimelineShotInput[]): number {
  const timing = computeTimelineTiming(shots);
  const last = timing.at(-1);
  if (last === undefined) {
    return 0;
  }
  // Переходы накладываются на кадры, поэтому вычитаются из суммы.
  return last.startMs + last.durationMs - last.transitionDurationMs;
}
