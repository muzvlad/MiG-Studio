/**
 * Загрузка серверных данных страницы.
 *
 * Композиция повторяется на всех страницах: загрузка, пустой результат,
 * доменная ошибка и недоступность backend. Помощник скрывает повторение, но
 * не владение состоянием: данные остаются у вызывающей страницы (§5.3).
 */
import { onScopeDispose, ref, shallowRef, type Ref } from 'vue';

import { ApiError, BACKEND_UNAVAILABLE_CODE, toApiError } from './errors';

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
      if (isAbort(caught)) {
        return;
      }
      const apiError = toApiError(caught);
      error.value = apiError;
      state.value = apiError.code === BACKEND_UNAVAILABLE_CODE ? 'offline' : 'error';
    }
  }

  onScopeDispose(() => {
    controller?.abort();
  });

  return { state, error, data, reload };
}

/** Проверяет, что запрос был отменён самим приложением. */
function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
