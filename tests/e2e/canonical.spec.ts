/**
 * Браузерный сценарий этапа 8: канонический workflow.
 *
 * Пользователь создаёт версию канонического материала из файла библиотеки,
 * отправляет её на проверку, утверждает и видит историю версий. Проверяется
 * наблюдаемое поведение интерфейса: форма, состояния версий, подтверждение
 * замены и отказ домена. Моки не используются: стенд поднимает настоящий
 * backend с собранным frontend.
 */
import { expect, test } from '@playwright/test';

/** Минимальный корректный PNG: сигнатура плюс пустой блок IEND. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Другое содержимое PNG с отличной контрольной суммой. */
const PNG_BYTES_SECOND = Buffer.concat([PNG_BYTES, Buffer.from([0x00])]);

test.describe('канонический workflow в браузере', () => {
  test('версия создаётся из ассета, проходит проверку и утверждается', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('navigation', { name: 'Разделы студии' })).toBeVisible();
    await expect(page.getByText('Backend на связи')).toBeVisible();

    // Проект.
    await page.getByRole('link', { name: 'Проекты', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Проекты', level: 1 })).toBeVisible();

    const projectName = `Канон ${Date.now()}`;
    await page.getByLabel('Название').fill(projectName);
    await page.getByRole('button', { name: 'Создать проект' }).click();
    await expect(page.getByRole('link', { name: projectName })).toBeVisible();

    await page.getByRole('link', { name: projectName }).click();

    // Персонаж — владелец канонического материала.
    await page.getByRole('link', { name: 'Персонажи', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Персонажи/, level: 1 })).toBeVisible();
    await page.getByLabel('Имя').fill('Мария');
    await page.getByRole('button', { name: 'Создать персонажа' }).click();
    await expect(page.getByText('Мария').first()).toBeVisible();

    // Материал-источник в библиотеке проекта.
    await page.getByRole('link', { name: 'Материалы', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Материалы/, level: 1 })).toBeVisible();

    await page.getByLabel('Файлы').setInputFiles({
      name: 'Ракурс 01.png',
      mimeType: 'image/png',
      buffer: PNG_BYTES,
    });
    await page.getByRole('button', { name: 'Импортировать' }).click();
    await expect(page.getByText('Принято файлов: 1')).toBeVisible();

    // Канонический workflow.
    await page.getByRole('link', { name: 'Канонические', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Канонические материалы/, level: 1 })).toBeVisible();

    await page.getByLabel('Персонаж').selectOption({ label: 'Мария' });
    await page.getByLabel('Материал-источник').selectOption({ label: 'Ракурс 01.png · image/png' });
    await page.getByLabel('Вид материала').selectOption('model_sheet');
    await page.getByRole('button', { name: 'Создать версию' }).click();

    await expect(page.getByText('Версия создана в статусе черновика.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ракурс 01.png' })).toBeVisible();
    await expect(page.getByText('Утверждённой версии нет')).toBeVisible();

    // Отправка на проверку и утверждение.
    await page.getByRole('button', { name: 'На проверку' }).click();
    await expect(page.getByText(/решение принято/)).toBeVisible();

    await page.getByRole('button', { name: 'Утвердить' }).click();
    await expect(page.getByText(/решение принято/)).toBeVisible();

    await expect(page.getByText('Утверждённой версии нет')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Утвердить' })).toHaveCount(0);

    // Файл версии отдаётся по идентификатору версии.
    const contentLink = page.getByRole('link', { name: 'Ракурс 01.png' });
    await expect(contentLink).toHaveAttribute('href', /\/api\/v1\/canonical-assets\/.+\/versions\/.+\/content/u);
  });

  test('замена утверждённого материала требует подтверждения и причины', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Проекты', exact: true }).click();

    const projectName = `Замена канона ${Date.now()}`;
    await page.getByLabel('Название').fill(projectName);
    await page.getByRole('button', { name: 'Создать проект' }).click();
    await expect(page.getByRole('link', { name: projectName })).toBeVisible();
    await page.getByRole('link', { name: projectName }).click();

    await page.getByRole('link', { name: 'Персонажи', exact: true }).click();
    await page.getByLabel('Имя').fill('Мария');
    await page.getByRole('button', { name: 'Создать персонажа' }).click();
    await expect(page.getByText('Мария').first()).toBeVisible();

    await page.getByRole('link', { name: 'Материалы', exact: true }).click();
    await page.getByLabel('Файлы').setInputFiles([
      {
        name: 'Ракурс 01.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
      {
        name: 'Ракурс 02.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES_SECOND,
      },
    ]);
    await page.getByRole('button', { name: 'Импортировать' }).click();
    await expect(page.getByText('Принято файлов: 2')).toBeVisible();

    await page.getByRole('link', { name: 'Канонические', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Канонические материалы/, level: 1 })).toBeVisible();

    await page.getByLabel('Персонаж').selectOption({ label: 'Мария' });
    await page.getByLabel('Материал-источник').selectOption({ label: 'Ракурс 01.png · image/png' });
    await page.getByRole('button', { name: 'Создать версию' }).click();
    await expect(page.getByText('Версия создана в статусе черновика.')).toBeVisible();

    await page.getByRole('button', { name: 'На проверку' }).click();
    await page.getByRole('button', { name: 'Утвердить' }).click();
    await expect(page.getByText('Утверждённой версии нет')).toHaveCount(0);

    // Вторая версия: интерфейс требует подтверждения замены утверждённого
    // материала отдельным диалогом.
    await page.getByLabel('Материал-источник').selectOption({ label: 'Ракурс 02.png · image/png' });
    await page.getByRole('button', { name: 'Создать версию' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Заменить утверждённый канонический материал?');

    // Отмена: версия не создаётся, канон проекта не меняется.
    await dialog.getByRole('button', { name: 'Отмена' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'На проверку' })).toHaveCount(0);

    // С подтверждением версия создаётся, но утверждение без причины отклоняется.
    await page.getByRole('button', { name: 'Создать версию' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Подтвердить замену' }).click();
    await expect(page.getByText('Версия создана в статусе черновика.')).toBeVisible();

    await page.getByRole('button', { name: 'На проверку' }).click();
    await page.getByRole('button', { name: 'Утвердить' }).click();
    await expect(page.getByText('CANONICAL_REPLACEMENT_REASON_REQUIRED')).toBeVisible();

    // С причиной замена выполняется: прежняя версия остаётся в истории.
    await page.getByPlaceholder('Причина решения').fill('Обновлён ракурс');
    await page.getByRole('button', { name: 'Утвердить' }).click();
    await expect(page.getByText('Обновлён ракурс')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ракурс 01.png' })).toBeVisible();
  });
});
