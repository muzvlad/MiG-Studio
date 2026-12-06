/**
 * Контракты адаптеров внешних инструментов.
 *
 * Граница пакета (ADR-002, план §4.5): контракт не содержит командных строк
 * конкретных инструментов и не запускает процессы. Реализации адаптеров
 * появляются на этапе Automation (этап 9), а отсутствие optional-инструмента
 * выражается статусом, а не падением startup.
 */
import type { Brand } from '@mig-studio/shared';

export type IntegrationId = Brand<string, 'IntegrationId'>;

/** Статусы интеграции из `docs/ARCHITECTURE.md` §10.6. */
export const INTEGRATION_STATUSES = ['available', 'missing', 'misconfigured', 'unknown'] as const;

export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export interface IntegrationDescriptor {
  readonly id: IntegrationId;
  readonly label: string;
}

export interface IntegrationProbeResult {
  readonly status: IntegrationStatus;
  readonly message?: string;
}

/**
 * Базовый контракт адаптера: описание интеграции и проверка её доступности.
 *
 * `probe()` не запускает тяжёлых операций и не сканирует сеть — только
 * проверяет наличие и пригодность инструмента.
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
 * Код отказа постановки render job при отсутствии renderer'а (ADR-031).
 *
 * Renderer устанавливается отдельно и не входит в root npm workspaces,
 * поэтому его отсутствие — штатная ситуация, а не ошибка установки.
 */
export const RENDER_ADAPTER_UNAVAILABLE = 'RENDER_ADAPTER_UNAVAILABLE';
