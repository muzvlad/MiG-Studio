/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Базовый URL API backend.
   *
   * Пустое значение означает same-origin: запрос уходит на `/api/v1/...` текущего
   * origin. В dev-режиме Vite проксирует `/api` на backend, в production сборку
   * отдаёт сам backend.
   */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
