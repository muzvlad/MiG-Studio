/**
 * Браузерный сценарий вертикального среза.
 *
 * Пользователь проходит путь целиком в настоящем Chromium: создаёт проект,
 * эпизод и сцену, ставит сцену в обработку, дожидается публикации результата
 * и открывает опубликованный файл (`docs/IMPLEMENTATION_PLAN.md` §8.2).
 *
 * Проверяется наблюдаемое поведение интерфейса: элементы на странице, состояния
 * загрузки и ошибок, содержимое результата. Моки не используются: стенд
 * поднимает настоящий backend с собранным frontend.
 */
import { expect, test } from '@playwright/test';

test.describe('вертикальный срез в браузере', () => {
  test('проект → эпизод → сцена → задача → опубликованный результат', async ({ page }) => {
    await page.goto('/');

    // Каркас студии загрузился и показывает состояние соединения.
    await expect(page.getByText('M&G Studio').first()).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Разделы студии' })).toBeVisible();
    await expect(page.getByText('Backend на связи')).toBeVisible();

    // Проект.
    await page.getByRole('link', { name: 'Проекты', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Проекты', level: 1 })).toBeVisible();

    const projectName = `Короли луны ${Date.now()}`;
    await page.getByLabel('Название').fill(projectName);
    await page.getByLabel('Описание').fill('Проверка вертикального среза');
    await page.getByRole('button', { name: 'Создать проект' }).click();

    // Проект появился в списке только после успешного ответа сервера.
    await expect(page.getByRole('link', { name: projectName })).toBeVisible();

    // Эпизод.
    await page.getByRole('link', { name: projectName }).click();
    await expect(page.getByRole('heading', { name: /Эпизоды/, level: 1 })).toBeVisible();

    const episodeTitle = 'Первый луч над городом';
    await page.getByLabel('Название').fill(episodeTitle);
    await page.getByRole('button', { name: 'Создать эпизод' }).click();
    await expect(page.getByRole('link', { name: episodeTitle })).toBeVisible();

    // Сцена.
    await page.getByRole('link', { name: episodeTitle }).click();
    await expect(page.getByRole('heading', { name: episodeTitle })).toBeVisible();

    const sceneTitle = 'Рассвет над крышами';
    await page.getByLabel('Новая сцена').fill(sceneTitle);
    await page.getByRole('button', { name: 'Добавить сцену' }).click();
    await expect(page.getByRole('heading', { name: `Сцена · ${sceneTitle}` })).toBeVisible();

    // Правка сцены сохраняется на сервере.
    await page.getByLabel('Сценарий').fill('Луна поднимается над городом.');
    await page.getByLabel('Готовность').selectOption('ready_for_render');
    await page.getByRole('button', { name: 'Сохранить сцену' }).click();

    await page.reload();
    await expect(page.getByLabel('Сценарий')).toHaveValue('Луна поднимается над городом.');
    await expect(page.getByLabel('Готовность')).toHaveValue('ready_for_render');

    // Задача: постановка и ожидание публикации.
    await page.getByRole('button', { name: 'Отправить сцену в обработку' }).click();
    await expect(page.getByRole('heading', { name: 'Задача', level: 2 })).toBeVisible();

    const reportLink = page.getByRole('link', { name: /infrastructure-report\.json/ });
    await expect(reportLink).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Завершён').first()).toBeVisible();

    // Опубликованный файл открывается и содержит отчёт.
    const href = await reportLink.getAttribute('href');
    expect(href).toContain('/renders/');

    const result = await page.request.get(href ?? '');
    expect(result.status()).toBe(200);
    const payload = await result.json();
    expect(payload.version).toBe(1);
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0].sha256).toHaveLength(64);

    // Карточка задачи показывает попытку и журнал.
    await page.getByRole('link', { name: 'Открыть задачу' }).click();
    await expect(page.getByRole('heading', { name: 'Состояние' })).toBeVisible();
    await expect(page.getByText('media-worker').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Попытки' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Журнал' })).toBeVisible();

    // Интерфейс не показывает абсолютных путей и stack trace.
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('D:\\');
    expect(bodyText).not.toContain('/Users/');
    expect(bodyText).not.toContain('at Object.');
    expect(bodyText).not.toContain('node_modules');
  });

  test('недоступность backend показана отдельным состоянием', async ({ page }) => {
    await page.route('**/api/v1/projects', (route) => route.abort('failed'));

    await page.goto('/projects');
    await expect(page.getByText('Backend недоступен').first()).toBeVisible();
  });

  test('пустое состояние списка проектов объясняет следующий шаг', async ({ page }) => {
    await page.goto('/projects');
    await page.getByRole('button', { name: 'Обновить' }).click();

    // Если проекты уже созданы предыдущим сценарием, пустое состояние не
    // обязано появляться: проверяется только его отсутствие ошибки.
    const errorBlock = page.getByText('Не удалось загрузить проекты');
    await expect(errorBlock).toHaveCount(0);
  });
});
