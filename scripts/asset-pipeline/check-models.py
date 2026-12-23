#!/usr/bin/env python3
"""
Проверка доступности моделей (SPEC-061).

Проверяет, установлены ли RMBG-2.0 (через rembg) и SAM.
Возвращает JSON со статусом каждой модели.
"""

import json
import sys
import os


def check_rembg() -> dict:
    """Проверяет доступность rembg (RMBG-2.0 через rembg)."""
    try:
        import rembg
        return {
            'modelId': 'rmbg-2.0',
            'available': True,
            'vramRequiredMb': 4096,
            'errorMessage': None,
        }
    except ImportError:
        return {
            'modelId': 'rmbg-2.0',
            'available': False,
            'vramRequiredMb': 4096,
            'errorMessage': 'rembg не установлен. Установите: pip install rembg',
        }


def check_sam() -> dict:
    """Проверяет доступность SAM (segment-anything)."""
    try:
        import segment_anything
        return {
            'modelId': 'sam',
            'available': True,
            'vramRequiredMb': 6144,
            'errorMessage': None,
        }
    except ImportError:
        return {
            'modelId': 'sam',
            'available': False,
            'vramRequiredMb': 6144,
            'errorMessage': 'segment-anything не установлен. Установите: pip install git+https://github.com/facebookresearch/segment-anything.git',
        }


def main():
    if len(sys.argv) < 3:
        print('Использование: check-models.py --model <rmbg-2.0|sam> --output-json',
              file=sys.stderr)
        sys.exit(1)

    model_id = None
    output_json = False

    i = 1
    while i < len(sys.argv):
        if sys.argv[i] == '--model' and i + 1 < len(sys.argv):
            model_id = sys.argv[i + 1]
            i += 2
        elif sys.argv[i] == '--output-json':
            output_json = True
            i += 1
        else:
            i += 1

    if not model_id:
        print('Необходимо указать --model', file=sys.stderr)
        sys.exit(1)

    if model_id == 'rmbg-2.0':
        result = check_rembg()
    elif model_id == 'sam':
        result = check_sam()
    else:
        result = {
            'modelId': model_id,
            'available': False,
            'vramRequiredMb': 0,
            'errorMessage': f'Неизвестная модель: {model_id}',
        }

    if output_json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
