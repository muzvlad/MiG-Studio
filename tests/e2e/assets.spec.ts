/**
 * Браузерный сценарий этапа 7: материалы и карантин.
 *
 * Пользователь импортирует файл в библиотеку проекта, открывает карточку
 * материала, удаляет его и возвращает из карантина. Проверяется наблюдаемое
 * поведение интерфейса: элементы на странице, состояния загрузки, содержимое
 * карточки и журнал карантина. Моки не используются: стенд поднимает
 * настоящий backend с собранным frontend.
 */
import { expect, test } from '@playwright/test';

/** Минимальный корректный PNG: сигнатура плюс пустой блок IEND. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

test.describe('материалы и карантин в браузере', () => {
  test('импорт, карточка, удаление в карантин и возврат', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('navigation', { name: 'Разделы студии' })).toBeVisible();
    await expect(page.getByText('Backend на связи')).toBeVisible();

    // Проект.
    await page.getByRole('link', { name: 'Проекты', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Проекты', level: 1 })).toBeVisible();

    const projectName = `Материалы ${Date.now()}`;
    await page.getByLabel('Название').fill(projectName);
    await page.getByRole('button', { name: 'Создать проект' }).click();
    await expect(page.getByRole('link', { name: projectName })).toBeVisible();

    await page.getByRole('link', { name: projectName }).click();

    // Библиотека материалов.
    await page.getByRole('link', { name: 'Материалы', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Материалы/, level: 1 })).toBeVisible();

    await page.getByLabel('Файлы').setInputFiles({
      name: 'Кадр 01.png',
      mimeType: 'image/png',
      buffer: PNG_BYTES,
    });
    // Поле категории в форме импорта: в панели библиотеки такой же фильтр,
    // поэтому локатор ограничен панелью импорта.
    const importPanel = page.locator('.studio-panel').first();
    await importPanel.getByLabel('Категория').selectOption('backgrounds');
    await page.getByRole('button', { name: 'Импортировать' }).click();

    await expect(page.getByText('Принято файлов: 1')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Кадр 01.png' })).toBeVisible();

    // Карточка материала: MIME определяется по содержимому.
    await page.getByRole('link', { name: 'Кадр 01.png' }).click();
    await expect(page.getByRole('heading', { name: 'Кадр 01.png', level: 1 })).toBeVisible();
    await expect(page.getByText('image/png')).toBeVisible();
    await expect(page.locator('.asset__image')).toBeVisible();

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('D:\\');
    expect(bodyText).not.toContain('/Users/');
    expect(bodyText).not.toContain('node_modules');

    // Удаление переносит файл в карантин.
    await page.getByRole('button', { name: 'Удалить в карантин' }).click();
    await expect(page.getByText(/перемещён в карантин/)).toBeVisible();

    // Журнал карантина показывает операцию и её состав.
    await page.getByRole('link', { name: 'Карантин', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Карантин', level: 1 })).toBeVisible();
    await expect(page.getByText('Кадр 01.png').first()).toBeVisible();

    await page.getByRole('button', { name: 'Состав' }).click();
    await expect(page.getByRole('heading', { name: 'Состав операции' })).toBeVisible();
    await expect(page.getByText('Кадр 01.png').first()).toBeVisible();

    // Возврат восстанавливает материал.
    await page.getByRole('button', { name: 'Вернуть' }).click();
    await expect(page.getByText('Операция восстановлена')).toBeVisible();

    await page.getByRole('link', { name: 'Материалы', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Кадр 01.png' })).toBeVisible();
  });

  test('отказ импорта показан как доменная ошибка', async ({ page }) => {
    await page.goto('/projects');
    await page.getByRole('link', { name: 'Проекты', exact: true }).click();

    const projectName = `Отказ импорта ${Date.now()}`;
    await page.getByLabel('Название').fill(projectName);
    await page.getByRole('button', { name: 'Создать проект' }).click();
    await expect(page.getByRole('link', { name: projectName })).toBeVisible();

    await page.getByRole('link', { name: projectName }).click();
    await page.getByRole('link', { name: 'Материалы', exact: true }).click();

    // Содержимое не соответствует расширению: сервер отклоняет файл.
    await page.getByLabel('Файлы').setInputFiles({
      name: 'Не картинка.png',
      mimeType: 'image/png',
      buffer: Buffer.from('это не png'),
    });
    await page.getByRole('button', { name: 'Импортировать' }).click();

    await expect(page.getByText('ASSET_TYPE_MISMATCH')).toBeVisible();
  });
});
