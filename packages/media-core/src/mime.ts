/**
 * Определение типа файла по содержимому.
 *
 * Граница пакета (ADR-002, план §4.4): проверка типа — файловый инвариант,
 * общий для Asset Manager, канонических материалов и публикации результата.
 * Пакет не знает про доменные таблицы и не зависит от способа доставки файла.
 *
 * Заявленный клиентом MIME-тип не является доказательством: тип файла
 * определяется по magic bytes, а расширение проверяется на согласованность с
 * ними (`docs/ARCHITECTURE.md` §8.2, шаг 4).
 */

/** Род содержимого файла. */
export type MediaKind = 'image' | 'audio' | 'video' | 'font' | 'text' | 'document';

/** Описание допустимого типа файла. */
export interface MediaTypeDescriptor {
  /** Расширение без точки, в нижнем регистре. */
  readonly extension: string;
  /** MIME-тип, записываемый в метаданные ассета. */
  readonly mimeType: string;
  /** Род содержимого. */
  readonly kind: MediaKind;
}

/** Тип файла не входит в allowlist студии. */
export class UnsupportedMediaTypeError extends Error {
  readonly extension: string;

  constructor(extension: string) {
    super(`тип файла с расширением "${extension}" недопустим`);
    this.name = 'UnsupportedMediaTypeError';
    this.extension = extension;
  }
}

/** Расширение файла не соответствует его содержимому. */
export class MediaTypeMismatchError extends Error {
  readonly extension: string;

  readonly mimeType: string;

  constructor(extension: string, mimeType: string) {
    super(`содержимое файла не соответствует расширению "${extension}"`);
    this.name = 'MediaTypeMismatchError';
    this.extension = extension;
    this.mimeType = mimeType;
  }
}

/** Закрытый allowlist типов файлов студии. */
export const ALLOWED_MEDIA_TYPES: readonly MediaTypeDescriptor[] = [
  { extension: 'png', mimeType: 'image/png', kind: 'image' },
  { extension: 'jpg', mimeType: 'image/jpeg', kind: 'image' },
  { extension: 'jpeg', mimeType: 'image/jpeg', kind: 'image' },
  { extension: 'webp', mimeType: 'image/webp', kind: 'image' },
  { extension: 'gif', mimeType: 'image/gif', kind: 'image' },
  { extension: 'wav', mimeType: 'audio/wav', kind: 'audio' },
  { extension: 'ogg', mimeType: 'audio/ogg', kind: 'audio' },
  { extension: 'mp3', mimeType: 'audio/mpeg', kind: 'audio' },
  { extension: 'mp4', mimeType: 'video/mp4', kind: 'video' },
  { extension: 'webm', mimeType: 'video/webm', kind: 'video' },
  { extension: 'ttf', mimeType: 'font/ttf', kind: 'font' },
  { extension: 'otf', mimeType: 'font/otf', kind: 'font' },
  { extension: 'woff', mimeType: 'font/woff', kind: 'font' },
  { extension: 'woff2', mimeType: 'font/woff2', kind: 'font' },
  { extension: 'txt', mimeType: 'text/plain', kind: 'text' },
  { extension: 'md', mimeType: 'text/markdown', kind: 'text' },
  { extension: 'json', mimeType: 'application/json', kind: 'text' },
  { extension: 'pdf', mimeType: 'application/pdf', kind: 'document' },
];

/**
 * Возвращает описание типа по расширению имени файла.
 *
 * Расширение приводится к нижнему регистру; имя без расширения тип не задаёт.
 */
export function mediaTypeByExtension(fileName: string): MediaTypeDescriptor | undefined {
  const separator = fileName.lastIndexOf('.');
  if (separator <= 0 || separator === fileName.length - 1) {
    return undefined;
  }

  const extension = fileName.slice(separator + 1).toLowerCase();
  return ALLOWED_MEDIA_TYPES.find((descriptor) => descriptor.extension === extension);
}

/**
 * Определяет тип файла по расширению и содержимому.
 *
 * @param fileName имя файла с расширением
 * @param header первые байты файла (достаточно 64 байт)
 * @throws UnsupportedMediaTypeError тип не входит в allowlist
 * @throws MediaTypeMismatchError содержимое не соответствует расширению
 */
export function detectMediaType(fileName: string, header: Uint8Array): MediaTypeDescriptor {
  const descriptor = mediaTypeByExtension(fileName);
  if (descriptor === undefined) {
    throw new UnsupportedMediaTypeError(extensionOf(fileName));
  }

  if (!matchesSignature(descriptor, header)) {
    throw new MediaTypeMismatchError(descriptor.extension, descriptor.mimeType);
  }

  return descriptor;
}

/** Проверяет, что содержимое соответствует описанию типа. */
function matchesSignature(descriptor: MediaTypeDescriptor, header: Uint8Array): boolean {
  switch (descriptor.extension) {
    case 'png':
      return startsWithBytes(header, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'jpg':
    case 'jpeg':
      return startsWithBytes(header, [0xff, 0xd8, 0xff]);
    case 'gif':
      return startsWithAscii(header, 0, 'GIF87a') || startsWithAscii(header, 0, 'GIF89a');
    case 'webp':
      return startsWithAscii(header, 0, 'RIFF') && startsWithAscii(header, 8, 'WEBP');
    case 'wav':
      return startsWithAscii(header, 0, 'RIFF') && startsWithAscii(header, 8, 'WAVE');
    case 'ogg':
      return startsWithAscii(header, 0, 'OggS');
    case 'mp3':
      return (
        startsWithAscii(header, 0, 'ID3') ||
        (header.length >= 2 && header[0] === 0xff && ((header[1] ?? 0) & 0xe0) === 0xe0)
      );
    case 'mp4':
      return startsWithAscii(header, 4, 'ftyp');
    case 'webm':
      return startsWithBytes(header, [0x1a, 0x45, 0xdf, 0xa3]);
    case 'ttf':
      return (
        startsWithBytes(header, [0x00, 0x01, 0x00, 0x00]) ||
        startsWithAscii(header, 0, 'true') ||
        startsWithAscii(header, 0, 'ttcf')
      );
    case 'otf':
      return startsWithAscii(header, 0, 'OTTO');
    case 'woff':
      return startsWithAscii(header, 0, 'wOFF');
    case 'woff2':
      return startsWithAscii(header, 0, 'wOF2');
    case 'pdf':
      return startsWithAscii(header, 0, '%PDF-');
    case 'txt':
    case 'md':
      return isTextContent(header);
    case 'json':
      return isTextContent(header) && isJsonHead(header);
    default:
      return false;
  }
}

/** Проверяет, что заголовок содержит корректный UTF-8-текст без NUL. */
function isTextContent(header: Uint8Array): boolean {
  for (const byte of header) {
    if (byte === 0x00) {
      return false;
    }
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(header);
    return true;
  } catch {
    return false;
  }
}

/** Проверяет, что текстовый заголовок начинается с JSON-объекта или массива. */
function isJsonHead(header: Uint8Array): boolean {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(header).trimStart();
  return text.startsWith('{') || text.startsWith('[');
}

/** Проверяет совпадение начала файла с последовательностью байт. */
function startsWithBytes(header: Uint8Array, bytes: readonly number[], offset = 0): boolean {
  if (header.length < offset + bytes.length) {
    return false;
  }
  for (let index = 0; index < bytes.length; index += 1) {
    if (header[offset + index] !== bytes[index]) {
      return false;
    }
  }
  return true;
}

/** Проверяет совпадение ASCII-подстроки в начале файла. */
function startsWithAscii(header: Uint8Array, offset: number, value: string): boolean {
  if (header.length < offset + value.length) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    if (header[offset + index] !== value.charCodeAt(index)) {
      return false;
    }
  }
  return true;
}

/** Возвращает расширение имени файла в нижнем регистре. */
function extensionOf(fileName: string): string {
  const separator = fileName.lastIndexOf('.');
  if (separator <= 0 || separator === fileName.length - 1) {
    return '';
  }
  return fileName.slice(separator + 1).toLowerCase();
}
