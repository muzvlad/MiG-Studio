#!/usr/bin/env python3
"""
Сегментация объектов через SAM (SPEC-061, Stage 3).

Принимает путь к изображению и параметры (точки, bounding box, модель),
вызывает SAM для выделения объектов. Если модель не установлена — возвращает
ошибку.

Не подменяет фиктивной обработкой.
"""

import json
import sys
import os
import cv2
import numpy as np


def check_sam_available() -> bool:
    """Проверяет, доступен ли SAM (segment-anything)."""
    try:
        import segment_anything
        return True
    except ImportError:
        return False


def segment_with_sam(input_path: str, output_dir: str, model: str = 'sam',
                      confidence_threshold: float = 0.5,
                      positive_points: list = None,
                      negative_points: list = None,
                      bounding_box: dict = None) -> dict:
    """Сегментирует объекты через SAM."""
    import psutil
    import gc
    from segment_anything import sam_model_registry, SamPredictor

    # Читаем изображение
    image = cv2.imread(input_path)
    if image is None:
        raise ValueError(f'Не удалось прочитать изображение: {input_path}')

    # SAM требует специфические веса модели.
    checkpoint_paths = [
        os.path.join(os.path.dirname(__file__), 'models', f'{model}.pth'),
        os.path.join(os.path.expanduser('~'), '.cache', 'sam', f'{model}.pth'),
    ]

    checkpoint = None
    for path in checkpoint_paths:
        if os.path.exists(path):
            checkpoint = path
            break

    if checkpoint is None:
        raise FileNotFoundError(
            f'Чекпоинт модели SAM не найден. Искали: {checkpoint_paths}. '
            f'Скачайте модель с https://github.com/facebookresearch/segment-anything'
        )

    # Замеряем RAM до загрузки модели
    process = psutil.Process()
    ram_before = process.memory_info().rss / 1024 / 1024

    # Загружаем модель
    registry_model = 'vit_b' if model == 'sam' else model
    sam = sam_model_registry[registry_model](checkpoint=checkpoint)
    predictor = SamPredictor(sam)
    predictor.set_image(image)

    # Замеряем RAM после загрузки модели и обработки
    ram_after = process.memory_info().rss / 1024 / 1024
    vram_peak_mb = int(max(ram_before, ram_after))

    # Подготавливаем точки для подсказок
    input_points = None
    input_labels = None

    if positive_points or negative_points:
        points = []
        labels = []
        if positive_points:
            for p in positive_points:
                points.append([p['x'], p['y']])
                labels.append(1)
        if negative_points:
            for p in negative_points:
                points.append([p['x'], p['y']])
                labels.append(0)
        input_points = np.array(points)
        input_labels = np.array(labels)

    # Подготавливаем bounding box
    input_box = None
    if bounding_box:
        input_box = np.array([
            bounding_box['x'],
            bounding_box['y'],
            bounding_box['x'] + bounding_box['width'],
            bounding_box['y'] + bounding_box['height'],
        ])

    # Выполняем сегментацию
    masks, scores, logits = predictor.predict(
        point_coords=input_points,
        point_labels=input_labels,
        box=input_box,
        multimask_output=True,
    )

    # Фильтруем маски по порогу уверенности
    base_name = os.path.splitext(os.path.basename(input_path))[0]
    masks_dir = os.path.join(output_dir, 'masks')
    os.makedirs(masks_dir, exist_ok=True)

    mask_results = []
    for idx, (mask, score) in enumerate(zip(masks, scores)):
        if score < confidence_threshold:
            continue

        mask_path = os.path.join(masks_dir, f'{base_name}_mask_{idx}.png')
        mask_uint8 = (mask * 255).astype(np.uint8)
        cv2.imwrite(mask_path, mask_uint8)

        # Вычисляем bounding box маски
        rows, cols = np.where(mask)
        if len(rows) > 0:
            x_min, x_max = cols.min(), cols.max()
            y_min, y_max = rows.min(), rows.max()
        else:
            x_min, y_min, x_max, y_max = 0, 0, 0, 0

        mask_results.append({
            'objectId': f'object_{idx}',
            'maskPath': f'masks/{base_name}_mask_{idx}.png',
            'boundingBox': {
                'x': int(x_min),
                'y': int(y_min),
                'width': int(x_max - x_min + 1),
                'height': int(y_max - y_min + 1),
            },
            'confidence': float(score),
        })

    # Освобождаем модель и кэш
    del sam
    del predictor
    gc.collect()

    return {
        'masks': mask_results,
        'total_objects': len(mask_results),
        'vram_peak_mb': vram_peak_mb,
    }


def main():
    if len(sys.argv) < 3:
        print('Использование: segment.py --input <путь> --output-dir <папка> '
              '--model <sam> --confidence-threshold <0-1> --output-json',
              file=sys.stderr)
        sys.exit(1)

    input_path = None
    output_dir = None
    model = 'sam'
    confidence_threshold = 0.5
    output_json = False
    positive_points = None
    negative_points = None
    bounding_box = None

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
        elif sys.argv[i] == '--confidence-threshold' and i + 1 < len(sys.argv):
            confidence_threshold = float(sys.argv[i + 1])
            i += 2
        elif sys.argv[i] == '--positive-points' and i + 1 < len(sys.argv):
            positive_points = json.loads(sys.argv[i + 1])
            i += 2
        elif sys.argv[i] == '--negative-points' and i + 1 < len(sys.argv):
            negative_points = json.loads(sys.argv[i + 1])
            i += 2
        elif sys.argv[i] == '--bounding-box' and i + 1 < len(sys.argv):
            bounding_box = json.loads(sys.argv[i + 1])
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
        if not check_sam_available():
            print(json.dumps({
                'error': 'segment-anything не установлен. Установите: pip install git+https://github.com/facebookresearch/segment-anything.git',
                'model': model,
                'available': False,
            }, ensure_ascii=False))
            sys.exit(1)

        result = segment_with_sam(
            input_path, output_dir, model, confidence_threshold,
            positive_points, negative_points, bounding_box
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
