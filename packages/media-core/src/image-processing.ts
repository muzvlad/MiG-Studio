/**
 * Примитивы обработки изображений для конвейера ассетов (SPEC-061, P0).
 *
 * Здесь живут функции анализа и предобработки изображений, которые используются
 * и backend'ом, и фронтендом: определение размера, цветовой модели, наличия
 * альфа-канала, примерного количества объектов.
 *
 * Пакет не зависит от нейросетевых моделей: все функции работают на CPU через
 * OpenCV/Pillow на стороне воркера или через браузерные API на фронтенде.
 */

import { PNG_SIGNATURE } from './image-generation.js';

/** Информация об изображении, полученная при анализе. */
export interface ImageAnalysis {
  readonly width: number;
  readonly height: number;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly hasAlpha: boolean;
  readonly colorModel: string;
  readonly estimatedObjectCount: number;
  readonly hasTransparentBackground: boolean;
  readonly dominantColors?: string[];
  readonly analysisTimeMs: number;
}

/** Результат проверки доступности модели. */
export interface ModelAvailability {
  readonly modelId: string;
  readonly available: boolean;
  readonly vramRequiredMb: number;
  readonly errorMessage?: string;
}

/** Проверяет, является ли файл валидным PNG по сигнатуре. */
export function isValidPng(content: Uint8Array): boolean {
  if (content.length < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (content[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

/** Определяет MIME-тип по магическим байтам файла. */
export function detectMimeTypeByMagicBytes(content: Uint8Array): string {
  if (isValidPng(content)) return 'image/png';

  // JPEG: FF D8 FF
  if (content.length >= 3 && content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    content.length >= 12 &&
    content[0] === 0x52 &&
    content[1] === 0x49 &&
    content[2] === 0x46 &&
    content[3] === 0x46 &&
    content[8] === 0x57 &&
    content[9] === 0x45 &&
    content[10] === 0x42 &&
    content[11] === 0x50
  ) {
    return 'image/webp';
  }

  return 'application/octet-stream';
}

/** Проверяет наличие альфа-канала в PNG (тип цвета 4 или 6). */
export function hasPngAlpha(content: Uint8Array): boolean {
  if (content.length < 29) return false;
  // IHDR: byte 25 is bit depth, byte 26 is color type
  const colorType = content[26] ?? 0;
  return colorType === 4 || colorType === 6;
}

/** Определяет цветовую модель по MIME-типу и наличию альфа-канала. */
export function determineColorModel(mimeType: string, hasAlpha: boolean): string {
  if (mimeType === 'image/png') {
    return hasAlpha ? 'RGBA' : 'RGB';
  }
  if (mimeType === 'image/jpeg') {
    return 'RGB';
  }
  if (mimeType === 'image/webp') {
    return hasAlpha ? 'RGBA' : 'RGB';
  }
  return 'Unknown';
}

/** Оценка количества объектов на изображении через контуры OpenCV (выполняется воркером). */
export interface ObjectCountHint {
  readonly count: number;
  readonly confidence: 'low' | 'medium' | 'high';
}
