/**
 * Проверка готового видеофайла (SPEC-012).
 *
 * Результат генерации принимается не по расширению, а по содержимому:
 * сигнатура MP4 и наличие контейнера `ftyp`. Файл с верным расширением, но не
 * являющийся MP4, — это отказ, а не «видео неизвестного формата».
 *
 * Проверка сигнатуры не заменяет `ffprobe`: разрешение, число кадров и
 * длительность подтверждаются инструментом в worker'е. Здесь живёт только то,
 * что проверяется без запуска процессов.
 */

/** Смещение типа блока `ftyp` в начале MP4-файла. */
export const MP4_FTYP_OFFSET = 4;

/** Минимальная длина файла, в котором может находиться блок `ftyp`. */
export const MP4_MINIMUM_LENGTH = 12;

/** Тип контейнера MP4. */
export const MP4_FTYP_MARKER = 'ftyp';

/** Ошибка проверки видеофайла. */
export class InvalidVideoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidVideoError';
  }
}

/**
 * Проверяет, что содержимое является MP4-контейнером.
 *
 * Первый блок MP4 — заголовок `ftyp`: его тип стоит со смещения 4, а размер
 * блока варьируется (зависит от списка совместимых марок), поэтому размер не
 * сравнивается с фиксированным значением — проверяется только то, что он
 * осмысленный.
 */
export function assertMp4Container(content: Uint8Array): void {
  if (content.length < MP4_MINIMUM_LENGTH) {
    throw new InvalidVideoError('файл слишком короткий для контейнера MP4');
  }
  const marker = String.fromCharCode(
    content[MP4_FTYP_OFFSET] ?? 0,
    content[MP4_FTYP_OFFSET + 1] ?? 0,
    content[MP4_FTYP_OFFSET + 2] ?? 0,
    content[MP4_FTYP_OFFSET + 3] ?? 0,
  );
  if (marker !== MP4_FTYP_MARKER) {
    throw new InvalidVideoError('файл не является MP4');
  }
  const boxSize = readUint32(content, 0);
  if (boxSize < 8) {
    throw new InvalidVideoError('в файле отсутствует блок ftyp');
  }
}

/** Читает беззнаковое 32-битное число в big-endian порядке. */
function readUint32(content: Uint8Array, offset: number): number {
  let value = 0;
  for (let index = 0; index < 4; index += 1) {
    value = value * 256 + (content[offset + index] ?? 0);
  }
  return value;
}

/** Сведения о видеопотоке, подтверждённые `ffprobe`. */
export interface VideoStreamProbe {
  /** Ширина кадра в пикселях. */
  readonly width: number;
  /** Высота кадра в пикселях. */
  readonly height: number;
  /** Кадров в секунду. */
  readonly fps: number;
  /** Число кадров в потоке. */
  readonly frameCount: number;
  /** Длительность в секундах. */
  readonly durationSeconds: number;
  /** Кодек видеопотока. */
  readonly codec: string;
}

/**
 * Разбирает JSON-отчёт `ffprobe` в сведения о видеопотоке.
 *
 * `null` — в отчёте нет видеопотока или значения неразборчивы: подтвердить
 * содержимое файла нечем, и результат не может считаться проверенным.
 */
export function parseFfprobeReport(report: unknown): VideoStreamProbe | null {
  if (typeof report !== 'object' || report === null || Array.isArray(report)) {
    return null;
  }
  const values = report as Record<string, unknown>;
  const streams = values['streams'];
  if (!Array.isArray(streams)) {
    return null;
  }
  const video = streams.find(
    (stream): stream is Record<string, unknown> =>
      typeof stream === 'object' &&
      stream !== null &&
      !Array.isArray(stream) &&
      (stream as Record<string, unknown>)['codec_type'] === 'video',
  );
  if (video === undefined) {
    return null;
  }
  const width = readNumber(video['width']);
  const height = readNumber(video['height']);
  if (width === null || height === null) {
    return null;
  }
  const fps = readRate(video['avg_frame_rate']) ?? readRate(video['r_frame_rate']) ?? 0;
  const frameCount = readNumber(video['nb_frames']) ?? 0;
  const durationSeconds =
    readNumber(video['duration']) ?? readFormatDuration(values['format']) ?? 0;
  const codec = typeof video['codec_name'] === 'string' ? video['codec_name'] : '';
  return { width, height, fps, frameCount, durationSeconds, codec };
}

/** Читает числовое поле объекта. */
function readNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Читает длительность из секции `format` отчёта. */
function readFormatDuration(format: unknown): number | null {
  if (typeof format !== 'object' || format === null || Array.isArray(format)) {
    return null;
  }
  return readNumber((format as Record<string, unknown>)['duration']);
}

/** Читает частоту кадров из строки вида `24/1`. */
function readRate(value: unknown): number | null {
  if (typeof value !== 'string') {
    return null;
  }
  const [numerator, denominator] = value.split('/');
  const top = Number.parseFloat(numerator ?? '');
  const bottom = denominator === undefined ? 1 : Number.parseFloat(denominator);
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom === 0) {
    return null;
  }
  return top / bottom;
}

/**
 * Проверяет видеопоток по ожидаемым значениям.
 *
 * Проверяются разрешение и длительность: клип другого разрешения или обрезанный
 * клип результатом не считаются. Число кадров и FPS не сравниваются с планом:
 * ComfyUI округляет длительность до целого кадра, и расхождение в один кадр
 * — это нормальная погрешность округления.
 */
export function assertVideoStreamMatches(
  probe: VideoStreamProbe,
  expected: {
    readonly width: number;
    readonly height: number;
    readonly durationSeconds: number;
    readonly toleranceSeconds?: number;
  },
): void {
  if (probe.width !== expected.width || probe.height !== expected.height) {
    throw new InvalidVideoError(
      `разрешение результата ${probe.width}x${probe.height} не совпадает с заказанным ` +
        `${expected.width}x${expected.height}`,
    );
  }
  const tolerance = expected.toleranceSeconds ?? 0.5;
  if (Math.abs(probe.durationSeconds - expected.durationSeconds) > tolerance) {
    throw new InvalidVideoError(
      `длительность результата ${probe.durationSeconds.toFixed(2)} с не совпадает с заказанной ` +
        `${expected.durationSeconds.toFixed(2)} с`,
    );
  }
}
