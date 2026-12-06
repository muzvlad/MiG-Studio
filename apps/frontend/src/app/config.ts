/**
 * Конфигурация frontend.
 *
 * Базовый URL API задаётся переменной `VITE_API_BASE_URL` на этапе сборки.
 * Пустое значение означает same-origin: запрос уходит на `/api/v1/...` текущего
 * origin — в dev-режиме Vite проксирует его на backend, в production сборку
 * отдаёт сам backend.
 */
export const apiBaseUrl: string = import.meta.env.VITE_API_BASE_URL ?? '';
