/**
 * Контракты интеграционного слоя.
 *
 * Домашний пакет (ADR-002, план §4.5): абстракт и не использует внешних
 * сервисов напрямую. Реализации проверяют наличие инструмента и его
 * доступность, но не вызывают тяжёлые операции при старте приложения.
 */
import type { Brand, IntegrationKind, IntegrationStatus } from '@mig-studio/shared';

export type IntegrationId = Brand<string, 'IntegrationId'>;

export interface IntegrationDescriptor {
  readonly key: string;
  readonly id: IntegrationId;
  readonly label: string;
  readonly kind: IntegrationKind;
}

export interface IntegrationLicenseSummary {
  /** Классификация лицензии/условий использования. */
  readonly kind: 'local-only' | 'review-required' | 'not-reviewed';
  readonly note?: string;
}

export interface IntegrationProbeResult {
  readonly status: IntegrationStatus;
  readonly version?: string | null;
  readonly message?: string | null;
  /** Безопасные диагностические детали без абсолютных путей и секретов. */
  readonly details?: Readonly<Record<string, unknown>>;
  readonly licenseSummary?: IntegrationLicenseSummary;
}

/**
 * Базовый интерфейс интеграции: описание и проверка доступности.
 *
 * `probe()` не запускает тяжёлых операций и не сканирует сеть — только
 * проверяет наличие необходимых исполняемых файлов / локальный endpoint.
 */
export interface IntegrationAdapter {
  readonly descriptor: IntegrationDescriptor;
  probe(): Promise<IntegrationProbeResult>;
}

export interface AiProviderAdapter extends IntegrationAdapter {
  readonly kind: 'ai-provider';
}

export interface TtsProviderAdapter extends IntegrationAdapter {
  readonly kind: 'tts-provider';
}

export interface AnimationAdapter extends IntegrationAdapter {
  readonly kind: 'animation';
}

export interface RenderAdapter extends IntegrationAdapter {
  readonly kind: 'render';
}

export interface MediaProcessingAdapter extends IntegrationAdapter {
  readonly kind: 'media-processing';
}

/**
 * Код ошибки постановки render job при отсутствии renderer'а (ADR-031).
 *
 * Renderer устанавливается отдельно и не обязан входить в root npm workspaces,
 * поэтому его отсутствие — штатный негативный кейс, а не общая ошибка системы.
 */
export const RENDER_ADAPTER_UNAVAILABLE = 'RENDER_ADAPTER_UNAVAILABLE';
