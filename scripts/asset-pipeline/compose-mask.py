#!/usr/bin/env python3
"""
Составление изображения с маской (SPEC-063).

Накладывает маску как альфа-канал на исходное изображение
и сохраняет результат как PNG с прозрачностью.

Использование:
    compose-mask.py --original <путь> --mask <путь> --output <путь>
"""

import json
import sys
import os
import cv2
import numpy as np


def compose_mask(original_path: str, mask_path: str, output_path: str) -> dict:
    """Накладывает маску как альфа-канал на исходное изображение."""
    # Читаем оригинальное изображение
    original = cv2.imread(original_path, cv2.IMREAD_UNCHANGED)
    if original is None:
        raise ValueError(f'Не удалось прочитать исходное изображение: {original_path}')

    # Читаем маску
    mask = cv2.imread(mask_path, cv2.IMREAD_UNCHANGED)
    if mask is None:
        raise ValueError(f'Не удалось прочитать маску: {mask_path}')

    # Приводим маску к одноканальному grayscale
    if len(mask.shape) == 3:
        mask_gray = cv2.cvtColor(mask, cv2.COLOR_BGR2GRAY)
    else:
        mask_gray = mask

    # Если маска имеет альфа-канал, используем его
    if len(mask.shape) == 3 and mask.shape[2] == 4:
        alpha = mask[:, :, 3]
    else:
        alpha = mask_gray

    # Приводим размеры маски к размеру оригинала
    orig_h, orig_w = original.shape[:2]
    mask_h, mask_w = alpha.shape[:2]
    if (mask_h, mask_w) != (orig_h, orig_w):
        alpha = cv2.resize(alpha, (orig_w, orig_h), interpolation=cv2.INTER_LINEAR)

    # Убеждаемся, что оригинал имеет 3 канала (BGR)
    if len(original.shape) == 2:
        original = cv2.cvtColor(original, cv2.COLOR_GRAY2BGR)
    elif len(original.shape) == 3 and original.shape[2] == 4:
        original = original[:, :, :3]  # Убираем существующий альфа-канал

    # Составляем RGBA: BGR + альфа
    result = cv2.merge([original[:, :, 0], original[:, :, 1], original[:, :, 2], alpha])

    # Сохраняем результат
    cv2.imwrite(output_path, result)

    return {
        'output_path': output_path,
        'width': orig_w,
        'height': orig_h,
    }


def main():
    if len(sys.argv) < 7:
        print('Использование: compose-mask.py --original <путь> --mask <путь> --output <путь>',
              file=sys.stderr)
        sys.exit(1)

    original_path = None
    mask_path = None
    output_path = None

    i = 1
    while i < len(sys.argv):
        if sys.argv[i] == '--original' and i + 1 < len(sys.argv):
            original_path = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--mask' and i + 1 < len(sys.argv):
            mask_path = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--output' and i + 1 < len(sys.argv):
            output_path = sys.argv[i + 1]
            i += 2
        else:
            i += 1

    if not original_path or not mask_path or not output_path:
        print('Необходимо указать --original, --mask и --output', file=sys.stderr)
        sys.exit(1)

    if not os.path.exists(original_path):
        print(f'Файл не найден: {original_path}', file=sys.stderr)
        sys.exit(1)

    if not os.path.exists(mask_path):
        print(f'Файл не найден: {mask_path}', file=sys.stderr)
        sys.exit(1)

    try:
        result = compose_mask(original_path, mask_path, output_path)
        print(json.dumps(result, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({'error': str(e)}, ensure_ascii=False))
        sys.exit(1)


if __name__ == '__main__':
    main()
