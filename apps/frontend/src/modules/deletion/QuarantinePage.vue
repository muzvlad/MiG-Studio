<script setup lang="ts">
/**
 * Журнал карантина.
 *
 * Удаление в студии обратимо: файлы не стираются, а переносятся в карантин, а
 * операция остаётся в журнале до решения оператора. Здесь операцию можно
 * вернуть (файлы и метаданные восстанавливаются) или удалить окончательно.
 *
 * Срок хранения не подтверждён владельцем, поэтому плановая очистка по
 * умолчанию ничего не удаляет: интерфейс сообщает об этом прямо.
 */
import { onMounted, ref } from 'vue';
import type {
  DeletionCleanupResponse,
  DeletionOperationDetailResponse,
  DeletionOperationResponse,
} from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import StateMessage from '../../shared/ui/StateMessage.vue';

/** Подписи состояний операции удаления. */
const STATE_LABELS: Readonly<Record<string, string>> = {
  prepared: 'Подготовлена',
  moving: 'Перенос файлов',
  metadata_deleted: 'Ожидает решения',
  restoring: 'Восстановление',
  deleting: 'Удаление',
  completed: 'Завершена',
  restored: 'Восстановлена',
  aborted: 'Прервана',
};

/** Подписи типов удалённой сущности. */
const ENTITY_TYPE_LABELS: Readonly<Record<string, string>> = {
  asset: 'Материал',
  scene: 'Сцена',
  episode: 'Эпизод',
};

const api = useStudioApi();

const operations = useResource<DeletionOperationResponse[]>({
  loader: (signal) => api.listDeletionOperations(signal),
  isEmpty: (value) => value.length === 0,
});

const { state: operationsState, error: operationsError, data: operationsData } = operations;

const selected = ref<DeletionOperationDetailResponse | null>(null);
const busyOperationId = ref<string | null>(null);
const actionError = ref<ApiError | null>(null);
const notice = ref<string>('');
const cleanupNotice = ref<string>('');

/** Открывает детали операции. */
async function openOperation(operationId: string): Promise<void> {
  actionError.value = null;
  try {
    selected.value = await api.getDeletionOperation(operationId);
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  }
}

/** Возвращает удалённую сущность из карантина. */
async function restore(operationId: string): Promise<void> {
  busyOperationId.value = operationId;
  actionError.value = null;
  notice.value = '';

  try {
    const response = await api.restoreDeletionOperation(operationId);
    notice.value =
      response.outcome === 'restored'
        ? 'Операция восстановлена: файлы и метаданные вернулись.'
        : 'Операция завершена.';
    selected.value = null;
    await operations.reload();
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    busyOperationId.value = null;
  }
}

/** Окончательно удаляет payload операции. */
async function purge(operationId: string): Promise<void> {
  busyOperationId.value = operationId;
  actionError.value = null;
  notice.value = '';

  try {
    await api.purgeDeletionOperation(operationId);
    notice.value = 'Файлы операции удалены без возможности восстановления.';
    selected.value = null;
    await operations.reload();
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    busyOperationId.value = null;
  }
}

/** Запускает плановую очистку карантина. */
async function cleanup(): Promise<void> {
  busyOperationId.value = null;
  actionError.value = null;
  cleanupNotice.value = '';

  try {
    const response = await api.cleanupDeletionOperations();
    cleanupNotice.value = describeCleanup(response);
    await operations.reload();
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  }
}

/**
 * Описывает результат плановой очистки.
 *
 * Ошибка одной операции не останавливает очистку остальных, поэтому отчёт
 * показывает не только число очищенных операций, но и то, что не удалось.
 */
function describeCleanup(response: DeletionCleanupResponse): string {
  if (!response.retentionPolicyConfigured) {
    return 'Срок хранения не настроен: очистка ничего не удалила. Карантин растёт без ограничений.';
  }

  const parts = [`Очищено операций: ${response.processedOperationIds.length}.`];
  if (response.failedOperationIds.length > 0) {
    parts.push(`С ошибкой: ${response.failedOperationIds.length}.`);
  }
  if (response.skippedOperationIds.length > 0) {
    parts.push(`Пропущено до истечения срока: ${response.skippedOperationIds.length}.`);
  }
  return parts.join(' ');
}

function reload(): void {
  void operations.reload();
}

/** Возвращает русскую подпись состояния операции. */
function stateLabel(value: string): string {
  return STATE_LABELS[value] ?? value;
}

/**
 * Показывает ли действие восстановления.
 *
 * Восстановление доступно для операции, ожидающей решения, и для прерванного
 * восстановления: повторный запрос продолжает его, а не отказывает.
 */
function canRestore(operation: DeletionOperationResponse): boolean {
  return operation.state === 'metadata_deleted' || operation.state === 'restoring';
}

/**
 * Показывает ли действие окончательной очистки.
 *
 * Очистка доступна для операции, ожидающей решения, для прерванной очистки и
 * для прерванного удаления, оставившего содержимое в карантине: это явное
 * решение пользователя по оставшимся байтам.
 */
function canPurge(operation: DeletionOperationResponse): boolean {
  return (
    operation.state === 'metadata_deleted' ||
    operation.state === 'deleting' ||
    operation.state === 'aborted'
  );
}

/** Возвращает русскую подпись типа удалённой сущности. */
function entityTypeLabel(value: string): string {
  return ENTITY_TYPE_LABELS[value] ?? value;
}

onMounted(reload);
</script>

<template>
  <section class="quarantine">
    <header class="quarantine__header">
      <h1 class="quarantine__title">Карантин</h1>
      <p class="quarantine__lead">
        Удалённые материалы не уничтожаются сразу: файлы переносятся в карантин и ждут решения
        оператора. Возврат возвращает и файлы, и метаданные.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Операции удаления</h2>
        <div class="quarantine__header-actions">
          <button class="studio-button" type="button" @click="reload">Обновить</button>
          <button class="studio-button" type="button" @click="cleanup">Плановая очистка</button>
        </div>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="operationsState === 'loading'"
          state="loading"
          title="Загружаю карантин"
          detail="Читаю журнал операций удаления."
        />
        <StateMessage
          v-else-if="operationsState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="operationsError"
        />
        <StateMessage
          v-else-if="operationsState === 'error'"
          state="error"
          title="Не удалось загрузить карантин"
          :detail="operationsError?.message ?? ''"
          :error="operationsError"
        />
        <StateMessage
          v-else-if="operationsState === 'empty'"
          state="empty"
          title="Карантин пуст"
          detail="Удалённые материалы появятся здесь сразу после удаления."
        />

        <ul v-else class="studio-sheet">
          <li v-for="operation in operationsData ?? []" :key="operation.id" class="studio-sheet__row">
            <span class="studio-sheet__index">{{ operation.scope === 'file' ? '1' : 'N' }}</span>
            <div>
              <p class="studio-sheet__title">
                {{ operation.entityLabel }}
              </p>
              <p class="studio-sheet__meta quarantine__row-meta">
                {{ entityTypeLabel(operation.entityType) }} · {{ operation.manifestEntryCount }} файлов ·
                {{ operation.totalBytes }} Б · {{ operation.quarantineRootPath }}
              </p>
            </div>
            <div class="quarantine__row-actions">
              <span class="quarantine__state" :data-state="operation.state">
                {{ stateLabel(operation.state) }}
              </span>
              <button class="studio-button" type="button" @click="openOperation(operation.id)">
                Состав
              </button>
              <button
                v-if="canRestore(operation)"
                class="studio-button studio-button--primary"
                type="button"
                :disabled="busyOperationId === operation.id"
                @click="restore(operation.id)"
              >
                Вернуть
              </button>
              <button
                v-if="canPurge(operation)"
                class="studio-button studio-button--danger"
                type="button"
                :disabled="busyOperationId === operation.id"
                @click="purge(operation.id)"
              >
                Удалить окончательно
              </button>
            </div>
          </li>
        </ul>

        <p v-if="cleanupNotice !== ''" class="quarantine__notice">{{ cleanupNotice }}</p>

        <p v-if="notice !== ''" class="quarantine__notice">{{ notice }}</p>

        <p v-if="actionError !== null" class="studio-error">
          {{ actionError.message }}
          <span class="studio-error__code">{{ actionError.code }}</span>
        </p>
      </div>
    </div>

    <div v-if="selected !== null" class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Состав операции</h2>
        <button class="studio-button" type="button" @click="selected = null">Закрыть</button>
      </div>
      <div class="studio-panel__body">
        <p class="studio-sheet__meta quarantine__row-meta">
          {{ selected.rootPath }} → {{ selected.quarantineRootPath }}
        </p>
        <ul class="quarantine__manifest">
          <li v-for="entry in selected.manifest" :key="entry.relativePath" class="quarantine__entry">
            <span class="studio-mono">{{ entry.relativePath }}</span>
            <span class="studio-mono quarantine__entry-meta">
              {{ entry.sizeBytes }} Б · {{ entry.moveState }} · {{ entry.checksumSha256.slice(0, 12) }}
            </span>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.quarantine {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.quarantine__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.quarantine__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.quarantine__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.quarantine__header-actions {
  display: flex;
  gap: var(--space-3);
}

.quarantine__row-meta {
  text-align: left;
  overflow-wrap: anywhere;
}

.quarantine__row-actions {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.quarantine__state {
  font-size: 0.8125rem;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.quarantine__state[data-state='metadata_deleted'] {
  color: var(--color-accent);
}

.quarantine__state[data-state='aborted'] {
  color: var(--color-fail);
}

.quarantine__notice {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
}

.quarantine__manifest {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.quarantine__entry {
  display: flex;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-2) var(--space-3);
  background: var(--color-panel-raised);
  border-radius: var(--radius-sm);
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}

.quarantine__entry-meta {
  color: var(--color-text-muted);
  white-space: nowrap;
}
</style>
