#!/usr/bin/env python3
"""
Импорт и анализ изображения (SPEC-061, Stage 1).

Принимает путь к изображению, определяет его свойства:
- Разрешение (ширина, высота)
- MIME-тип
- Наличие альфа-канала
- Цветовая модель
- Примерное количество объектов (через контуры OpenCV)
- Наличие прозрачного фона

Выводит результат в JSON на stdout.
"""

import json
import sys
import os
import cv2
import numpy as np
from PIL import Image


def analyze_image(input_path: str) -> dict:
    """Анализирует изображение и возвращает его свойства."""
    # Читаем через PIL для определения формата и размера
    with Image.open(input_path) as pil_img:
        width, height = pil_img.size
        mode = pil_img.mode
        has_alpha = mode in ('RGBA', 'LA', 'PA')
        color_mode = mode
        format_name = pil_img.format or 'unknown'

    # Определяем MIME-тип
    mime_map = {
        'PNG': 'image/png',
        'JPEG': 'image/jpeg',
        'WEBP': 'image/webp',
    }
    mime_type = mime_map.get(format_name, 'application/octet-stream')

    # Размер файла
    size_bytes = os.path.getsize(input_path)

    # Читаем через OpenCV для анализа контуров
    img_cv = cv2.imread(input_path, cv2.IMREAD_UNCHANGED)

    # Примерное количество объектов через контуры
    estimated_object_count = 0
    has_transparent_background = False

    if img_cv is not None:
        if len(img_cv.shape) == 3 and img_cv.shape[2] == 4:
            # Есть альфа-канал
            alpha = img_cv[:, :, 3]
            # Проверяем, есть ли прозрачные пиксели
            has_transparent_background = np.any(alpha < 255)

            # Считаем объекты по неполупрозрачным областям
            _, binary = cv2.threshold(alpha, 1, 255, cv2.THRESH_BINARY)
            contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            estimated_object_count = len([c for c in contours if cv2.contourArea(c) > 100])
        else:
            # Нет альфа-канала - считаем объекты по контурам в grayscale
            gray = cv2.cvtColor(img_cv, cv2.COLOR_BGR2GRAY)
            _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            estimated_object_count = len([c for c in contours if cv2.contourArea(c) > 500])

    # Доминирующие цвета (топ-3 через квантование)
    dominant_colors = []
    if img_cv is not None and len(img_cv.shape) == 3:
        # Уменьшаем изображение для быстрой квантования
        small = cv2.resize(img_cv, (50, 50))
        pixels = small.reshape(-1, 3)
        # k-means кластеризация
        pixels = np.float32(pixels)
        criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 10, 1.0)
        _, labels, centers = cv2.kmeans(pixels, 3, None, criteria, 10, cv2.KMEANS_PP_CENTERS)
        for center in centers:
            b, g, r = int(center[0]), int(center[1]), int(center[2])
            dominant_colors.append(f'#{r:02x}{g:02x}{b:02x}')

    return {
        'width': width,
        'height': height,
        'mime_type': mime_type,
        'size_bytes': size_bytes,
        'has_alpha': has_alpha,
        'color_model': color_mode,
        'estimated_object_count': estimated_object_count,
        'has_transparent_background': has_transparent_background,
        'dominant_colors': dominant_colors,
    }


def main():
    if len(sys.argv) < 3:
        print('Использование: import-analyze.py --input <путь> --output-json', file=sys.stderr)
        sys.exit(1)

    input_path = None
    output_json = False

    i = 1
    while i < len(sys.argv):
        if sys.argv[i] == '--input' and i + 1 < len(sys.argv):
            input_path = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--output-json':
            output_json = True
            i += 1
        else:
            i += 1

    if not input_path:
        print('Необходимо указать --input', file=sys.stderr)
        sys.exit(1)

    if not os.path.exists(input_path):
        print(f'Файл не найден: {input_path}', file=sys.stderr)
        sys.exit(1)

    try:
        result = analyze_image(input_path)
        if output_json:
            print(json.dumps(result, ensure_ascii=False))
        else:
            print(json.dumps(result, ensure_ascii=False, indent=2))
    except Exception as e:
        print(f'Ошибка анализа: {e}', file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
