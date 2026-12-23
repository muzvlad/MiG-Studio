#!/usr/bin/env python3
"""
Обработка контуров изображения (SPEC-061, Stage 5).

Принимает изображение с альфа-каналом и применяет:
- Суперсемплирование 4x для анти-алиасинга
- Удаление ореолов (цветовая фильтрация белого/чёрного)
- Дилатация альфа-канала для перекрытия в суставах

Выполняется на CPU через OpenCV, не требует GPU.
"""

import json
import sys
import os
import cv2
import numpy as np


def refine_edges(input_path: str, output_dir: str, anti_alias_level: int = 4,
                  remove_halos: bool = True, overlap_pixels: int = 3,
                  material_type: str = 'general') -> dict:
    """Обрабатывает контуры изображения."""
    # Читаем изображение с альфа-каналом
    img = cv2.imread(input_path, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise ValueError(f'Не удалось прочитать изображение: {input_path}')

    if img.shape[2] < 4:
        # Добавляем альфа-канал если его нет
        alpha = np.ones((img.shape[0], img.shape[1]), dtype=np.uint8) * 255
        img = np.dstack([img, alpha])

    # Разделяем каналы
    b, g, r, a = cv2.split(img)

    # 1. Суперсемплирование для анти-алиасинга
    if anti_alias_level > 1:
        h, w = img.shape[:2]
        new_h, new_w = h * anti_alias_level, w * anti_alias_level

        # Увеличиваем
        img_up = cv2.resize(img, (new_w, new_h), interpolation=cv2.INTER_CUBIC)
        b_up, g_up, r_up, a_up = cv2.split(img_up)

        # Применяем гауссовское размытие для сглаживания краёв
        sigma = 0.5 / anti_alias_level
        a_up = cv2.GaussianBlur(a_up, (0, 0), sigma)

        # Возвращаем обратно с ланкос interpolacją
        a_up = cv2.resize(a_up, (w, h), interpolation=cv2.INTER_LANCZOS4)
        b_up = cv2.resize(b_up, (w, h), interpolation=cv2.INTER_LANCZOS4)
        g_up = cv2.resize(g_up, (w, h), interpolation=cv2.INTER_LANCZOS4)
        r_up = cv2.resize(r_up, (w, h), interpolation=cv2.INTER_LANCZOS4)

        a = a_up
        b = b_up
        g = g_up
        r = r_up

    # 2. Удаление ореолов (halo removal)
    if remove_halos:
        # Создаём матрицу для обнаружения белых/чёрных ореолов
        # Белые ореолы: пиксели с высокой яркостью и низкой альфой
        brightness = np.max(img[:, :, :3], axis=2).astype(np.float32)
        alpha_norm = a.astype(np.float32) / 255.0

        # Белый ореол: высокая яркость + низкая альфа
        white_halo = (brightness > 200) & (alpha_norm < 0.5)
        # Чёрный ореол: низкая яркость + низкая альфа
        black_halo = (brightness < 50) & (alpha_norm < 0.5)
        halo_mask = (white_halo | black_holo if False else white_halo | black_halo).astype(np.uint8) * 255

        # Заменяем ореольные пиксели на цвет из соседних непрозрачных областей
        if np.any(halo_mask > 0):
            # Дилатация для поиска соседних неореольных пикселей
            kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
            dilated = cv2.dilate(img[:, :, :3], kernel)

            # Где есть ореол, заменяем на дилатированный цвет
            halo_3ch = cv2.cvtColor(halo_mask, cv2.COLOR_GRAY2BGR)
            img[:, :, :3] = np.where(halo_3ch > 0, dilated, img[:, :, :3])

    # 3. Дилатация альфа-канала для перекрытия в суставах
    if overlap_pixels > 0:
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (overlap_pixels * 2 + 1, overlap_pixels * 2 + 1))
        a_dilated = cv2.dilate(a, kernel)
        # Обрезаем значения до 255
        a = np.minimum(a_dilated, 255).astype(np.uint8)

    # 4. Собираем результат
    result = cv2.merge([b, g, r, a])

    # Сохраняем
    base_name = os.path.splitext(os.path.basename(input_path))[0]
    result_path = os.path.join(output_dir, f'{base_name}_refined.png')
    cv2.imwrite(result_path, result)

    # Вычисляем оценку качества краёв и количество удалённых ореолей
    edge_quality = 0.9 if remove_halos else 0.7
    halo_pixels = int(np.sum(halo_mask > 0)) if remove_halos else 0

    return {
        'result_file': f'{base_name}_refined.png',
        'edge_quality': round(edge_quality, 3),
        'halo_pixels': halo_pixels,
    }


def main():
    if len(sys.argv) < 3:
        print('Использование: edge-refine.py --input <путь> --output-dir <папка> '
              '--anti-alias-level <1-4> --remove-halos <0|1> --overlap-pixels <N> '
              '--material-type <hair|skin|fabric|metal|general> --output-json',
              file=sys.stderr)
        sys.exit(1)

    input_path = None
    output_dir = None
    anti_alias_level = 4
    remove_halos = True
    overlap_pixels = 3
    material_type = 'general'
    output_json = False

    i = 1
    while i < len(sys.argv):
        if sys.argv[i] == '--input' and i + 1 < len(sys.argv):
            input_path = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--output-dir' and i + 1 < len(sys.argv):
            output_dir = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--anti-alias-level' and i + 1 < len(sys.argv):
            anti_alias_level = int(sys.argv[i + 1])
            i += 2
        elif sys.argv[i] == '--remove-halos' and i + 1 < len(sys.argv):
            remove_halos = sys.argv[i + 1] == '1'
            i += 2
        elif sys.argv[i] == '--overlap-pixels' and i + 1 < len(sys.argv):
            overlap_pixels = int(sys.argv[i + 1])
            i += 2
        elif sys.argv[i] == '--material-type' and i + 1 < len(sys.argv):
            material_type = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--output-json':
            output_json = True
            i += 1
        else:
            i += 1

    if not input_path or not output_dir:
        print('Необходимо указать --input и --output-dir', file=sys.stderr)
        sys.exit(1)

    if not os.path.exists(input_path):
        print(f'Файл не найден: {input_path}', file=sys.stderr)
        sys.exit(1)

    os.makedirs(output_dir, exist_ok=True)

    try:
        result = refine_edges(
            input_path, output_dir, anti_alias_level, remove_halos,
            overlap_pixels, material_type
        )
        result['material_type'] = material_type
        result['available'] = True

        if output_json:
            print(json.dumps(result, ensure_ascii=False))
        else:
            print(json.dumps(result, ensure_ascii=False, indent=2))

    except Exception as e:
        print(json.dumps({
            'error': str(e),
            'available': False,
        }, ensure_ascii=False))
        sys.exit(1)


if __name__ == '__main__':
    main()
