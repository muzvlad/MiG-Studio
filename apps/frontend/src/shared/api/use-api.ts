/**
 * Доступ к API client из компонентов.
 *
 * Клиент создаётся один раз в точке входа и передаётся через provide/inject:
 * компоненты не создают собственный клиент и не знают базовый URL.
 */
import { inject, provide, type InjectionKey } from 'vue';

import type { ApiClient } from './client';

const API_CLIENT_KEY: InjectionKey<ApiClient> = Symbol('mig-studio.api-client');

/** Регистрирует клиент API для дерева компонентов. */
export function provideApiClient(client: ApiClient): void {
  provide(API_CLIENT_KEY, client);
}

/** Возвращает клиент API, зарегистрированный точкой входа. */
export function useStudioApi(): ApiClient {
  const client = inject(API_CLIENT_KEY);
  if (client === undefined) {
    throw new Error('API client не зарегистрирован: проверьте точку входа приложения');
  }
  return client;
}