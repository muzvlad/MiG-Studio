/**
 * Контракты конвейера обработки графических ассетов (SPEC-061, P0).
 *
 * Описывают схемы данных между фронтендом, backend'ом и Python-воркерами
 * для импорта, анализа, сегментации, редактирования масок и экспорта ассетов.
 */
import { z } from 'zod';

/** Поддерживаемые форматы входных изображений. */
export const ASSET_PIPELINE_INPUT_FORMAT_VALUES = ['png', 'jpg', 'jpeg', 'webp'] as const;
export type AssetPipelineInputFormat = (typeof ASSET_PIPELINE_INPUT_FORMAT_VALUES)[number];

/** Статус обработки ассета в конвейере. */
export const ASSET_PIPELINE_STATUS_VALUES = ['pending', 'analyzing', 'processing', 'completed', 'failed', 'model-unavailable'] as const;
export type AssetPipelineStatus = (typeof ASSET_PIPELINE_STATUS_VALUES)[number];

/** Тип операции обработки. */
export const ASSET_PIPELINE_OPERATION_VALUES = ['import', 'analyze', 'background-remove', 'segment', 'mask-edit', 'edge-refine', 'export'] as const;
export type AssetPipelineOperation = (typeof ASSET_PIPELINE_OPERATION_VALUES)[number];

/** Результат импорта изображения. */
export const assetPipelineImportResultSchema = z.object({
  assetId: z.string().min(1),
  storedPath: z.string().min(1),
  originalPath: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string().length(64),
  hasAlpha: z.boolean(),
  colorModel: z.string().min(1),
  estimatedObjectCount: z.number().int().nonnegative(),
});

export type AssetPipelineImportResult = z.infer<typeof assetPipelineImportResultSchema>;

/** Результат анализа изображения. */
export const assetPipelineAnalysisResultSchema = z.object({
  assetId: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string().length(64),
  hasAlpha: z.boolean(),
  colorModel: z.string().min(1),
  estimatedObjectCount: z.number().int().nonnegative(),
  hasTransparentBackground: z.boolean(),
  dominantColors: z.array(z.string()).optional(),
  analysisTimeMs: z.number().int().nonnegative(),
});

export type AssetPipelineAnalysisResult = z.infer<typeof assetPipelineAnalysisResultSchema>;

/** Параметры удаления фона. */
export const assetPipelineBackgroundRemoveSchema = z.object({
  assetId: z.string().min(1),
  modelId: z.string().default('rmbg-2.0'),
  preserveEdges: z.boolean().default(true),
  featherRadius: z.number().int().nonnegative().max(20).default(0),
});

export type AssetPipelineBackgroundRemoveInput = z.infer<typeof assetPipelineBackgroundRemoveSchema>;

/** Результат удаления фона. */
export const assetPipelineBackgroundRemoveResultSchema = z.object({
  assetId: z.string().min(1),
  resultPath: z.string().min(1),
  maskPath: z.string().min(1),
  removedAreaPercent: z.number().min(0).max(100),
  processingTimeMs: z.number().int().nonnegative(),
  modelId: z.string().min(1),
  vramPeakMb: z.number().int().nonnegative().optional(),
});

export type AssetPipelineBackgroundRemoveResult = z.infer<typeof assetPipelineBackgroundRemoveResultSchema>;

/** Параметры сегментации объектов. */
export const assetPipelineSegmentSchema = z.object({
  assetId: z.string().min(1),
  modelId: z.string().default('sam'),
  targetObjects: z.array(z.string()).optional(),
  confidenceThreshold: z.number().min(0).max(1).default(0.5),
  positivePoints: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
  negativePoints: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
  boundingBox: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).optional(),
});

export type AssetPipelineSegmentInput = z.infer<typeof assetPipelineSegmentSchema>;

/** Результат сегментации. */
export const assetPipelineSegmentResultSchema = z.object({
  assetId: z.string().min(1),
  masks: z.array(z.object({
    objectId: z.string().min(1),
    maskPath: z.string().min(1),
    boundingBox: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
    confidence: z.number().min(0).max(1),
  })),
  totalObjects: z.number().int().nonnegative(),
  processingTimeMs: z.number().int().nonnegative(),
  modelId: z.string().min(1),
  vramPeakMb: z.number().int().nonnegative().optional(),
});

export type AssetPipelineSegmentResult = z.infer<typeof assetPipelineSegmentResultSchema>;

/** Параметры обработки контуров. */
export const assetPipelineEdgeRefineSchema = z.object({
  assetId: z.string().min(1),
  antiAliasLevel: z.number().int().min(1).max(4).default(4),
  removeHalos: z.boolean().default(true),
  overlapPixels: z.number().int().nonnegative().max(20).default(3),
  materialType: z.enum(['hair', 'skin', 'fabric', 'metal', 'general']).default('general'),
});

export type AssetPipelineEdgeRefineInput = z.infer<typeof assetPipelineEdgeRefineSchema>;

/** Результат обработки контуров. */
export const assetPipelineEdgeRefineResultSchema = z.object({
  assetId: z.string().min(1),
  resultPath: z.string().min(1),
  edgeQuality: z.number().min(0).max(1),
  haloPixels: z.number().int().nonnegative(),
  processingTimeMs: z.number().int().nonnegative(),
});

export type AssetPipelineEdgeRefineResult = z.infer<typeof assetPipelineEdgeRefineResultSchema>;

/** Параметры экспорта. */
export const assetPipelineExportSchema = z.object({
  assetId: z.string().min(1),
  sourcePath: z.string().min(1),
  outputName: z.string().min(1),
  preserveAlpha: z.boolean().default(true),
  resolution: z.enum(['original', 'half', 'quarter']).default('original'),
});

export type AssetPipelineExportInput = z.infer<typeof assetPipelineExportSchema>;

/** Результат экспорта. */
export const assetPipelineExportResultSchema = z.object({
  assetId: z.string().min(1),
  exportPath: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string().length(64),
  versionId: z.string().min(1),
});

export type AssetPipelineExportResult = z.infer<typeof assetPipelineExportResultSchema>;

/** Информация о доступности модели. */
export const assetPipelineModelAvailabilitySchema = z.object({
  modelId: z.string().min(1),
  available: z.boolean(),
  vramRequiredMb: z.number().int().nonnegative(),
  errorMessage: z.string().optional(),
});

export type AssetPipelineModelAvailability = z.infer<typeof assetPipelineModelAvailabilitySchema>;

/** Статус обработки ассета. */
export const assetPipelineStatusSchema = z.object({
  assetId: z.string().min(1),
  operation: z.enum(ASSET_PIPELINE_OPERATION_VALUES),
  status: z.enum(ASSET_PIPELINE_STATUS_VALUES),
  progress: z.number().min(0).max(100).default(0),
  message: z.string().optional(),
  result: z.any().optional(),
  errorCode: z.string().optional(),
});

export type AssetPipelineStatusRecord = z.infer<typeof assetPipelineStatusSchema>;

/** Параметры сохранения маски редактирования. */
export const assetPipelineMaskEditSchema = z.object({
  assetId: z.string().min(1),
  maskId: z.string().min(1),
  maskName: z.string().min(1).max(100),
  maskData: z.string().min(1), // base64-encoded PNG of the mask
  originalImagePath: z.string().min(1),
});

export type AssetPipelineMaskEditInput = z.infer<typeof assetPipelineMaskEditSchema>;

/** Результат сохранения маски. */
export const assetPipelineMaskEditResultSchema = z.object({
  assetId: z.string().min(1),
  maskId: z.string().min(1),
  maskName: z.string().min(1),
  maskPath: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string().length(64),
});

export type AssetPipelineMaskEditResult = z.infer<typeof assetPipelineMaskEditResultSchema>;

/** Параметры экспорта маскированного объекта. */
export const assetPipelineMaskExportSchema = z.object({
  assetId: z.string().min(1),
  maskId: z.string().min(1),
  outputName: z.string().min(1),
  originalImagePath: z.string().min(1),
  maskPath: z.string().min(1),
});

export type AssetPipelineMaskExportInput = z.infer<typeof assetPipelineMaskExportSchema>;

/** Результат экспорта маскированного объекта. */
export const assetPipelineMaskExportResultSchema = z.object({
  assetId: z.string().min(1),
  maskId: z.string().min(1),
  exportPath: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string().length(64),
  versionId: z.string().min(1),
});

export type AssetPipelineMaskExportResult = z.infer<typeof assetPipelineMaskExportResultSchema>;

/** Параметры реконструкции (инпейнтинга) скрытых областей. */
export const assetPipelineReconstructSchema = z.object({
  assetId: z.string().min(1),
  imagePath: z.string().min(1),
  maskPath: z.string().min(1),
  maskId: z.string().min(1),
  modelId: z.string().default('opencv-telea'),
  operationType: z.enum(['object-removal', 'hidden-area', 'object-completion', 'region-repair']).default('object-removal'),
  blendRadius: z.number().int().nonnegative().max(20).default(3),
});

export type AssetPipelineReconstructInput = z.infer<typeof assetPipelineReconstructSchema>;

/** Результат реконструкции. */
export const assetPipelineReconstructResultSchema = z.object({
  assetId: z.string().min(1),
  maskId: z.string().min(1),
  resultPath: z.string().min(1),
  restoredAreaPercent: z.number().min(0).max(100),
  processingTimeMs: z.number().int().nonnegative(),
  modelId: z.string().min(1),
  vramPeakMb: z.number().int().nonnegative().optional(),
  versionId: z.string().min(1),
});

export type AssetPipelineReconstructResult = z.infer<typeof assetPipelineReconstructResultSchema>;
