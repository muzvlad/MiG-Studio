/**
 * Общие примитивы локальной генерации изображений (ADR-065).
 *
 * Здесь три вещи, которые должны одинаково видеть backend и worker:
 *
 * 1. **Workflow ComfyUI** — сборка графа `txt2img` в API-формате. Студия не
 *    исполняет произвольный JSON пользователя: поддерживается один встроенный
 *    workflow поверх `CheckpointLoaderSimple`.
 * 2. **Проверка PNG** — сигнатура и размеры из IHDR. Студия не принимает
 *    «картинку другого разрешения» как результат генерации.
 * 3. **Проверка loopback** — адрес локального сервера обязан быть
 *    `127.0.0.1`, `::1` или `localhost`. Это техническая гарантия «ни одного
 *    облачного запроса», а не обещание.
 *
 * Пакет не знает про HTTP-клиент ComfyUI: сетевой вызов выполняет worker,
 * а правила адреса и формата живут здесь.
 */

/** Сигнатура PNG: 8 байт в начале файла. */
export const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Размер изображения, прочитанный из заголовка PNG. */
export interface PngDimensions {
  readonly width: number;
  readonly height: number;
}

/** Ошибка проверки PNG. */
export class InvalidPngError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPngError';
  }
}

/**
 * Читает размеры PNG из заголовка IHDR.
 *
 * Проверяется сигнатура и наличие блока IHDR: файл с верным расширением, но
 * не являющийся PNG, — это отказ, а не «картинка неизвестного размера».
 */
export function readPngDimensions(content: Uint8Array): PngDimensions {
  if (content.length < 24) {
    throw new InvalidPngError('файл слишком короткий для заголовка PNG');
  }
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (content[index] !== PNG_SIGNATURE.at(index)) {
      throw new InvalidPngError('файл не является PNG');
    }
  }

  const chunkType = String.fromCharCode(content[12] ?? 0, content[13] ?? 0, content[14] ?? 0, content[15] ?? 0);
  if (chunkType !== 'IHDR') {
    throw new InvalidPngError('в PNG отсутствует блок IHDR');
  }
  const view = new DataView(content.buffer, content.byteOffset, content.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width === 0 || height === 0) {
    throw new InvalidPngError('PNG содержит нулевые размеры');
  }
  return { width, height };
}

/**
 * Проверяет, что PNG имеет ожидаемые размеры.
 *
 * Размер приводится к кратному 8 до постановки задачи, поэтому расхождение
 * означает, что workflow отработал не так, как просили.
 */
export function assertPngDimensions(
  content: Uint8Array,
  expected: { readonly width: number; readonly height: number },
): void {
  const actual = readPngDimensions(content);
  if (actual.width !== expected.width || actual.height !== expected.height) {
    throw new InvalidPngError(
      `размер результата ${actual.width}x${actual.height} не совпадает с заказанным ` +
        `${expected.width}x${expected.height}`,
    );
  }
}

/** Ошибка недопустимого адреса локального сервера. */
export class NonLoopbackEndpointError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NonLoopbackEndpointError';
  }
}

/**
 * Проверяет, что имя хоста указывает на локальную машину.
 *
 * Принимаются `localhost`, любой адрес `127.0.0.0/8` и `::1`. Имя хоста
 * сравнивается без учёта регистра.
 */
export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/gu, '');
  if (normalized === 'localhost' || normalized === '::1' || normalized === '0:0:0:0:0:0:0:1') {
    return true;
  }
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/u.test(normalized);
}

/**
 * Приводит адрес локального сервера к канонической форме.
 *
 * Возвращается адрес без завершающего слэша: он подставляется в URL ComfyUI
 * как есть. Адрес вне loopback — отказ: студия не обращается к сети.
 */
export function normalizeLoopbackEndpoint(raw: string): string {
  const value = raw.trim();
  if (value === '') {
    throw new NonLoopbackEndpointError('адрес локального сервера не задан');
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new NonLoopbackEndpointError('адрес локального сервера не разобран');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new NonLoopbackEndpointError('адрес локального сервера должен использовать http или https');
  }
  if (!isLoopbackHostname(parsed.hostname)) {
    throw new NonLoopbackEndpointError(
      `адрес ${parsed.hostname} не является локальным: студия обращается только к loopback-серверу`,
    );
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new NonLoopbackEndpointError('адрес локального сервера не должен содержать учётные данные');
  }

  const path = parsed.pathname.replace(/\/+$/u, '');
  return `${parsed.protocol}//${parsed.host}${path}`;
}

/** Входные данные встроенного workflow `txt2img`. */
export interface TextToImageWorkflowInput {
  /** Имя файла чекпойнта в каталоге `models/checkpoints` ComfyUI. */
  readonly checkpointFileName: string;
  readonly prompt: string;
  readonly negativePrompt: string;
  readonly width: number;
  readonly height: number;
  readonly steps: number;
  readonly cfg: number;
  readonly seed: number;
  readonly samplerName: string;
  readonly scheduler: string;
}

/** Узел workflow ComfyUI в API-формате. */
export interface ComfyUiWorkflowNode {
  readonly class_type: string;
  readonly inputs: Record<string, unknown>;
}

/** Workflow ComfyUI в API-формате: узлы по числовым ключам. */
export type ComfyUiWorkflow = Record<string, ComfyUiWorkflowNode>;

/**
 * Собирает встроенный workflow `txt2img`.
 *
 * Граф: `CheckpointLoaderSimple` → два `CLIPTextEncode` → `EmptyLatentImage` →
 * `KSampler` → `VAEDecode` → `PreviewImage`. Ключи узлов — числовые строки,
 * порядок и значения соответствуют формату, который принимает `POST /prompt`.
 *
 * Модели, требующие отдельных CLIP/VAE (например, Flux), этим workflow не
 * покрываются: ограничение зафиксировано, а не спрятано.
 */
export function buildTextToImageWorkflow(input: TextToImageWorkflowInput): ComfyUiWorkflow {
  return {
    '1': {
      class_type: 'CheckpointLoaderSimple',
      inputs: { ckpt_name: input.checkpointFileName },
    },
    '2': {
      class_type: 'CLIPTextEncode',
      inputs: { text: input.prompt, clip: ['1', 1] },
    },
    '3': {
      class_type: 'CLIPTextEncode',
      inputs: { text: input.negativePrompt, clip: ['1', 1] },
    },
    '4': {
      class_type: 'EmptyLatentImage',
      inputs: { width: input.width, height: input.height, batch_size: 1 },
    },
    '5': {
      class_type: 'KSampler',
      inputs: {
        seed: input.seed,
        steps: input.steps,
        cfg: input.cfg,
        sampler_name: input.samplerName,
        scheduler: input.scheduler,
        denoise: 1,
        model: ['1', 0],
        positive: ['2', 0],
        negative: ['3', 0],
        latent_image: ['4', 0],
      },
    },
    '6': {
      class_type: 'VAEDecode',
      inputs: { samples: ['5', 0], vae: ['1', 2] },
    },
    '7': {
      class_type: 'PreviewImage',
      inputs: { images: ['6', 0] },
    },
  };
}

/**
 * Приводит размер кадра к кратному 8.
 *
 * Модель SD не умеет произвольный растр: значение округляется вниз до
 * ближайшего кратного 8, иначе workflow вернёт картинку другого размера.
 */
export function alignDimensionToMultipleOfEight(value: number): number {
  const aligned = Math.floor(value / 8) * 8;
  return aligned < 8 ? 8 : aligned;
}
