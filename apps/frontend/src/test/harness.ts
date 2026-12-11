/**
 * Общие приспособления для component-тестов frontend.
 *
 * Страницы получают доступ к API через `provide/inject` и читают выбранный
 * проект из Pinia. Приспособление собирает тестовое окружение целиком, чтобы
 * тесты проверяли поведение интерфейса, а не устройство внедрения.
 */
import { createPinia, setActivePinia } from 'pinia';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, type Component } from 'vue';
import { vi } from 'vitest';

import type { ApiClient } from '../shared/api/client';
import { provideApiClient } from '../shared/api/use-api';
import { useStudioStore } from '../shared/state/studio';

/** API-заглушка: методы, которые вызывает страница, и заглушки на остальные. */
export function createApiStub(): ApiClient {
  const stub = new Proxy(
    {},
    {
      get(_target, property: string) {
        return vi.fn(async () => {
          throw new Error(`Метод API «${property}» не подготовлен в тесте.`);
        });
      },
    },
  ) as unknown as ApiClient;

  return stub;
}

/**
 * Собирает компонент с API-заглушкой и активным Pinia.
 *
 * @param component тестируемый компонент
 * @param options подготовленные методы API
 * @param props пропсы компонента
 */
export async function mountWithApi<T extends Component>(
  component: T,
  options: {
    readonly api?: Partial<ApiClient>;
    readonly projectId?: string | null;
    readonly props?: Record<string, unknown>;
  } = {},
): Promise<VueWrapper> {
  const pinia = createPinia();
  setActivePinia(pinia);

  const api = { ...createApiStub(), ...options.api } as ApiClient;

  const host = defineComponent({
    setup() {
      provideApiClient(api);
      const studio = useStudioStore();
      studio.selectProject(options.projectId ?? null);
      return () => h(component, options.props ?? {});
    },
  });

  return mount(host, {
    attachTo: document.body,
    // Компонент маршрутизации в тестах не нужен: ссылки проверяются по
    // адресу, а не по поведению роутера.
    global: { stubs: { RouterLink: true } },
  });
}
