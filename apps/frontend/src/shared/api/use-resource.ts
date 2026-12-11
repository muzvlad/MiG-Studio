/**
 * Загрузка серверных данных страницы.
 *
 * Композиция повторяется на всех страницах: загрузка, пустой результат,
 * доменная ошибка и недоступность backend. Помощник скрывает повторение, но
 * не владение состоянием: данные остаются у вызывающей страницы (§5.3).
 *
 * Отмена запроса не считается отказом: она переводит блок в состояние
 * «загрузка», а не в «ошибка» (ADR-059).
 */
import { onScopeDispose, ref, shallowRef, type Ref } from 'vue';

import { ApiError, BACKEND_UNAVAILABLE_CODE, REQUEST_ABORTED_CODE, toApiError } from './errors';

/** Состояние загруженного блока. */
export type ResourceState = 'loading' | 'ready' | 'empty' | 'error' | 'offline';

/** Загруженный блок данных. */
export interface Resource<T> {
  /** Текущее состояние блока. */
  readonly state: Ref<ResourceState>;
  /** Ошибка последней загрузки. */
  readonly error: Ref<ApiError | null>;
  /** Загруженные данные. */
  readonly data: Ref<T | null>;
  /** Повторяет загрузку. */
  reload(): Promise<void>;
}

/** Опции загрузки блока данных. */
export interface ResourceOptions<T> {
  /** Загрузка данных; получает сигнал отмены предыдущей загрузки. */
  readonly loader: (signal: AbortSignal) => Promise<T>;
  /** Проверка пустого результата. */
  readonly isEmpty?: (value: T) => boolean;
}

/**
 * Создаёт загружаемый блок данных.
 *
 * Данные хранятся в `shallowRef`: страница заменяет блок целиком после ответа
 * сервера, а глубокая реактивность внутри ответа не нужна.
 */
export function useResource<T>(options: ResourceOptions<T>): Resource<T> {
  const state = ref<ResourceState>('loading');
  const error = shallowRef<ApiError | null>(null);
  const data = shallowRef<T | null>(null);
  let controller: AbortController | null = null;

  async function reload(): Promise<void> {
    controller?.abort();
    controller = new AbortController();
    state.value = 'loading';
    error.value = null;

    try {
      const value = await options.loader(controller.signal);
      data.value = value;
      state.value = options.isEmpty?.(value) === true ? 'empty' : 'ready';
    } catch (caught: unknown) {
      const apiError = toApiError(caught);
      if (apiError.code === REQUEST_ABORTED_CODE) {
        // Отмена — не отказ: состояние блока не меняется.
        return;
      }
      error.value = apiError;
      state.value = apiError.code === BACKEND_UNAVAILABLE_CODE ? 'offline' : 'error';
    }
  }

  onScopeDispose(() => {
    controller?.abort();
  });

  return { state, error, data, reload };
}
