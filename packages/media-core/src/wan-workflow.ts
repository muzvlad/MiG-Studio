/**
 * Локальный видеодвижок Wan 2.2 TI2V-5B (SPEC-012).
 *
 * Модуль описывает три вещи, которые должны одинаково видеть backend и worker:
 *
 * 1. **Workflow** — версионируемый API-граф ComfyUI. Граф собирается здесь, а
 *    не приходит от клиента: пользователь не может подменить ни модель, ни
 *    сэмплер, ни число кадров.
 * 2. **Проверка совместимости** — какие узлы workflow требуются установленной
 *    версии ComfyUI. Отсутствующий узел — это блокировка с понятным списком, а
 *    не ошибка в середине генерации.
 * 3. **Пути к файлам модели** — где лежат три компонента набора внутри
 *    установки ComfyUI. Имя файла проверяется на отсутствие пути: модель не
 *    может указать за пределы каталога модели.
 *
 * Пакет не знает про HTTP-клиент ComfyUI: сетевые вызовы выполняет worker,
 * а правила адреса, графа и файлов живут здесь.
 */
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { ComfyUiWorkflow } from './image-generation.js';
import { hashFile } from './hashing.js';

/** Версия workflow: меняется при изменении графа или набора параметров. */
export const WAN_WORKFLOW_VERSION = 1;

/** Имя workflow для метаданных и журналов. */
export const WAN_WORKFLOW_NAME = 'wan2.2-ti2v-5b';

/** Каталог модели диффузии внутри установки ComfyUI. */
export const COMFYUI_DIFFUSION_MODELS_DIRECTORY = ['models', 'diffusion_models'];

/** Каталог текстовых энкодеров внутри установки ComfyUI. */
export const COMFYUI_TEXT_ENCODERS_DIRECTORY = ['models', 'text_encoders'];

/** Каталог VAE внутри установки ComfyUI. */
export const COMFYUI_VAE_DIRECTORY = ['models', 'vae'];

/** Узлы, без которых workflow не может быть выполнен. */
export const WAN_REQUIRED_NODE_CLASSES = [
  'UNETLoader',
  'CLIPLoader',
  'VAELoader',
  'ModelSamplingSD3',
  'KSampler',
  'Wan22ImageToVideoLatent',
  'VAEDecode',
  'CreateVideo',
  'SaveVideo',
] as const;

/** Имя файла модели диффузии Wan 2.2 TI2V-5B. */
export const WAN_DIFFUSION_MODEL_FILE_NAME = 'wan2.2_ti2v_5B_fp16.safetensors';

/** Имя файла текстового энкодера umT5 XXL в fp8. */
export const WAN_TEXT_ENCODER_FILE_NAME = 'umt5_xxl_fp8_e4m3fn_scaled.safetensors';

/** Имя файла VAE Wan 2.2. */
export const WAN_VAE_FILE_NAME = 'wan2.2_vae.safetensors';

/** Сэмплер официального workflow Wan 2.2 TI2V-5B. */
export const WAN_SAMPLER_NAME = 'uni_pc';

/** Планировщик официального workflow Wan 2.2 TI2V-5B. */
export const WAN_SCHEDULER = 'simple';

/** Сдвиг планировщика диффузии официального workflow. */
export const WAN_MODEL_SAMPLING_SHIFT = 8;

/** Тип загрузчика CLIP для umT5. */
export const WAN_CLIP_TYPE = 'wan';

/** Параметры одной генерации видео. */
export interface WanVideoWorkflowInput {
  /** Имя файла модели диффузии. */
  readonly diffusionModelFileName: string;
  /** Имя файла текстового энкодера. */
  readonly textEncoderFileName: string;
  /** Имя файла VAE. */
  readonly vaeFileName: string;
  readonly prompt: string;
  readonly negativePrompt: string;
  readonly width: number;
  readonly height: number;
  /** Число кадров в клипе. */
  readonly length: number;
  readonly fps: number;
  readonly steps: number;
  readonly cfg: number;
  readonly seed: number;
  /**
   * Имя файла ключевого кадра в каталоге `input` ComfyUI.
   *
   * `null` — генерация по тексту: узел `LoadImage` не добавляется, а вход
   * `start_image` не передаётся.
   */
  readonly keyframeFileName: string | null;
  /** Префикс имени файла результата. */
  readonly filenamePrefix: string;
}

/**
 * Собирает workflow Wan 2.2 TI2V-5B в API-формате ComfyUI.
 *
 * Граф: `UNETLoader` → `ModelSamplingSD3` → `KSampler`; `CLIPLoader` → два
 * `CLIPTextEncode`; `VAELoader` → `Wan22ImageToVideoLatent` → `VAEDecode` →
 * `CreateVideo` → `SaveVideo`. Ключи узлов — числовые строки, формат тот же,
 * что принимает `POST /prompt`.
 *
 * Граф проверен на ComfyUI 0.49.0: сервер принял его без ошибок по узлам в
 * вариантах T2V и I2V.
 */
export function buildWanVideoWorkflow(input: WanVideoWorkflowInput): ComfyUiWorkflow {
  const workflow: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {
    '37': {
      class_type: 'UNETLoader',
      inputs: { unet_name: input.diffusionModelFileName, weight_dtype: 'default' },
    },
    '48': {
      class_type: 'ModelSamplingSD3',
      inputs: { model: ['37', 0], shift: WAN_MODEL_SAMPLING_SHIFT },
    },
    '38': {
      class_type: 'CLIPLoader',
      inputs: {
        clip_name: input.textEncoderFileName,
        type: WAN_CLIP_TYPE,
        device: 'default',
      },
    },
    '6': {
      class_type: 'CLIPTextEncode',
      inputs: { text: input.prompt, clip: ['38', 0] },
    },
    '7': {
      class_type: 'CLIPTextEncode',
      inputs: { text: input.negativePrompt, clip: ['38', 0] },
    },
    '39': {
      class_type: 'VAELoader',
      inputs: { vae_name: input.vaeFileName },
    },
    '55': {
      class_type: 'Wan22ImageToVideoLatent',
      inputs: {
        vae: ['39', 0],
        width: input.width,
        height: input.height,
        length: input.length,
        batch_size: 1,
      },
    },
    '3': {
      class_type: 'KSampler',
      inputs: {
        model: ['48', 0],
        seed: input.seed,
        steps: input.steps,
        cfg: input.cfg,
        sampler_name: WAN_SAMPLER_NAME,
        scheduler: WAN_SCHEDULER,
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['55', 0],
        denoise: 1,
      },
    },
    '8': {
      class_type: 'VAEDecode',
      inputs: { samples: ['3', 0], vae: ['39', 0] },
    },
    '57': {
      class_type: 'CreateVideo',
      inputs: { images: ['8', 0], fps: input.fps },
    },
    '58': {
      class_type: 'SaveVideo',
      inputs: {
        video: ['57', 0],
        filename_prefix: input.filenamePrefix,
        format: 'mp4',
        codec: 'h264',
      },
    },
  };

  if (input.keyframeFileName !== null) {
    workflow['56'] = {
      class_type: 'LoadImage',
      inputs: { image: input.keyframeFileName, upload: 'image' },
    };
    workflow['55'] = {
      class_type: 'Wan22ImageToVideoLatent',
      inputs: {
        vae: ['39', 0],
        width: input.width,
        height: input.height,
        length: input.length,
        batch_size: 1,
        start_image: ['56', 0],
      },
    };
  }

  return workflow;
}

/** Описание совместимости workflow с установленной версией ComfyUI. */
export interface WanWorkflowCompatibility {
  /** Поддерживает ли сервер все нужные узлы. */
  readonly supported: boolean;
  /** Узлы, которых нет на сервере. */
  readonly missingNodes: readonly string[];
}

/**
 * Проверяет, поддерживает ли сервер workflow видеодвижка.
 *
 * Ожидается ответ `GET /object_info`: словарь узлов, где у каждого узла есть
 * описание входов. Проверяется наличие класса узла: отсутствие узла означает,
 * что установленная версия ComfyUI не умеет этот workflow.
 */
export function checkWanWorkflowCompatibility(
  objectInfo: Readonly<Record<string, unknown>>,
): WanWorkflowCompatibility {
  const missingNodes = WAN_REQUIRED_NODE_CLASSES.filter((node) => !(node in objectInfo));
  return { supported: missingNodes.length === 0, missingNodes };
}

/** Компонент набора файлов видеомодели. */
export interface VideoModelComponentFiles {
  /** Имя файла модели диффузии. */
  readonly diffusionModelFileName: string;
  /** Имя файла текстового энкодера. */
  readonly textEncoderFileName: string;
  /** Имя файла VAE. */
  readonly vaeFileName: string;
}

/**
 * Возвращает абсолютные пути к файлам набора видеомодели.
 *
 * `null` — имя файла недопустимо (содержит путь) или каталог установки не
 * задан: путь наружу не выдаётся.
 */
export function resolveVideoModelPaths(
  root: string | null,
  files: VideoModelComponentFiles,
): { readonly diffusionModel: string; readonly textEncoder: string; readonly vae: string } | null {
  if (root === null) {
    return null;
  }
  const diffusionModel = resolveModelFilePath(root, COMFYUI_DIFFUSION_MODELS_DIRECTORY, files.diffusionModelFileName);
  const textEncoder = resolveModelFilePath(root, COMFYUI_TEXT_ENCODERS_DIRECTORY, files.textEncoderFileName);
  const vae = resolveModelFilePath(root, COMFYUI_VAE_DIRECTORY, files.vaeFileName);
  if (diffusionModel === null || textEncoder === null || vae === null) {
    return null;
  }
  return { diffusionModel, textEncoder, vae };
}

/** Размер файла набора видеомодели. */
export type VideoModelComponentState = 'verified' | 'missing' | 'corrupt';

/**
 * Проверяет один файл набора видеомодели по размеру и SHA-256.
 *
 * `missing` — файла нет; `corrupt` — размер или хеш не совпадают. Проверка
 * обязательна до постановки задачи: ComfyUI принимает недокачанный файл в
 * очередь и падает уже на середине генерации.
 */
export async function verifyVideoModelFile(
  absolutePath: string,
  expected: { readonly sizeBytes: number; readonly sha256: string },
): Promise<VideoModelComponentState> {
  let sizeBytes: number;
  try {
    if (!existsSync(absolutePath)) {
      return 'missing';
    }
    sizeBytes = statSync(absolutePath).size;
  } catch {
    return 'missing';
  }
  if (sizeBytes !== expected.sizeBytes) {
    return 'corrupt';
  }
  const digest = await hashFile(absolutePath);
  return digest.toLowerCase() === expected.sha256.toLowerCase() ? 'verified' : 'corrupt';
}

/** Приводит размер кадра к кратному 32. */
export function alignDimensionToMultipleOfThirtyTwo(value: number): number {
  const aligned = Math.floor(value / 32) * 32;
  return aligned < 32 ? 32 : aligned;
}

/**
 * Приводит число кадров к допустимому для Wan.
 *
 * Длина latent'а должна быть кратна 4 после единицы: 1, 5, 9, … 121.
 */
export function alignLengthToWanFrames(value: number): number {
  const aligned = Math.floor((value - 1) / 4) * 4 + 1;
  return aligned < 1 ? 1 : aligned;
}

/** Разрешает путь к файлу модели внутри каталога ComfyUI. */
function resolveModelFilePath(root: string, directories: readonly string[], fileName: string): string | null {
  if (
    fileName === '' ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('..')
  ) {
    return null;
  }
  return join(root, ...directories, fileName);
}
