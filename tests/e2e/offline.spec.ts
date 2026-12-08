/**
 * Offline smoke: сценарий среза при заблокированной внешней сети.
 *
 * Студия локальная: весь её трафик — loopback. Проверка имитирует окружение с
 * закрытым внешним интернетом и убеждается, что путь производства по-прежнему
 * работает: разрешены только адреса loopback, всё остальное блокируется.
 *
 * Блокировка выполняется на уровне маршрутизации Playwright: это настоящее
 * ограничение сети для страницы, а не подмена ответа сервера.
 */
import { expect, test } from '@playwright/test';

test.describe('offline smoke', () => {
  test('сценарий производства работает при заблокированной внешней сети', async ({ page }) => {
    // Внешняя сеть закрыта: разрешены только loopback-адреса.
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const isLoopback = ['127.0.0.1', 'localhost', '::1'].includes(url.hostname);
      if (isLoopback) {
        await route.continue();
        return;
      }
      await route.abort('internetdisconnected');
    });

    await page.goto('/');

    await expect(page.getByText('Backend на связи')).toBeVisible();

    // Проект.
    await page.getByRole('link', { name: 'Проекты', exact: true }).click();
    const projectName = `Оффлайн ${Date.now()}`;
    await page.getByLabel('Название').fill(projectName);
    await page.getByRole('button', { name: 'Создать проект' }).click();
    await expect(page.getByRole('link', { name: projectName })).toBeVisible();

    // Эпизод и сцена.
    await page.getByRole('link', { name: projectName }).click();
    await expect(page.getByRole('heading', { name: /Эпизоды/, level: 1 })).toBeVisible();

    const episodeTitle = 'Эпизод без сети';
    await page.getByLabel('Название').fill(episodeTitle);
    await page.getByRole('button', { name: 'Создать эпизод' }).click();
    await expect(page.getByRole('link', { name: episodeTitle })).toBeVisible();
    await page.getByRole('link', { name: episodeTitle }).click();
    await expect(page.getByRole('heading', { name: episodeTitle, level: 1 })).toBeVisible();

    const sceneTitle = 'Сцена без сети';
    await page.getByLabel('Новая сцена').fill(sceneTitle);
    await page.getByRole('button', { name: 'Добавить сцену' }).click();
    await expect(page.getByRole('heading', { name: `Сцена · ${sceneTitle}` })).toBeVisible();

    // Задача выполняется и публикует результат без внешней сети.
    await page.getByRole('button', { name: 'Отправить сцену в обработку' }).click();
    const reportLink = page.getByRole('link', { name: /infrastructure-report\.json/ });
    await expect(reportLink).toBeVisible({ timeout: 30_000 });
  });
});
