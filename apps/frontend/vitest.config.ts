import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

/**
 * Конфигурация component-тестов frontend.
 *
 * Отдельный конфиг от `vite.config.ts`: сборка приложения не должна тянуть
 * тестовые зависимости, а тесты не должны пересобирать production-конфиг.
 * Окружение `jsdom` даёт DOM для `@vue/test-utils` (ADR-015).
 */
export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    globals: false,
    restoreMocks: true,
  },
});
