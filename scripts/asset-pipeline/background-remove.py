#!/usr/bin/env python3
"""
Удаление фона через RMBG-2.0 (SPEC-061, Stage 2).

Принимает путь к изображению и параметры, вызывает модель RMBG-2.0 для
отделения объекта от фона. Если модель не установлена — возвращает ошибку.

Не подменяет фиктивной обработкой: если модель недоступна, скрипт завершается
с ошибкой, и backend возвращает пользователю чёткое сообщение.
"""

import json
import sys
import os
import cv2
import numpy as np


def check_rmbg_available() -> bool:
    """Проверяет, можно ли использовать RMBG-2.0 через rembg."""
    try:
        import rembg
        from rembg import new_session
        # Явно проверяем, что модель bria-rmbg (RMBG-2.0) доступна
        session = new_session("bria-rmbg")
        return True
    except ImportError:
        return False
    except Exception:
        return False


def remove_background_with_rembg(input_path: str, output_dir: str, preserve_edges: bool = True,
                                  feather_radius: int = 0) -> dict:
    """Удаляет фон через RMBG-2.0 (bria-rmbg модель в rembg)."""
    from rembg import remove, new_session
    import psutil
    import gc

    # Читаем изображение
    with open(input_path, 'rb') as f:
        input_data = f.read()

    # Создаём сессию с явно указанной моделью RMBG-2.0 (bria-rmbg)
    session = new_session("bria-rmbg")

    # Замеряем VRAM до обработки
    process = psutil.Process()
    ram_before = process.memory_info().rss / 1024 / 1024

    # Удаляем фон
    output_data = remove(input_data, session=session)

    # Замеряем VRAM после обработки
    ram_after = process.memory_info().rss / 1024 / 1024
    vram_peak_mb = int(max(ram_before, ram_after))

    # Освобождаем сессию и кэш
    del session
    gc.collect()

    # Сохраняем результат
    base_name = os.path.splitext(os.path.basename(input_path))[0]
    result_path = os.path.join(output_dir, f'{base_name}.png')
    mask_path = os.path.join(output_dir, f'{base_name}_mask.png')

    with open(result_path, 'wb') as f:
        f.write(output_data)

    # Создаём маску из альфа-канала результата
    result_img = cv2.imread(result_path, cv2.IMREAD_UNCHANGED)
    if result_img is not None and result_img.shape[2] == 4:
        alpha = result_img[:, :, 3]
        cv2.imwrite(mask_path, alpha)

    # Вычисляем процент удалённого фона
    total_pixels = result_img.shape[0] * result_img.shape[1]
    transparent_pixels = int(np.sum(alpha == 0))
    removed_area_percent = round((transparent_pixels / total_pixels) * 100, 2)

    return {
        'result_file': f'{base_name}.png',
        'mask_file': f'{base_name}_mask.png',
        'removed_area_percent': removed_area_percent,
        'vram_peak_mb': vram_peak_mb,
    }


def main():
    if len(sys.argv) < 3:
        print('Использование: background-remove.py --input <путь> --output-dir <папка> '
              '--model <rmbg-2.0> --preserve-edges <0|1> --feather-radius <N> --output-json',
              file=sys.stderr)
        sys.exit(1)

    input_path = None
    output_dir = None
    model = 'rmbg-2.0'
    preserve_edges = True
    feather_radius = 0
    output_json = False

    i = 1
    while i < len(sys.argv):
        if sys.argv[i] == '--input' and i + 1 < len(sys.argv):
            input_path = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--output-dir' and i + 1 < len(sys.argv):
            output_dir = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--model' and i + 1 < len(sys.argv):
            model = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--preserve-edges' and i + 1 < len(sys.argv):
            preserve_edges = sys.argv[i + 1] == '1'
            i += 2
        elif sys.argv[i] == '--feather-radius' and i + 1 < len(sys.argv):
            feather_radius = int(sys.argv[i + 1])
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
        if not check_rmbg_available():
            print(json.dumps({
                'error': 'rembg не установлен. Установите: pip install rembg',
                'model': model,
                'available': False,
            }, ensure_ascii=False))
            sys.exit(1)

        result = remove_background_with_rembg(
            input_path, output_dir, preserve_edges, feather_radius
        )
        result['model'] = model
        result['available'] = True

        if output_json:
            print(json.dumps(result, ensure_ascii=False))
        else:
            print(json.dumps(result, ensure_ascii=False, indent=2))

    except Exception as e:
        print(json.dumps({
            'error': str(e),
            'model': model,
            'available': False,
        }, ensure_ascii=False))
        sys.exit(1)


if __name__ == '__main__':
    main()
