/**
 * Постраничный журнал задачи.
 *
 * Журнал растёт построчно, поэтому страница читает последние записи
 * отдельным запросом, а историю подгружает по курсору `before`. Опрос журнала
 * идёт реже опроса состояния задачи: журнал меняется медленнее (ADR-059).
 */
import { ref, type Ref } from 'vue';
import type { JobLogListResponse, JobLogResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { ApiError, toApiError } from '../../shared/api/errors';

/** Число записей журнала в одной странице. */
export const JOB_LOG_PAGE_SIZE = 200;

/** Постраничный журнал задачи. */
export interface JobLogs {
  /** Записи журнала, старые — первыми. */
  readonly logs: Ref<JobLogResponse[]>;
  /** Есть ли история за пределами загруженного журнала. */
  readonly hasMore: Ref<boolean>;
  /** Идёт ли чтение журнала. */
  readonly loading: Ref<boolean>;
  /** Ошибка последнего чтения журнала. */
  readonly error: Ref<ApiError | null>;
  /** Перечитывает последнюю страницу журнала. */
  refresh(): Promise<void>;
  /** Подгружает предыдущую страницу журнала. */
  loadMore(): Promise<void>;
  /** Читает журнал целиком, постранично. */
  loadAll(): Promise<void>;
}

/**
 * Создаёт постраничный журнал задачи.
 *
 * @param getJobId идентификатор задачи: страница может сменить задачу, не
 * пересоздавая журнал.
 */
export function useJobLogs(getJobId: () => string): JobLogs {
  const api = useStudioApi();
  const logs = ref<JobLogResponse[]>([]);
  const hasMore = ref(false);
  const loading = ref(false);
  const error = ref<ApiError | null>(null);
  /** Курсор истории: идентификатор самой старой загруженной записи. */
  let cursor: number | null = null;

  async function fetchPage(before: number | null): Promise<JobLogListResponse> {
    return api.listJobLogs(getJobId(), {
      limit: JOB_LOG_PAGE_SIZE,
      ...(before === null ? {} : { before }),
    });
  }

  async function refresh(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const page = await fetchPage(null);
      logs.value = page.items;
      hasMore.value = page.hasMore;
      cursor = page.nextBefore;
    } catch (caught: unknown) {
      error.value = toApiError(caught);
    } finally {
      loading.value = false;
    }
  }

  async function loadMore(): Promise<void> {
    if (cursor === null || loading.value) {
      return;
    }
    loading.value = true;
    error.value = null;
    try {
      const page = await fetchPage(cursor);
      logs.value = [...page.items, ...logs.value];
      hasMore.value = page.hasMore;
      cursor = page.nextBefore;
    } catch (caught: unknown) {
      error.value = toApiError(caught);
    } finally {
      loading.value = false;
    }
  }

  async function loadAll(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      let page = await fetchPage(null);
      const collected = [...page.items];
      while (page.hasMore && page.nextBefore !== null) {
        page = await fetchPage(page.nextBefore);
        collected.unshift(...page.items);
      }
      logs.value = collected;
      hasMore.value = false;
      cursor = null;
    } catch (caught: unknown) {
      error.value = toApiError(caught);
    } finally {
      loading.value = false;
    }
  }

  return { logs, hasMore, loading, error, refresh, loadMore, loadAll };
}
