/**
 * Браузерный сценарий этапа 12: постановка сцены и рендер.
 *
 * Пользователь открывает страницу эпизода, выбирает сцену, добавляет слой из
 * библиотеки материалов, сохраняет постановку и запускает рендер. В интерфейсе
 * появляется настоящий MP4, который открывается по адресу результата.
 *
 * Проверяется наблюдаемое поведение интерфейса: элементы страницы, состояния
 * загрузки, сохранённая композиция и опубликованный файл. Моки не используются:
 * стенд поднимает настоящий backend с собранным frontend и локальным FFmpeg.
 */
import { expect, test } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';

/**
 * Собирает настоящий PNG заданного размера и цвета.
 *
 * Импортировать надо изображение, которое FFmpeg действительно декодирует:
 * повреждённый PNG заставляет кодировщик читать кадр бесконечно, и проверка
 * рендера прошла бы на пустом кадре.
 */
function createPng(width: number, height: number, color: { r: number; g: number; b: number }): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8);
  ihdr.writeUInt8(2, 9);
  ihdr.writeUInt8(0, 10);
  ihdr.writeUInt8(0, 11);
  ihdr.writeUInt8(0, 12);

  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const pixel = rowStart + 1 + x * 3;
      raw[pixel] = color.r;
      raw[pixel + 1] = color.g;
      raw[pixel + 2] = color.b;
    }
  }

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Собирает PNG-чанк с длиной и контрольной суммой. */
function pngChunk(type: string, body: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, body])) >>> 0, 0);
  return Buffer.concat([length, typeBytes, body, checksum]);
}

/** Фон сцены: настоящее изображение 64×36. */
const PNG_BYTES = createPng(64, 36, { r: 32, g: 56, b: 104 });

/**
 * Собирает настоящий PCM WAV-файл.
 *
 * Сигнал синтезируется как сумма синусов, файл имеет корректный заголовок
 * RIFF/WAVE: его читает и FFmpeg, и измеритель длительности backend'а.
 */
function createWav(seconds: number, sampleRate = 22_050, frequency = 440): Buffer {
  const samples = Math.round(seconds * sampleRate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let index = 0; index < samples; index += 1) {
    const t = index / sampleRate;
    const envelope = Math.min(1, t * 8, (seconds - t) * 8);
    const value = Math.sin(2 * Math.PI * frequency * t) * 0.35 * envelope;
    buffer.writeInt16LE(Math.round(value * 32_767), 44 + index * 2);
  }

  return buffer;
}

/** Реплика: настоящая аудиодорожка длительностью в одну секунду. */
const WAV_BYTES = createWav(1);

test.describe('постановка сцены и рендер в браузере', () => {
  // Рендер собирает настоящий MP4 через FFmpeg: времени стенда на сборку
  // кадра в 1080p нужно больше, чем на остальные сценарии.
  test.setTimeout(180_000);

  test('сцена получает слои, реплику и настоящий MP4', async ({ page }) => {
    await page.goto('/');

    // Проект.
    await page.getByRole('link', { name: 'Проекты', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Проекты', level: 1 })).toBeVisible();

    const projectName = `Постановка ${Date.now()}`;
    await page.getByLabel('Название').fill(projectName);
    await page.getByRole('button', { name: 'Создать проект' }).click();
    await expect(page.getByRole('link', { name: projectName })).toBeVisible();

    // Страница проекта — это страница эпизодов.
    await page.getByRole('link', { name: projectName }).click();
    await expect(page.getByRole('heading', { name: /Эпизоды/, level: 1 })).toBeVisible();

    // Материал для фона: импорт идёт через Asset Manager, чтобы слой ссылался
    // на настоящий ассет, а не на выдуманный идентификатор. Импорт выполняется
    // до появления блока постановки, чтобы список материалов был актуальным.
    const projectId = await readProjectId(page);
    const imported = await page.request.post(
      `/api/v1/projects/${projectId}/assets/import?category=backgrounds`,
      {
        headers: { 'x-mig-request': '1' },
        multipart: {
          file: {
            name: 'Фон сцены.png',
            mimeType: 'image/png',
            buffer: PNG_BYTES,
          },
        },
      },
    );
    expect(imported.status()).toBe(201);
    const importedBody = (await imported.json()) as {
      readonly items: readonly { readonly asset: { readonly id: string } }[];
    };
    const assetId = importedBody.items[0]?.asset.id ?? '';
    expect(assetId).not.toBe('');

    // Аудиодорожка реплики импортируется вручную: это альтернатива локальному
    // синтезу, и сцена принимает оба источника одинаково.
    const audio = await page.request.post(
      `/api/v1/projects/${projectId}/assets/import?category=audio`,
      {
        headers: { 'x-mig-request': '1' },
        multipart: {
          file: {
            name: 'Реплика.wav',
            mimeType: 'audio/wav',
            buffer: WAV_BYTES,
          },
        },
      },
    );
    expect(audio.status()).toBe(201);
    const audioBody = (await audio.json()) as {
      readonly items: readonly { readonly asset: { readonly id: string } }[];
    };
    const audioId = audioBody.items[0]?.asset.id ?? '';
    expect(audioId).not.toBe('');

    // Эпизод и сцена.
    const episodeTitle = 'Первый эпизод студии';
    await page.getByLabel('Название').fill(episodeTitle);
    await page.getByRole('button', { name: 'Создать эпизод' }).click();
    await expect(page.getByRole('link', { name: episodeTitle })).toBeVisible();

    await page.getByRole('link', { name: episodeTitle }).click();
    const sceneTitle = 'Сцена постановки';
    await page.getByLabel('Новая сцена').fill(sceneTitle);
    await page.getByRole('button', { name: 'Добавить сцену' }).click();
    await expect(page.getByRole('heading', { name: `Сцена · ${sceneTitle}` })).toBeVisible();

    // Короткая сцена: браузерная проверка не должна ждать полуминутный рендер.
    await page.getByLabel('Длительность, секунд').fill('2');
    await page.getByRole('button', { name: 'Сохранить сцену' }).click();

    // Блок постановки появляется на странице эпизода.
    const composer = page.locator('.composer');
    await expect(composer).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Постановка сцены' })).toBeVisible();

    // Доступность локальных движков показана до запуска рендера.
    await expect(composer.getByText('ffmpeg:')).toBeVisible();

    // Фоновый слой из библиотеки материалов.
    const layerForm = composer.locator('form').first();
    await layerForm.getByLabel('Тип слоя').selectOption('background');
    await layerForm.getByLabel('Материал').selectOption(assetId);
    await layerForm.getByRole('button', { name: 'Добавить слой' }).click();
    await expect(composer.getByText('1 слой(ев)')).toBeVisible();

    // Реплика без персонажа: звук привязывается вручную или синтезируется.
    const lineForm = composer.locator('form').nth(1);
    await lineForm.getByLabel('Текст реплики').fill('Привет, Мирон! Это первый кадр.');
    await lineForm.getByRole('button', { name: 'Добавить реплику' }).click();
    await expect(composer.getByText('1 реплик(и)')).toBeVisible();

    // Импортированная аудиодорожка привязывается к реплике.
    await composer.getByLabel('Аудио реплики').selectOption(audioId);

    // Постановка сохраняется на сервере.
    await composer.getByRole('button', { name: 'Сохранить постановку' }).click();
    await expect(composer.getByText('Постановка сохранена')).toBeVisible();
    await page.reload();

    await expect(composer.getByText('1 слой(ев)')).toBeVisible();
    await expect(composer.getByText('1 реплик(и)')).toBeVisible();

    // Рендер: клиент ставит задачу через сцену, а не через общий API задач.
    await composer.getByRole('button', { name: 'Запустить рендер' }).click();

    // Готовый MP4 появляется в интерфейсе.
    const video = composer.locator('video.composer__video');
    await expect(video).toBeVisible({ timeout: 60_000 });

    const source = await video.getAttribute('src');
    expect(source).toContain('/api/v1/jobs/');
    expect(source).toContain('/results/scene.mp4');

    // Файл результата отдаётся как видео и действительно непустой.
    const result = await page.request.get(source ?? '');
    expect(result.status()).toBe(200);
    expect(result.headers()['content-type']).toContain('video/mp4');
    const body = await result.body();
    expect(body.length).toBeGreaterThan(1_000);

    // Ссылка на скачивание доступна.
    await expect(composer.getByRole('link', { name: 'Скачать MP4' })).toBeVisible();

    // Интерфейс не показывает абсолютных путей.
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('D:\\');
    expect(bodyText).not.toContain('/Users/');
    expect(bodyText).not.toContain('node_modules');
  });
});

/**
 * Читает идентификатор проекта из адресной строки.
 *
 * Страница проекта адресуется как `/projects/<id>`: идентификатор нужен для
 * подготовки материала через API каталога.
 */
async function readProjectId(page: import('@playwright/test').Page): Promise<string> {
  const match = /\/projects\/([^/?#]+)/.exec(new URL(page.url()).pathname);
  if (match === null) {
    throw new Error(`не удалось определить проект из адреса ${page.url()}`);
  }
  return match[1] ?? '';
}
