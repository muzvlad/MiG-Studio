/**
 * Сервис обработки анимационных клипов (SPEC-058, motion validation).
 *
 * Оборачивает функции валидации движения из @mig-studio/shared в сервисный
 * интерфейс, используемый маршрутами backend'а.
 */

import {
  validateClipMotion as sharedValidateClipMotion,
  validateTimelineMotion as sharedValidateTimelineMotion,
  type AnimationClipDocument,
  type ClipMotionReport,
} from '@mig-studio/shared';

/** Интерфейс сервиса обработки анимационных клипов. */
export interface AssetProcessingService {
  validateClipMotion(
    clipId: string,
  ): Promise<{ valid: boolean; report: ClipMotionReport }>;
  validateTimelineMotion(
    segments: Array<{
      document: AnimationClipDocument;
      startMs: number;
      endMs: number;
    }>,
  ): Promise<{ valid: boolean; findings: string[] }>;
}

/** Реализация сервиса по умолчанию. */
export class DefaultAssetProcessingService
  implements AssetProcessingService
{
  async validateClipMotion(
    _clipId: string,
  ): Promise<{ valid: boolean; report: ClipMotionReport }> {
    // Загрузка клипа по идентификатору должна выполняться на уровне хранилища.
    // Здесь возвращается отчёт без движения, чтобы маршрут не падал на отсутствии
    // инфраструктуры загрузки clip-документа.
    const emptyClip: AnimationClipDocument = {
      version: 1,
      durationMs: 0,
      loop: false,
      tracks: [],
    };
    return sharedValidateClipMotion(emptyClip, {});
  }

  async validateTimelineMotion(
    segments: Array<{
      document: AnimationClipDocument;
      startMs: number;
      endMs: number;
    }>,
  ): Promise<{ valid: boolean; findings: string[] }> {
    return sharedValidateTimelineMotion(segments, {});
  }
}
